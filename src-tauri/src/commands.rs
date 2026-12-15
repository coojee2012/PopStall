use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::p2p::{
    GuestLink, HostTarget, Node, PathTrust, PlazaSnapshot, open_guest_stream,
    read_response_head_any,
};
use crate::proxy::{GuestProxy, attach_stage, close_stage_view, next_stage_label, place_stage};
use crate::server::{ServeSpec, StaticHost, Theme, scan_folder as classify_folder};
use crate::state::{AppState, GuestSession, HostSession, StageSession};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub share_code: String,
    pub endpoint_id: String,
    pub local_url: String,
    pub root: String,
    pub relay_ready: bool,
    pub mode_label: String,
    pub locked: bool,
}

#[tauri::command]
pub async fn scan_folder(
    root: String,
    label: Option<String>,
) -> Result<crate::server::ScanReport, String> {
    let path = PathBuf::from(root);
    tokio::task::spawn_blocking(move || {
        let mut shelf = classify_folder(&path)?;
        if let Some(label) = clean_label(label) {
            shelf.report.folder_name = label;
        }
        Ok::<_, anyhow::Error>(shelf.report)
    })
    .await
    .map_err(|err| err.to_string())?
    .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn start_host(
    state: State<'_, AppState>,
    mode: String,
    root: Option<String>,
    label: Option<String>,
    port: Option<u16>,
    blurb: Option<String>,
    password: Option<String>,
) -> Result<HostInfo, String> {
    start_host_inner(
        &state,
        mode,
        root,
        label,
        port,
        blurb.unwrap_or_default(),
        password.unwrap_or_default(),
    )
    .await
    .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn stop_host(state: State<'_, AppState>) -> Result<(), String> {
    stop_host_inner(&state).await.map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn host_status(state: State<'_, AppState>) -> Result<Option<HostInfo>, String> {
    let material = state.started_node().map(|node| node.share_snapshot());
    let mut host = state.host.lock().await;
    Ok(host.as_mut().map(|session| {
        if let Some(material) = material {
            session.share_code.clone_from(&material.code);
            session.endpoint_id.clone_from(&material.endpoint_id);
            session.relay_ready = material.relay_ready;
        }
        HostInfo {
            share_code: session.share_code.clone(),
            endpoint_id: session.endpoint_id.clone(),
            local_url: session.site.local_url(),
            root: session.site.root_label.clone(),
            relay_ready: session.relay_ready,
            mode_label: session.site.mode_label.clone(),
            locked: session.locked,
        }
    }))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathTrustDto {
    pub kind: String,
    pub session: String,
    pub guest: String,
    pub host: String,
    pub helper: Option<String>,
}

impl From<&PathTrust> for PathTrustDto {
    fn from(trust: &PathTrust) -> Self {
        match trust {
            PathTrust::EndToEnd {
                session,
                guest,
                host,
            } => Self {
                kind: "endToEnd".to_string(),
                session: session.to_hex(),
                guest: guest.to_string(),
                host: host.to_string(),
                helper: None,
            },
            PathTrust::HelperBridge {
                session,
                guest,
                host,
                helper,
            } => Self {
                kind: "helperBridge".to_string(),
                session: session.to_hex(),
                guest: guest.to_string(),
                host: host.to_string(),
                helper: Some(helper.to_string()),
            },
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteStatus {
    pub relay_only: bool,
    pub via_helper: bool,
    pub helper_offers: usize,
    pub path_label: Option<String>,
    pub path_trust: Option<PathTrustDto>,
    pub digest_verified: bool,
    pub retry_count: u64,
    pub degraded: bool,
}

#[tauri::command]
pub async fn route_status(state: State<'_, AppState>) -> Result<RouteStatus, String> {
    let Some(node) = state.started_node() else {
        return Ok(RouteStatus {
            relay_only: false,
            via_helper: false,
            helper_offers: 0,
            path_label: None,
            path_trust: None,
            digest_verified: false,
            retry_count: 0,
            degraded: true,
        });
    };
    let active_trust = state
        .stage
        .lock()
        .await
        .as_ref()
        .and_then(|stage| stage.guest.as_ref())
        .map(|guest| guest.link.trust.clone());
    let helper = node.helper_status().await;
    let via_helper = helper.via_helper;
    let relay_only = node.relay_only() && !via_helper;
    let counters = node.traffic().counters();
    let digest_verified = counters.digest_checks > 0 && counters.digest_failures == 0;
    let retry_count = counters.retry_total;
    let degraded = relay_only
        || via_helper
        || retry_count > 0
        || counters.digest_failures > 0
        || counters.nonce_failures > 0;
    Ok(RouteStatus {
        relay_only,
        via_helper,
        helper_offers: helper.offers,
        path_label: if via_helper {
            Some("互助中继（直连帮手）".to_string())
        } else {
            node.path_summary()
        },
        path_trust: active_trust.as_ref().map(PathTrustDto::from),
        digest_verified,
        retry_count,
        degraded,
    })
}

#[tauri::command]
pub async fn helper_status(
    state: State<'_, AppState>,
) -> Result<crate::p2p::helper::HelperStatus, String> {
    let Some(node) = state.started_node() else {
        return Ok(crate::p2p::helper::HelperStatus {
            enabled: false,
            limit_bps: crate::p2p::helper::DEFAULT_LIMIT_BPS,
            active: 0,
            offers: 0,
            via_helper: false,
            capable: false,
            reach_note: "节点还没接上".to_string(),
            netdebug_path: crate::netdebug::path_string(),
            listen_port: None,
            bound_ports: Vec::new(),
            public_dial_addrs: Vec::new(),
            port_note: String::new(),
        });
    };
    Ok(node.helper_status().await)
}

#[tauri::command]
pub async fn helper_set(
    state: State<'_, AppState>,
    enabled: bool,
    limit_bps: Option<u32>,
    listen_port: Option<u16>,
) -> Result<crate::p2p::helper::HelperStatus, String> {
    let node = state.node().await.map_err(|err| err.to_string())?;
    let limit = limit_bps.unwrap_or(crate::p2p::helper::DEFAULT_LIMIT_BPS);
    node.helper_set(enabled, limit, listen_port).await?;
    Ok(node.helper_status().await)
}

#[tauri::command]
pub async fn helper_list(
    state: State<'_, AppState>,
    exclude: Option<String>,
) -> Result<Vec<crate::p2p::helper::HelperOffer>, String> {
    let Some(node) = state.started_node() else {
        return Ok(Vec::new());
    };
    Ok(node.helper_offers(exclude.as_deref()).await)
}

#[tauri::command]
pub async fn use_helper(
    app: AppHandle,
    state: State<'_, AppState>,
    helper_id: String,
) -> Result<StageInfo, String> {
    use_helper_inner(&app, &state, helper_id)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn list_plaza(state: State<'_, AppState>) -> Result<PlazaSnapshot, String> {
    let node = state.node().await.map_err(|err| err.to_string())?;
    Ok(node.plaza_snapshot().await)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TalkSnapshot {
    pub lines: Vec<crate::p2p::talk::TalkLineDto>,
}

#[tauri::command]
pub async fn talk_snapshot(state: State<'_, AppState>) -> Result<TalkSnapshot, String> {
    let Some(node) = state.started_node() else {
        return Ok(TalkSnapshot { lines: Vec::new() });
    };
    Ok(TalkSnapshot {
        lines: node.talk_lines().await,
    })
}

#[tauri::command]
pub async fn talk_send(
    state: State<'_, AppState>,
    text: String,
    name: Option<String>,
) -> Result<TalkSnapshot, String> {
    let node = state.node().await.map_err(|err| err.to_string())?;
    node.talk_say(&text, name.as_deref().unwrap_or("")).await?;
    Ok(TalkSnapshot {
        lines: node.talk_lines().await,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficSnapshot {
    pub sent: u64,
    pub received: u64,
    pub path_trust: Option<PathTrustDto>,
    pub digest_verified: bool,
    pub retry_count: u64,
    pub degraded: bool,
}

#[tauri::command]
pub async fn traffic(state: State<'_, AppState>) -> Result<TrafficSnapshot, String> {
    let Some(node) = state.started_node() else {
        return Ok(TrafficSnapshot {
            sent: 0,
            received: 0,
            path_trust: None,
            digest_verified: false,
            retry_count: 0,
            degraded: true,
        });
    };
    let active_trust = state
        .stage
        .lock()
        .await
        .as_ref()
        .and_then(|stage| stage.guest.as_ref())
        .map(|guest| guest.link.trust.clone());
    let helper = node.helper_status().await;
    let via_helper = helper.via_helper;
    let relay_only = node.relay_only() && !via_helper;
    let traffic = node.traffic();
    let (sent, received) = traffic.snapshot();
    let counters = traffic.counters();
    let digest_verified = counters.digest_checks > 0 && counters.digest_failures == 0;
    let retry_count = counters.retry_total;
    let degraded = relay_only
        || via_helper
        || retry_count > 0
        || counters.digest_failures > 0
        || counters.nonce_failures > 0;
    Ok(TrafficSnapshot {
        sent,
        received,
        path_trust: active_trust.as_ref().map(PathTrustDto::from),
        digest_verified,
        retry_count,
        degraded,
    })
}

#[tauri::command]
pub async fn open_discovered(
    app: AppHandle,
    state: State<'_, AppState>,
    endpoint_id: String,
    title: String,
    password: Option<String>,
) -> Result<StageInfo, String> {
    open_discovered_inner(
        &app,
        &state,
        endpoint_id,
        title,
        password.unwrap_or_default(),
    )
    .await
    .map_err(|err| err.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StageInfo {
    pub label: String,
    pub title: String,
    pub kind: String,
    pub endpoint_id: Option<String>,
}

#[tauri::command]
pub async fn open_preview(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    title: String,
) -> Result<StageInfo, String> {
    open_preview_inner(&app, &state, url, title)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn open_guest(
    app: AppHandle,
    state: State<'_, AppState>,
    share_code: String,
    password: Option<String>,
) -> Result<StageInfo, String> {
    open_guest_inner(&app, &state, share_code, password.unwrap_or_default())
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn place_stage_bounds(
    app: AppHandle,
    state: State<'_, AppState>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let label = state
        .stage
        .lock()
        .await
        .as_ref()
        .map(|stage| stage.label.clone());
    let Some(label) = label else {
        return Ok(());
    };
    place_stage(&app, &label, x, y, width, height).map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn close_stage(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    dismiss_stage(&app, &state, true).await;
    Ok(())
}

async fn start_host_inner(
    state: &AppState,
    mode: String,
    root: Option<String>,
    label: Option<String>,
    port: Option<u16>,
    blurb: String,
    password: String,
) -> anyhow::Result<HostInfo> {
    let _operation = state.host_ops.lock().await;
    let spec = prepare_spec(mode, root, port).await?;
    stop_locked(state).await?;
    let password = normalize_password(&password)?;
    let node = state.node().await?;
    let mut site = StaticHost::open(spec).await?;
    if let Some(label) = clean_label(label) {
        site.root_label = label;
    }
    node.set_integrity(site.integrity_handle()).await;
    node.set_host(HostTarget {
        router: site.router.clone(),
        password: password.clone(),
    })
    .await;
    let (title, label) = stall_blurb(&site);
    node.announce_stall(&title, &label, &blurb, password.is_some());
    let material = node.share_material().await;
    let info = HostInfo {
        share_code: material.code.clone(),
        endpoint_id: material.endpoint_id.clone(),
        local_url: site.local_url(),
        root: site.root_label.clone(),
        relay_ready: material.relay_ready,
        mode_label: site.mode_label.clone(),
        locked: password.is_some(),
    };
    *state.host.lock().await = Some(HostSession {
        site,
        share_code: material.code,
        endpoint_id: material.endpoint_id,
        relay_ready: material.relay_ready,
        locked: password.is_some(),
    });
    Ok(info)
}

async fn prepare_spec(
    mode: String,
    root: Option<String>,
    port: Option<u16>,
) -> anyhow::Result<ServeSpec> {
    match mode.as_str() {
        "site" => {
            let path = require_dir(root)?;
            if !path.join("index.html").is_file() {
                anyhow::bail!("这个文件夹没有 index.html");
            }
            Ok(ServeSpec::Site { root: path })
        }
        "app" => {
            let port = port.ok_or_else(|| anyhow::anyhow!("先填写本机端口"))?;
            ensure_port_open(port).await?;
            Ok(ServeSpec::App { port })
        }
        other => {
            let theme = Theme::parse(other).ok_or_else(|| anyhow::anyhow!("未知的开张方式"))?;
            let path = require_dir(root)?;
            let shelf = tokio::task::spawn_blocking({
                let path = path.clone();
                move || classify_folder(&path)
            })
            .await??;
            if shelf.report.counts.get(theme) == 0 {
                anyhow::bail!("这个文件夹里没有可以展出的{}", theme.label());
            }
            Ok(ServeSpec::Exhibition { root: path, theme })
        }
    }
}

fn require_dir(root: Option<String>) -> anyhow::Result<PathBuf> {
    let Some(root) = root else {
        anyhow::bail!("先选择一个文件夹");
    };
    let path = PathBuf::from(root);
    if !path.is_dir() {
        anyhow::bail!("这个路径不是文件夹");
    }
    Ok(path)
}

fn clean_label(raw: Option<String>) -> Option<String> {
    let label = raw?.trim().to_string();
    if label.is_empty()
        || label.chars().count() > 120
        || label
            .chars()
            .any(|char| char.is_control() || char == '/' || char == '\\')
    {
        return None;
    }
    Some(label)
}

async fn ensure_port_open(port: u16) -> anyhow::Result<()> {
    if port == 0 {
        anyhow::bail!("端口无效");
    }
    match tokio::time::timeout(
        Duration::from_millis(700),
        TcpStream::connect((Ipv4Addr::LOCALHOST, port)),
    )
    .await
    {
        Ok(Ok(stream)) => {
            drop(stream);
            Ok(())
        }
        _ => anyhow::bail!("127.0.0.1:{port} 没有在监听。先在本机把应用跑起来。"),
    }
}

async fn stop_host_inner(state: &AppState) -> anyhow::Result<()> {
    let _operation = state.host_ops.lock().await;
    stop_locked(state).await
}

async fn stop_locked(state: &AppState) -> anyhow::Result<()> {
    let session = state.host.lock().await.take();
    if let Some(session) = session {
        if let Some(node) = state.started_node() {
            node.retract_stall();
            node.clear_host().await;
        }
        session.site.shutdown();
    }
    Ok(())
}

async fn open_preview_inner(
    app: &AppHandle,
    state: &AppState,
    url: String,
    title: String,
) -> anyhow::Result<StageInfo> {
    let port = loopback_port(&url)?;
    let label = next_stage_label();
    dismiss_stage(app, state, true).await;
    attach_stage(app, &label, &url, port, String::new(), title.clone())?;
    let title = title.trim();
    let title = if title.is_empty() {
        "本机预览".to_string()
    } else {
        title.to_string()
    };
    *state.stage.lock().await = Some(StageSession {
        label: label.clone(),
        guest: None,
    });
    Ok(StageInfo {
        label,
        title,
        kind: "preview".to_string(),
        endpoint_id: None,
    })
}

async fn open_guest_inner(
    app: &AppHandle,
    state: &AppState,
    share_code: String,
    password: String,
) -> anyhow::Result<StageInfo> {
    let share_code = share_code.trim().to_string();
    if share_code.is_empty() {
        anyhow::bail!("先粘贴对方的分享码");
    }
    let password = normalize_password(&password)?.unwrap_or_default();
    let endpoint_id = Node::endpoint_id_of(&share_code)?;
    let node = state.node().await?;
    let link = node.connect(&share_code).await?;
    open_connection_stage(app, state, link, "对方的摊位", endpoint_id, password).await
}

async fn open_discovered_inner(
    app: &AppHandle,
    state: &AppState,
    endpoint_id: String,
    title: String,
    password: String,
) -> anyhow::Result<StageInfo> {
    let endpoint_id = endpoint_id.trim().to_string();
    if endpoint_id.is_empty() {
        anyhow::bail!("这个摊位的地址无效");
    }
    let title = title.trim();
    let title = if title.is_empty() {
        "广场上的摊位"
    } else {
        title
    };
    let password = normalize_password(&password)?.unwrap_or_default();
    let node = state.node().await?;
    let link = node.connect_endpoint(&endpoint_id).await?;
    open_connection_stage(app, state, link, title, endpoint_id, password).await
}

async fn open_connection_stage(
    app: &AppHandle,
    state: &AppState,
    link: GuestLink,
    title: &str,
    endpoint_id: String,
    password: String,
) -> anyhow::Result<StageInfo> {
    if let Err(err) = check_password(&link, &password).await {
        link.connection.close(0u8.into(), b"password");
        return Err(err);
    }
    let traffic = match state.node().await {
        Ok(node) => node.traffic(),
        Err(err) => {
            link.connection.close(0u8.into(), b"stage failed");
            return Err(err);
        }
    };
    let proxy = match GuestProxy::start(link.clone(), traffic, password.clone()).await {
        Ok(proxy) => proxy,
        Err(err) => {
            link.connection.close(0u8.into(), b"stage failed");
            return Err(err);
        }
    };
    let label = next_stage_label();
    let proxy_url = proxy.url();
    // Close the previous stage first (by its label). Attaching then dismissing
    // races on Android: StageActivity.close() used to finish the newest activity
    // and leave MainActivity's empty StageView — a black/blank screen when
    // switching to a helper relay.
    let keep_helper = matches!(link.trust, PathTrust::HelperBridge { .. });
    dismiss_stage(app, state, !keep_helper).await;
    if let Err(err) = attach_stage(app, &label, &proxy_url, proxy.port, endpoint_id.clone(), title.to_string()) {
        proxy.shutdown();
        link.connection.close(0u8.into(), b"stage failed");
        return Err(err);
    }
    *state.stage.lock().await = Some(StageSession {
        label: label.clone(),
        guest: Some(GuestSession {
            proxy,
            link,
            endpoint_id: endpoint_id.clone(),
            title: title.to_string(),
            password,
        }),
    });
    // Resume/wake any waiting downloads for this stall now that the proxy is live.
    let origin = proxy_url.trim_end_matches('/').to_string();
    let app2 = app.clone();
    let endpoint_for_dl = endpoint_id.clone();
    tauri::async_runtime::spawn(async move {
        let mgr = app2.state::<crate::state::AppState>().downloads.clone();
        let _ = mgr.resume_waiting_for_endpoint(app2.clone(), &endpoint_for_dl, origin).await;
    });
    Ok(StageInfo {
        label,
        title: title.to_string(),
        kind: "guest".to_string(),
        endpoint_id: Some(endpoint_id),
    })
}

async fn use_helper_inner(
    app: &AppHandle,
    state: &AppState,
    helper_id: String,
) -> anyhow::Result<StageInfo> {
    let (endpoint_id, title, password) = {
        let stage = state.stage.lock().await;
        let Some(guest) = stage.as_ref().and_then(|stage| stage.guest.as_ref()) else {
            anyhow::bail!("先打开一间摊，再切换互助中继");
        };
        (
            guest.endpoint_id.clone(),
            guest.title.clone(),
            guest.password.clone(),
        )
    };
    let target: iroh::EndpointId = endpoint_id
        .parse()
        .map_err(|_| anyhow::anyhow!("这个摊位的地址无效"))?;
    let node = state.node().await?;
    let link = node.dial_helper_to(&helper_id, target).await?;
    open_connection_stage(app, state, link, &title, endpoint_id, password).await
}

fn normalize_password(raw: &str) -> anyhow::Result<Option<String>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > 48 {
        anyhow::bail!("密码最多 48 个字");
    }
    if trimmed.chars().any(|ch| ch.is_control()) {
        anyhow::bail!("密码里不能有控制字符");
    }
    Ok(Some(trimmed.to_string()))
}

async fn check_password(link: &GuestLink, password: &str) -> anyhow::Result<()> {
    if password.is_empty() {
        return Ok(());
    }
    let (mut send, mut recv) = open_guest_stream(&link.connection, &link.trust, &link.secret)
        .await
        .map_err(|err| anyhow::anyhow!("打开加密流失败: {err:?}"))?;
    let frame = crate::p2p::encode_request(&crate::p2p::RequestFrame {
        method: crate::p2p::Method::Get,
        target: "/".into(),
        range: None,
        content_type: None,
        body: Vec::new(),
        pass: password.to_string(),
    })?;
    send.write_all(&frame).await?;
    send.shutdown()
        .await
        .map_err(|err| anyhow::anyhow!("结束密码确认失败: {err:?}"))?;
    let head = read_response_head_any(&mut recv).await?;
    if head.status() != 401 {
        return Ok(());
    }
    let mut body = Vec::new();
    recv.take(256)
        .read_to_end(&mut body)
        .await
        .unwrap_or_default();
    let message = String::from_utf8_lossy(&body).trim().to_string();
    anyhow::bail!(if message.is_empty() {
        "密码不对".to_string()
    } else {
        message
    })
}

fn stall_blurb(site: &StaticHost) -> (String, String) {
    let title = std::path::Path::new(&site.root_label)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(site.root_label.as_str());
    (title.to_string(), site.mode_label.clone())
}

async fn dismiss_stage(app: &AppHandle, state: &AppState, clear_helper: bool) {
    let previous = state.stage.lock().await.take();
    if let Some(stage) = previous {
        close_stage_view(app, &stage.label);
        if let Some(guest) = stage.guest {
            // Preserve in-progress downloads so they can resume when same stall opens again.
            state.downloads.mark_waiting_for_endpoint(app, &guest.endpoint_id, None).await;
            guest.shutdown();
        }
    }
    if clear_helper {
        if let Some(node) = state.started_node() {
            node.clear_via_helper();
        }
    }
}

fn loopback_port(raw: &str) -> anyhow::Result<u16> {
    let url = url::Url::parse(raw)?;
    if url.scheme() != "http" || url.host_str() != Some("127.0.0.1") {
        anyhow::bail!("只能在闪摊里打开本机摊位");
    }
    url.port()
        .ok_or_else(|| anyhow::anyhow!("预览地址没有端口"))
}

#[cfg(test)]
mod tests {
    use super::clean_label;

    #[test]
    fn clean_label_keeps_trimmed_display_name() {
        assert_eq!(
            clean_label(Some("  我的照片  ".into())).as_deref(),
            Some("我的照片")
        );
    }

    #[test]
    fn clean_label_rejects_unsafe_names() {
        assert_eq!(clean_label(None), None);
        assert_eq!(clean_label(Some("   ".into())), None);
        assert_eq!(clean_label(Some("../photos".into())), None);
        assert_eq!(clean_label(Some("a\\b".into())), None);
        assert_eq!(clean_label(Some("a\n b".into())), None);
        assert_eq!(clean_label(Some("x".repeat(121))), None);
    }
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRecordDto {
    pub id: String,
    pub endpoint_id: String,
    pub stall_title: String,
    pub media_path: String,
    pub file_name: String,
    pub save_path: String,
    pub total_bytes: Option<u64>,
    pub downloaded_bytes: u64,
    pub speed_bps: u64,
    pub status: String,
    pub supports_range: bool,
    pub error: Option<String>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

fn download_dto(r: crate::downloads::DownloadRecord) -> DownloadRecordDto {
    let status = match r.status {
        crate::downloads::DownloadStatus::Queued => "queued",
        crate::downloads::DownloadStatus::Running => "running",
        crate::downloads::DownloadStatus::Paused => "paused",
        crate::downloads::DownloadStatus::WaitingStall => "waiting_stall",
        crate::downloads::DownloadStatus::Failed => "failed",
        crate::downloads::DownloadStatus::Completed => "completed",
        crate::downloads::DownloadStatus::Canceled => "canceled",
    }.to_string();
    DownloadRecordDto {
        id: r.id,
        endpoint_id: r.endpoint_id,
        stall_title: r.stall_title,
        media_path: r.media_path,
        file_name: r.file_name,
        save_path: r.save_path,
        total_bytes: r.total_bytes,
        downloaded_bytes: r.downloaded_bytes,
        speed_bps: r.speed_bps,
        status,
        supports_range: r.supports_range,
        error: r.error,
        created_at_ms: r.created_at_ms,
        updated_at_ms: r.updated_at_ms,
    }
}

#[tauri::command]
pub async fn downloads_list(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<DownloadRecordDto>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        #[derive(serde::Deserialize)]
        struct Resp { items: Vec<DownloadRecordDto> }
        let resp: Resp = app.state::<crate::mobile::MobileHandle>()
            .0
            .run_mobile_plugin("downloadsList", ())
            .map_err(|e| e.to_string())?;
        return Ok(resp.items);
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        let items = state.downloads.list().await?;
        Ok(items.into_iter().map(download_dto).collect())
    }
}

#[tauri::command]
pub async fn download_pause(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Option<DownloadRecordDto>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        #[derive(serde::Serialize)] #[serde(rename_all="camelCase")] struct A { id: String }
        app.state::<crate::mobile::MobileHandle>().0.run_mobile_plugin::<()>("downloadPause", A { id }).map_err(|e| e.to_string())?;
        return Ok(None);
    }
    #[cfg(not(target_os = "android"))]
    {
        let rec = state.downloads.pause(app, &id).await?;
        Ok(rec.map(download_dto))
    }
}

#[tauri::command]
pub async fn download_cancel(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Option<DownloadRecordDto>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        #[derive(serde::Serialize)] #[serde(rename_all="camelCase")] struct A { id: String }
        app.state::<crate::mobile::MobileHandle>().0.run_mobile_plugin::<()>("downloadCancel", A { id }).map_err(|e| e.to_string())?;
        return Ok(None);
    }
    #[cfg(not(target_os = "android"))]
    {
        let rec = state.downloads.cancel(app, &id).await?;
        Ok(rec.map(download_dto))
    }
}

#[tauri::command]
pub async fn download_resume(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Option<DownloadRecordDto>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        #[derive(serde::Serialize)] #[serde(rename_all="camelCase")] struct A { id: String, origin: Option<String> }
        // best-effort: no origin refresh from rust stage on android here
        app.state::<crate::mobile::MobileHandle>().0.run_mobile_plugin::<()>("downloadResume", A { id, origin: None }).map_err(|e| e.to_string())?;
        return Ok(None);
    }
    #[cfg(not(target_os = "android"))]
    {
        let origin = current_stage_origin_for_download(&state, &id).await;
        let rec = state.downloads.resume(app, &id, origin).await?;
        Ok(rec.map(download_dto))
    }
}

async fn current_stage_origin_for_download(state: &AppState, id: &str) -> Option<String> {
    let rec = state.downloads.get(id).await.ok().flatten()?;
    let stage = state.stage.lock().await;
    let guest = stage.as_ref()?.guest.as_ref()?;
    if guest.endpoint_id != rec.endpoint_id { return None; }
    Some(guest.proxy.url().trim_end_matches('/').to_string())
}

#[tauri::command]
pub async fn download_remove(app: AppHandle, state: State<'_, AppState>, id: String, delete_file: Option<bool>) -> Result<bool, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        #[derive(serde::Serialize)] #[serde(rename_all="camelCase")] struct A { id: String, delete_file: bool }
        #[derive(serde::Deserialize)] struct R { ok: bool }
        let r: R = app.state::<crate::mobile::MobileHandle>().0.run_mobile_plugin("downloadRemove", A { id, delete_file: delete_file.unwrap_or(false) }).map_err(|e| e.to_string())?;
        return Ok(r.ok);
    }
    #[cfg(not(target_os = "android"))]
    {
        state.downloads.remove(app, &id, delete_file.unwrap_or(false)).await
    }
}

#[tauri::command]
pub async fn download_clear_finished(app: AppHandle, state: State<'_, AppState>) -> Result<usize, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        #[derive(serde::Deserialize)] struct R { removed: usize }
        let r: R = app.state::<crate::mobile::MobileHandle>().0.run_mobile_plugin("downloadClearFinished", ()).map_err(|e| e.to_string())?;
        return Ok(r.removed);
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        state.downloads.clear_finished().await
    }
}

#[tauri::command]
pub async fn download_open_file(path: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    { let _ = path; return Err("手机端暂不支持直接打开文件".into()); }
    #[cfg(not(target_os = "android"))]
    {
        #[allow(deprecated)]
        std::process::Command::new(if cfg!(target_os = "macos") { "open" } else { "xdg-open" })
            .arg(&path)
            .spawn()
            .map_err(|e| format!("打开文件失败: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
pub async fn download_reveal_file(path: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    { let _ = path; return Err("手机端暂不支持定位文件".into()); }
    #[cfg(not(target_os = "android"))]
    {
        if cfg!(target_os = "macos") {
            std::process::Command::new("open").arg("-R").arg(&path).spawn().map_err(|e| format!("定位文件失败: {e}"))?;
        } else if cfg!(target_os = "windows") {
            std::process::Command::new("explorer").arg(format!("/select,{path}")).spawn().map_err(|e| format!("定位文件失败: {e}"))?;
        } else {
            let dir = std::path::Path::new(&path).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or(path);
            std::process::Command::new("xdg-open").arg(dir).spawn().map_err(|e| format!("定位文件失败: {e}"))?;
        }
        Ok(())
    }
}

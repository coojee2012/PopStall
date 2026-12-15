use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;
use tokio::sync::{Mutex, Notify};

const EVENT_STATE: &str = "download-state";
const CEILING: u64 = 32 * 1024 * 1024 * 1024;
const PROGRESS_EMIT_MS: u64 = 250;
const SPEED_WINDOW_MS: u64 = 1500;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    Queued,
    Running,
    Paused,
    WaitingStall,
    Failed,
    Completed,
    Canceled,
}

impl DownloadStatus {
    pub fn is_active(&self) -> bool {
        matches!(self, Self::Queued | Self::Running)
    }
    pub fn is_resumable(&self) -> bool {
        matches!(self, Self::Paused | Self::WaitingStall | Self::Failed)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRecord {
    pub id: String,
    pub endpoint_id: String,
    pub stall_title: String,
    pub media_path: String,
    pub file_name: String,
    pub save_path: String,
    pub part_path: String,
    pub total_bytes: Option<u64>,
    pub downloaded_bytes: u64,
    pub speed_bps: u64,
    pub status: DownloadStatus,
    pub supports_range: bool,
    pub error: Option<String>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    #[serde(default)]
    pub origin: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadSnapshot {
    pub items: Vec<DownloadRecord>,
}

#[derive(Debug, Clone)]
struct Runtime {
    cancel: Arc<Notify>,
    paused: bool,
}

#[derive(Debug)]
struct Inner {
    data_dir: PathBuf,
    items: Vec<DownloadRecord>,
    runtimes: HashMap<String, Runtime>,
    loaded: bool,
}

#[derive(Clone)]
pub struct DownloadManager {
    inner: Arc<Mutex<Inner>>,
}

impl DownloadManager {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                data_dir,
                items: Vec::new(),
                runtimes: HashMap::new(),
                loaded: false,
            })),
        }
    }

    async fn ensure_loaded(inner: &mut Inner) -> Result<(), String> {
        if inner.loaded {
            return Ok(());
        }
        let path = downloads_file(&inner.data_dir);
        match tokio::fs::read(&path).await {
            Ok(bytes) => {
                let mut items: Vec<DownloadRecord> = serde_json::from_slice(&bytes)
                    .map_err(|err| format!("读取下载记录失败: {err}"))?;
                for item in &mut items {
                    item.speed_bps = 0;
                    if matches!(item.status, DownloadStatus::Running | DownloadStatus::Queued) {
                        item.status = DownloadStatus::Paused;
                        item.error = item.error.take().or_else(|| Some("应用已退出".into()));
                    }
                }
                inner.items = items;
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                inner.items = Vec::new();
            }
            Err(err) => return Err(format!("读取下载记录失败: {err}")),
        }
        inner.loaded = true;
        Ok(())
    }

    async fn persist(inner: &Inner) -> Result<(), String> {
        let path = downloads_file(&inner.data_dir);
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|err| format!("创建下载目录失败: {err}"))?;
        }
        let tmp = path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(&inner.items)
            .map_err(|err| format!("序列化下载记录失败: {err}"))?;
        tokio::fs::write(&tmp, bytes)
            .await
            .map_err(|err| format!("写入下载记录失败: {err}"))?;
        tokio::fs::rename(&tmp, &path)
            .await
            .map_err(|err| format!("保存下载记录失败: {err}"))?;
        Ok(())
    }

    fn emit(app: &AppHandle, record: &DownloadRecord) {
        let _ = app.emit(EVENT_STATE, record);
    }

    pub async fn list(&self) -> Result<Vec<DownloadRecord>, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let mut items = inner.items.clone();
        items.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms));
        Ok(items)
    }

    pub async fn get(&self, id: &str) -> Result<Option<DownloadRecord>, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        Ok(inner.items.iter().find(|it| it.id == id).cloned())
    }

    pub async fn enqueue_new(
        &self,
        app: AppHandle,
        req: NewDownloadRequest,
    ) -> Result<DownloadRecord, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;

        // Reuse existing unfinished task for same endpoint+media_path+save_path when possible.
        if let Some(existing) = inner.items.iter_mut().find(|it| {
            it.endpoint_id == req.endpoint_id
                && it.media_path == req.media_path
                && it.save_path == req.save_path
                && it.status != DownloadStatus::Completed
        }) {
            existing.file_name = req.file_name.clone();
            existing.stall_title = req.stall_title.clone();
            existing.origin = Some(req.origin.clone());
            existing.error = None;
            existing.status = DownloadStatus::Queued;
            existing.updated_at_ms = now_ms();
            let record = existing.clone();
            let id = record.id.clone();
            inner.runtimes.insert(
                id.clone(),
                Runtime {
                    cancel: Arc::new(Notify::new()),
                    paused: false,
                },
            );
            Self::persist(&inner).await?;
            Self::emit(&app, &record);
            drop(inner);
            Self::spawn_worker(app, id);
            return Ok(record);
        }

        let id = make_id();
        let part_path = part_path_for(&req.save_path);
        let record = DownloadRecord {
            id: id.clone(),
            endpoint_id: req.endpoint_id,
            stall_title: req.stall_title,
            media_path: req.media_path,
            file_name: req.file_name,
            save_path: req.save_path,
            part_path: part_path.to_string_lossy().to_string(),
            total_bytes: None,
            downloaded_bytes: 0,
            speed_bps: 0,
            status: DownloadStatus::Queued,
            supports_range: false,
            error: None,
            created_at_ms: now_ms(),
            updated_at_ms: now_ms(),
            origin: Some(req.origin),
        };
        inner.items.push(record.clone());
        inner.runtimes.insert(
            id.clone(),
            Runtime {
                cancel: Arc::new(Notify::new()),
                paused: false,
            },
        );
        Self::persist(&inner).await?;
        Self::emit(&app, &record);
        drop(inner);
        Self::spawn_worker(app, id);
        Ok(record)
    }

    pub async fn pause(&self, app: AppHandle, id: &str) -> Result<Option<DownloadRecord>, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let Some(pos) = inner.items.iter().position(|it| it.id == id) else {
            return Ok(None);
        };
        let status = inner.items[pos].status.clone();
        if !status.is_active() {
            return Ok(Some(inner.items[pos].clone()));
        }
        if let Some(rt) = inner.runtimes.get_mut(id) {
            rt.paused = true;
            rt.cancel.notify_waiters();
        }
        inner.items[pos].status = DownloadStatus::Paused;
        inner.items[pos].speed_bps = 0;
        inner.items[pos].updated_at_ms = now_ms();
        let record = inner.items[pos].clone();
        Self::persist(&inner).await?;
        Self::emit(&app, &record);
        Ok(Some(record))
    }

    pub async fn cancel(&self, app: AppHandle, id: &str) -> Result<Option<DownloadRecord>, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let Some(pos) = inner.items.iter().position(|it| it.id == id) else {
            return Ok(None);
        };
        if let Some(rt) = inner.runtimes.get_mut(id) {
            rt.paused = false;
            rt.cancel.notify_waiters();
        }
        inner.items[pos].status = DownloadStatus::Canceled;
        inner.items[pos].speed_bps = 0;
        inner.items[pos].updated_at_ms = now_ms();
        let record = inner.items[pos].clone();
        Self::persist(&inner).await?;
        Self::emit(&app, &record);
        Ok(Some(record))
    }

    pub async fn resume(&self, app: AppHandle, id: &str, origin: Option<String>) -> Result<Option<DownloadRecord>, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let Some(pos) = inner.items.iter().position(|it| it.id == id) else {
            return Ok(None);
        };
        if matches!(inner.items[pos].status, DownloadStatus::Completed) {
            return Ok(Some(inner.items[pos].clone()));
        }
        if let Some(origin) = origin {
            inner.items[pos].origin = Some(origin);
        }
        if inner.items[pos].origin.is_none() {
            inner.items[pos].status = DownloadStatus::WaitingStall;
            inner.items[pos].error = Some("请先重新打开这个摊位，再继续下载".into());
            inner.items[pos].updated_at_ms = now_ms();
            let record = inner.items[pos].clone();
            Self::persist(&inner).await?;
            Self::emit(&app, &record);
            return Ok(Some(record));
        }
        inner.items[pos].status = DownloadStatus::Queued;
        inner.items[pos].error = None;
        inner.items[pos].speed_bps = 0;
        inner.items[pos].updated_at_ms = now_ms();
        let record = inner.items[pos].clone();
        let cancel = inner
            .runtimes
            .get(id)
            .map(|rt| rt.cancel.clone())
            .unwrap_or_else(|| Arc::new(Notify::new()));
        inner.runtimes.insert(id.to_string(), Runtime { cancel, paused: false });
        Self::persist(&inner).await?;
        Self::emit(&app, &record);
        drop(inner);
        Self::spawn_worker(app, id.to_string());
        Ok(Some(record))
    }

    pub async fn remove(&self, app: AppHandle, id: &str, delete_file: bool) -> Result<bool, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let Some(pos) = inner.items.iter().position(|it| it.id == id) else {
            return Ok(false);
        };
        if let Some(rt) = inner.runtimes.get_mut(id) {
            rt.paused = false;
            rt.cancel.notify_waiters();
        }
        let record = inner.items.remove(pos);
        inner.runtimes.remove(id);
        Self::persist(&inner).await?;
        drop(inner);
        let _ = app.emit(
            EVENT_STATE,
            serde_json::json!({"id": id, "removed": true}),
        );
        if delete_file {
            let _ = tokio::fs::remove_file(&record.part_path).await;
            let _ = tokio::fs::remove_file(&record.save_path).await;
        } else if record.status != DownloadStatus::Completed {
            let _ = tokio::fs::remove_file(&record.part_path).await;
        }
        Ok(true)
    }

    pub async fn clear_finished(&self) -> Result<usize, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let before = inner.items.len();
        inner.items.retain(|it| !matches!(it.status, DownloadStatus::Completed | DownloadStatus::Canceled | DownloadStatus::Failed));
        let removed = before - inner.items.len();
        if removed > 0 {
            Self::persist(&inner).await?;
        }
        Ok(removed)
    }

    pub async fn mark_waiting_for_endpoint(&self, app: &AppHandle, endpoint_id: &str, origin: Option<String>) {
        let mut inner = match self.inner.lock().await {
            guard => guard,
        };
        if Self::ensure_loaded(&mut inner).await.is_err() {
            return;
        }
        let mut changed: Vec<DownloadRecord> = Vec::new();
        let mut cancel_ids: Vec<String> = Vec::new();
        for item in &mut inner.items {
            if item.endpoint_id != endpoint_id {
                continue;
            }
            match (&origin, &item.status) {
                (Some(origin), DownloadStatus::WaitingStall) => {
                    item.origin = Some(origin.clone());
                    item.status = DownloadStatus::Queued;
                    item.error = None;
                    item.updated_at_ms = now_ms();
                    changed.push(item.clone());
                }
                (Some(origin), DownloadStatus::Queued | DownloadStatus::Running) => {
                    item.origin = Some(origin.clone());
                    item.updated_at_ms = now_ms();
                    changed.push(item.clone());
                }
                (None, DownloadStatus::Queued | DownloadStatus::Running) => {
                    item.status = DownloadStatus::WaitingStall;
                    item.error = Some("摊位已关闭，重新打开后可继续".to_string());
                    item.speed_bps = 0;
                    item.updated_at_ms = now_ms();
                    cancel_ids.push(item.id.clone());
                    changed.push(item.clone());
                }
                _ => {}
            }
        }
        for id in &cancel_ids {
            if let Some(rt) = inner.runtimes.get(id) {
                rt.cancel.notify_waiters();
            }
        }
        if changed.is_empty() {
            return;
        }
        let _ = Self::persist(&inner).await;
        for rec in &changed {
            Self::emit(app, rec);
        }
        let ids: Vec<String> = changed
            .iter()
            .filter(|r| r.status == DownloadStatus::Queued)
            .map(|r| r.id.clone())
            .collect();
        drop(inner);
        for id in ids {
            Self::spawn_worker(app.clone(), id);
        }
    }

    pub fn spawn_worker(app: AppHandle, id: String) {
        tauri::async_runtime::spawn(async move {
            let state = app.state::<crate::state::AppState>();
            let mgr = state.downloads.clone();
            mgr.run_one(app.clone(), id).await;
        });
    }
}

#[derive(Debug, Clone)]
pub struct NewDownloadRequest {
    pub endpoint_id: String,
    pub stall_title: String,
    pub media_path: String,
    pub file_name: String,
    pub save_path: String,
    pub origin: String,
}

impl DownloadManager {
    async fn run_one(&self, app: AppHandle, id: String) {
        let (record, cancel, paused_flag) = {
            let mut inner = self.inner.lock().await;
            if Self::ensure_loaded(&mut inner).await.is_err() {
                return;
            }
            let Some(pos) = inner.items.iter().position(|it| it.id == id) else {
                return;
            };
            if matches!(inner.items[pos].status, DownloadStatus::Completed | DownloadStatus::Canceled) {
                return;
            }
            let Some(origin) = inner.items[pos].origin.clone() else {
                inner.items[pos].status = DownloadStatus::WaitingStall;
                inner.items[pos].error = Some("请先重新打开这个摊位，再继续下载".into());
                inner.items[pos].updated_at_ms = now_ms();
                let rec = inner.items[pos].clone();
                let _ = Self::persist(&inner).await;
                Self::emit(&app, &rec);
                return;
            };
            let _ = origin;
            inner.items[pos].status = DownloadStatus::Running;
            inner.items[pos].error = None;
            inner.items[pos].speed_bps = 0;
            inner.items[pos].updated_at_ms = now_ms();
            let rec = inner.items[pos].clone();
            let rt = inner.runtimes.entry(id.clone()).or_insert_with(|| Runtime {
                cancel: Arc::new(Notify::new()),
                paused: false,
            });
            rt.paused = false;
            let cancel = rt.cancel.clone();
            let paused_flag = rt.paused;
            let _ = Self::persist(&inner).await;
            Self::emit(&app, &rec);
            (rec, cancel, paused_flag)
        };
        let _ = paused_flag;

        let result = self.download_loop(&app, &id, cancel.clone()).await;
        match result {
            Ok(LoopOutcome::Completed(rec)) => {
                Self::emit(&app, &rec);
            }
            Ok(LoopOutcome::Paused(rec)) | Ok(LoopOutcome::Canceled(rec)) | Ok(LoopOutcome::Waiting(rec)) => {
                Self::emit(&app, &rec);
            }
            Err(err) => {
                let mut inner = self.inner.lock().await;
                let _ = Self::ensure_loaded(&mut inner).await;
                if let Some(pos) = inner.items.iter().position(|it| it.id == id) {
                    // If it was paused/canceled while erroring, keep that.
                    if matches!(inner.items[pos].status, DownloadStatus::Running | DownloadStatus::Queued) {
                        inner.items[pos].status = DownloadStatus::Failed;
                        inner.items[pos].error = Some(err);
                        inner.items[pos].speed_bps = 0;
                        inner.items[pos].updated_at_ms = now_ms();
                        let rec = inner.items[pos].clone();
                        let _ = Self::persist(&inner).await;
                        Self::emit(&app, &rec);
                    }
                }
            }
        }
        let _ = record;
    }

    async fn download_loop(&self, app: &AppHandle, id: &str, _cancel: Arc<Notify>) -> Result<LoopOutcome, String> {
        let (origin, media_path, save_path, part_path, mut downloaded, mut total, mut _supports_range) = {
            let mut inner = self.inner.lock().await;
            Self::ensure_loaded(&mut inner).await?;
            let pos = inner.items.iter().position(|it| it.id == id).ok_or_else(|| "下载任务不存在".to_string())?;
            let it = &inner.items[pos];
            let origin = it.origin.clone().ok_or_else(|| "请先重新打开这个摊位，再继续下载".to_string())?;
            (origin, it.media_path.clone(), it.save_path.clone(), it.part_path.clone(), it.downloaded_bytes, it.total_bytes, it.supports_range)
        };

        let url = format!("{}{}", origin.trim_end_matches('/'), media_path);
        let part = PathBuf::from(&part_path);
        if let Some(parent) = part.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(|e| format!("无法创建下载目录: {e}"))?;
        }

        // Reconcile local .part size.
        let meta_len = tokio::fs::metadata(&part).await.map(|m| m.len()).unwrap_or(0);
        if meta_len != downloaded {
            downloaded = meta_len;
            self.update_record(app, id, |it| { it.downloaded_bytes = downloaded; }).await?;
        }

        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| format!("创建下载客户端失败: {e}"))?;

        let mut attempt_offset = downloaded;
        let mut force_restart = false;
        // If we have partial bytes, try Range.
        let mut req = client.get(&url);
        if attempt_offset > 0 && !force_restart {
            req = req.header(reqwest::header::RANGE, format!("bytes={}-", attempt_offset));
        }
        let resp = req.send().await.map_err(|e| format!("连接下载源失败: {e}"))?;
        let status = resp.status();

        if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE && attempt_offset > 0 {
            // maybe already complete; verify by HEAD/GET size if possible
            // Fall back to restart
            force_restart = true;
        }

        if force_restart || (attempt_offset > 0 && status == reqwest::StatusCode::OK) {
            // Server ignored range or we forced restart
            _supports_range = false;
            attempt_offset = 0;
            downloaded = 0;
            let _ = tokio::fs::remove_file(&part).await;
            self.update_record(app, id, |it| {
                it.downloaded_bytes = 0;
                it.supports_range = false;
                it.total_bytes = None;
            }).await?;
            // Need to use this response if 200, else refetch.
        }

        let (mut resp, offset, append) = if attempt_offset > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT {
            _supports_range = true;
            if let Some(total_size) = parse_total_from_content_range(resp.headers()) {
                total = Some(total_size);
            } else if total.is_none() {
                if let Some(len) = resp.headers().get(reqwest::header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|s| s.parse::<u64>().ok()) {
                    total = Some(attempt_offset + len);
                }
            }
            self.update_record(app, id, |it| { it.supports_range = true; it.total_bytes = total; }).await?;
            (resp, attempt_offset, true)
        } else if attempt_offset > 0 && status == reqwest::StatusCode::OK {
            // server ignored range; restart from scratch using this response
            _supports_range = false;
            downloaded = 0;
            attempt_offset = 0;
            let _ = tokio::fs::remove_file(&part).await;
            total = resp.headers().get(reqwest::header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|s| s.parse::<u64>().ok());
            self.update_record(app, id, |it| {
                it.supports_range = false;
                it.downloaded_bytes = 0;
                it.total_bytes = total;
            }).await?;
            (resp, 0u64, false)
        } else if status.is_success() {
            let fresh_total = resp.headers().get(reqwest::header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|s| s.parse::<u64>().ok());
            total = fresh_total;
            if downloaded > 0 {
                downloaded = 0;
                let _ = tokio::fs::remove_file(&part).await;
            }
            self.update_record(app, id, |it| { it.total_bytes = total; it.downloaded_bytes = 0; it.supports_range = false; }).await?;
            (resp, 0u64, false)
        } else if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
            if let Some(t) = total {
                if downloaded >= t && t > 0 {
                    return self.finish_file(app, id, &part, &PathBuf::from(&save_path)).await.map(LoopOutcome::Completed);
                }
            }
            downloaded = 0;
            let _ = tokio::fs::remove_file(&part).await;
            self.update_record(app, id, |it| { it.downloaded_bytes = 0; it.total_bytes = None; it.supports_range = false; }).await?;
            let resp2 = client.get(&url).send().await.map_err(|e| format!("重新连接下载源失败: {e}"))?;
            if !resp2.status().is_success() {
                return Err(format!("下载失败 ({})", resp2.status()));
            }
            let fresh_total = resp2.headers().get(reqwest::header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|s| s.parse::<u64>().ok());
            self.update_record(app, id, |it| { it.total_bytes = fresh_total; }).await?;
            (resp2, 0u64, false)
        } else {
            return Err(format!("下载失败 ({status})"));
        };

        let mut file = if append || offset > 0 {
            tokio::fs::OpenOptions::new().create(true).append(true).open(&part).await
        } else {
            tokio::fs::OpenOptions::new().create(true).write(true).truncate(true).open(&part).await
        }
        .map_err(|e| format!("无法写入文件: {e}"))?;

        // if offset specified but file shorter, restart safely
        let actual_len = tokio::fs::metadata(&part).await.map(|m| m.len()).unwrap_or(0);
        if offset > 0 && actual_len != offset {
            // mismatch; restart from scratch
            drop(file);
            let _ = tokio::fs::remove_file(&part).await;
            self.update_record(app, id, |it| { it.downloaded_bytes = 0; it.supports_range = false; it.total_bytes = None; }).await?;
            return Err("本地临时文件与下载进度不一致，请重试".into());
        }
        if offset == 0 && !append {
            downloaded = 0;
        }

        let mut last_emit = std::time::Instant::now();
        let mut window_start = std::time::Instant::now();
        let mut window_bytes: u64 = 0;
        let mut speed_bps: u64 = 0;

        loop {
            if self.is_cancel_requested(id).await {
                let rec = self.mark_canceled(app, id).await?;
                return Ok(LoopOutcome::Canceled(rec));
            }
            if self.is_waiting_stall(id).await {
                let rec = self.get(id).await?.ok_or_else(|| "下载任务不存在".to_string())?;
                return Ok(LoopOutcome::Waiting(rec));
            }
            if self.is_paused(id).await {
                let rec = self.mark_paused(app, id).await?;
                return Ok(LoopOutcome::Paused(rec));
            }

            let chunk = match tokio::time::timeout(Duration::from_secs(30), resp.chunk()).await {
                Ok(Ok(Some(chunk))) => chunk,
                Ok(Ok(None)) => break,
                Ok(Err(err)) => return Err(format!("下载中断: {err}")),
                Err(_) => return Err("下载超时".into()),
            };
            file.write_all(&chunk).await.map_err(|e| format!("写入失败: {e}"))?;
            downloaded += chunk.len() as u64;
            window_bytes += chunk.len() as u64;
            if downloaded > CEILING {
                let _ = tokio::fs::remove_file(&part).await;
                return Err("文件超过 32 GB".into());
            }

            let now = std::time::Instant::now();
            let win_ms = now.duration_since(window_start).as_millis() as u64;
            if win_ms >= SPEED_WINDOW_MS {
                speed_bps = window_bytes.saturating_mul(1000) / win_ms.max(1);
                window_start = now;
                window_bytes = 0;
            }
            if now.duration_since(last_emit).as_millis() as u64 >= PROGRESS_EMIT_MS {
                last_emit = now;
                let _total = total;
                self.update_record(app, id, |it| {
                    it.downloaded_bytes = downloaded;
                    it.total_bytes = total;
                    it.speed_bps = speed_bps;
                    it.status = DownloadStatus::Running;
                }).await?;
            }
        }

        file.flush().await.map_err(|e| format!("写入失败: {e}"))?;
        drop(file);

        // If we know total, verify.
        if let Some(t) = total {
            if downloaded < t {
                return Err(format!("下载中断：已收到 {downloaded}/{t} 字节"));
            }
        }

        let rec = self.finish_file(app, id, &part, &PathBuf::from(&save_path)).await?;
        Ok(LoopOutcome::Completed(rec))
    }

    async fn finish_file(&self, app: &AppHandle, id: &str, part: &Path, dest: &Path) -> Result<DownloadRecord, String> {
        if let Some(parent) = dest.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(|e| format!("无法创建目标目录: {e}"))?;
        }
        // remove existing target then rename
        if tokio::fs::metadata(dest).await.is_ok() {
            let _ = tokio::fs::remove_file(dest).await;
        }
        tokio::fs::rename(part, dest).await.map_err(|e| format!("无法完成保存: {e}"))?;
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let pos = inner.items.iter().position(|it| it.id == id).ok_or_else(|| "下载任务不存在".to_string())?;
        inner.items[pos].status = DownloadStatus::Completed;
        inner.items[pos].speed_bps = 0;
        inner.items[pos].error = None;
        inner.items[pos].updated_at_ms = now_ms();
        let final_len = tokio::fs::metadata(dest).await.map(|m| m.len()).unwrap_or(inner.items[pos].downloaded_bytes);
        inner.items[pos].downloaded_bytes = final_len;
        if inner.items[pos].total_bytes.is_none() {
            inner.items[pos].total_bytes = Some(final_len);
        }
        let rec = inner.items[pos].clone();
        Self::persist(&inner).await?;
        Ok(rec)
    }

    async fn update_record<F: FnOnce(&mut DownloadRecord)>(&self, app: &AppHandle, id: &str, f: F) -> Result<Option<DownloadRecord>, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let Some(pos) = inner.items.iter().position(|it| it.id == id) else { return Ok(None); };
        f(&mut inner.items[pos]);
        inner.items[pos].updated_at_ms = now_ms();
        let rec = inner.items[pos].clone();
        Self::persist(&inner).await?;
        Self::emit(app, &rec);
        Ok(Some(rec))
    }

    async fn mark_paused(&self, app: &AppHandle, id: &str) -> Result<DownloadRecord, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let pos = inner.items.iter().position(|it| it.id == id).ok_or_else(|| "下载任务不存在".to_string())?;
        inner.items[pos].status = DownloadStatus::Paused;
        inner.items[pos].speed_bps = 0;
        inner.items[pos].updated_at_ms = now_ms();
        let rec = inner.items[pos].clone();
        Self::persist(&inner).await?;
        Ok(rec)
    }

    async fn mark_canceled(&self, app: &AppHandle, id: &str) -> Result<DownloadRecord, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let pos = inner.items.iter().position(|it| it.id == id).ok_or_else(|| "下载任务不存在".to_string())?;
        inner.items[pos].status = DownloadStatus::Canceled;
        inner.items[pos].speed_bps = 0;
        inner.items[pos].updated_at_ms = now_ms();
        let rec = inner.items[pos].clone();
        Self::persist(&inner).await?;
        Ok(rec)
    }

    async fn is_paused(&self, id: &str) -> bool {
        let inner = self.inner.lock().await;
        inner.runtimes.get(id).map(|r| r.paused).unwrap_or(false)
    }
    async fn is_cancel_requested(&self, id: &str) -> bool {
        let inner = self.inner.lock().await;
        match inner.items.iter().find(|it| it.id == id) {
            Some(it) => matches!(it.status, DownloadStatus::Canceled),
            None => true,
        }
    }

    async fn is_waiting_stall(&self, id: &str) -> bool {
        let inner = self.inner.lock().await;
        match inner.items.iter().find(|it| it.id == id) {
            Some(it) => matches!(it.status, DownloadStatus::WaitingStall),
            None => false,
        }
    }
}

#[derive(Debug)]
enum LoopOutcome {
    Completed(DownloadRecord),
    Paused(DownloadRecord),
    Canceled(DownloadRecord),
    Waiting(DownloadRecord),
}

fn downloads_file(data_dir: &Path) -> PathBuf {
    data_dir.join("downloads.json")
}

fn part_path_for(save_path: &str) -> PathBuf {
    let p = PathBuf::from(save_path);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("bin");
    p.with_extension(format!("{ext}.part"))
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn make_id() -> String {
    format!("dl-{}-{}", now_ms(), &uuid_like())
}

fn uuid_like() -> String {
    // simple random hex without adding uuid crate
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let c = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{:x}{:x}", now_ms(), c)
}

fn parse_total_from_content_range(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    let v = headers.get(reqwest::header::CONTENT_RANGE)?.to_str().ok()?;
    // bytes start-end/total
    let (_, total) = v.rsplit_once('/')?;
    if total == "*" { return None; }
    total.parse::<u64>().ok()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequestInput {
    pub endpoint_id: String,
    pub stall_title: String,
    pub media_path: String,
    pub file_name: String,
    pub save_path: String,
    pub origin: String,
}

impl DownloadManager {
    pub async fn active_origin_for_endpoint(&self, endpoint_id: &str) -> Result<Option<String>, String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        Ok(inner.items.iter().find(|it| it.endpoint_id == endpoint_id).and_then(|it| it.origin.clone()))
    }

    pub async fn resume_waiting_for_endpoint(&self, app: AppHandle, endpoint_id: &str, origin: String) -> Result<(), String> {
        let mut inner = self.inner.lock().await;
        Self::ensure_loaded(&mut inner).await?;
        let mut ids = Vec::new();
        for item in &mut inner.items {
            if item.endpoint_id != endpoint_id { continue; }
            match item.status {
                DownloadStatus::WaitingStall => {
                    item.origin = Some(origin.clone());
                    item.status = DownloadStatus::Queued;
                    item.error = None;
                    item.updated_at_ms = now_ms();
                    ids.push(item.id.clone());
                }
                DownloadStatus::Queued | DownloadStatus::Running => {
                    item.origin = Some(origin.clone());
                }
                // Paused/Failed are explicit user-visible states; keep them unless user resumes.
                _ => {}
            }
        }
        if !ids.is_empty() { Self::persist(&inner).await?; }
        let records: Vec<DownloadRecord> = inner.items.iter().filter(|it| it.endpoint_id==endpoint_id).cloned().collect();
        drop(inner);
        for rec in records { Self::emit(&app, &rec); }
        for id in ids { Self::spawn_worker(app.clone(), id); }
        Ok(())
    }
}


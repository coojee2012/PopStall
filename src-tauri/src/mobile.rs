use serde::{Deserialize, Serialize};
#[cfg(target_os = "android")]
use tauri::{AppHandle, Manager};
use tauri::{
    State, Wry,
    plugin::{Builder, TauriPlugin},
};

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedFolder {
    pub path: String,
    pub label: String,
    #[serde(default)]
    pub snapshot: bool,
}

#[cfg(target_os = "android")]
pub struct MobileHandle(pub tauri::plugin::PluginHandle<Wry>);

#[cfg(not(target_os = "android"))]
pub struct MobileHandle;

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("popstall-mobile")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api.register_android_plugin("app.popstall.android", "SafPlugin")?;
                app.manage(MobileHandle(handle));
            }
            #[cfg(not(target_os = "android"))]
            {
                let _ = (app, api);
            }
            Ok(())
        })
        .build()
}

#[tauri::command]
pub fn app_platform() -> &'static str {
    if cfg!(target_os = "android") {
        "android"
    } else {
        "desktop"
    }
}

#[tauri::command]
pub async fn pick_saf_folder(handle: State<'_, MobileHandle>) -> Result<PickedFolder, String> {
    #[cfg(target_os = "android")]
    {
        handle
            .0
            .run_mobile_plugin("pickFolder", ())
            .map_err(|err| err.to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = handle;
        Err("SAF folder picker is only available on Android".to_string())
    }
}

#[derive(Debug, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct StageDismissNotice {
    label: Option<String>,
}

/// Android: StageActivity closed by system back — consume the pending label once.
#[tauri::command]
pub async fn take_android_stage_dismiss(
    handle: State<'_, MobileHandle>,
) -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    {
        let notice: StageDismissNotice = handle
            .0
            .run_mobile_plugin("takeStageDismiss", ())
            .map_err(|err| err.to_string())?;
        Ok(notice.label.filter(|value| !value.is_empty()))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = handle;
        Ok(None)
    }
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StageRequest<'a> {
    url: &'a str,
    label: &'a str,
    port: u16,
    endpoint_id: &'a str,
    stall_title: &'a str,
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LabelRequest<'a> {
    label: &'a str,
}

#[cfg(target_os = "android")]
pub fn open_stage(app: &AppHandle, label: &str, url: &str, port: u16, endpoint_id: &str, stall_title: &str) -> anyhow::Result<()> {
    app.state::<MobileHandle>()
        .0
        .run_mobile_plugin::<()>("openStage", StageRequest { url, label, port, endpoint_id, stall_title })
        .map(|_| ())
        .map_err(|err| anyhow::anyhow!("打开摊位页面失败: {err}"))
}

#[cfg(not(target_os = "android"))]
pub fn open_stage(_app: &tauri::AppHandle, _label: &str, _url: &str, _port: u16, _endpoint_id: &str, _stall_title: &str) -> anyhow::Result<()> {
    Ok(())
}

#[cfg(target_os = "android")]
pub fn close_stage(app: &AppHandle, label: &str) {
    #[cfg(target_os = "android")]
    {
        if let Err(err) = app
            .state::<MobileHandle>()
            .0
            .run_mobile_plugin::<()>("closeStage", LabelRequest { label })
        {
            tracing::warn!(%err, "close Android stage failed");
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, label);
    }
}

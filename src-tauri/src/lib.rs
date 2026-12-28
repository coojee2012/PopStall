mod commands;
mod downloads;
mod mobile;
mod netdebug;
mod p2p;
mod paths;
mod proxy;
mod security;
mod server;
mod state;
mod storage;
mod tools;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{Manager, RunEvent};

use crate::state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "popstall_lib=info,iroh=info".into()),
        )
        .try_init();

    #[cfg(target_os = "android")]
    {
        // jubarte-render searches desktop font folders by default; Android
        // keeps its faces in /system/fonts. Its persistent font index needs a
        // writable path, so keep the index in memory instead.
        unsafe {
            std::env::set_var("JUBARTE_FONT_DIR", "/system/fonts");
        }
        jubarte_render::convert::disable_font_index_writes();
    }

    let exit_handled = Arc::new(AtomicBool::new(false));
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(mobile::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            crate::paths::init(&dir);
            crate::netdebug::init(&dir);
            app.manage(AppState::new(dir));
            #[cfg(not(target_os = "android"))]
            {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.maximize();
                }
            }
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let state = handle.state::<AppState>();
                if let Err(err) = state.node().await {
                    tracing::warn!(%err, "P2P node failed to start");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            mobile::app_platform,
            mobile::pick_saf_folder,
            mobile::take_android_stage_dismiss,
            commands::scan_folder,
            commands::start_host,
            commands::stop_host,
            commands::host_status,
            commands::open_preview,
            commands::open_guest,
            commands::list_plaza,
            commands::talk_snapshot,
            commands::talk_send,
            commands::traffic,
            commands::route_status,
            commands::helper_status,
            commands::helper_set,
            commands::helper_list,
            commands::use_helper,
            commands::open_discovered,
            commands::place_stage_bounds,
            commands::close_stage,
            commands::downloads_list,
            commands::download_pause,
            commands::download_resume,
            commands::download_cancel,
            commands::download_remove,
            commands::download_clear_finished,
            commands::download_open_file,
            commands::download_reveal_file,
            tools::wechat::tool_wechat_plan,
            tools::wechat::tool_wechat_recognize,
            tools::wechat::tool_wechat_build,
            tools::convert::tool_convert_pdf_to_word,
            tools::convert::tool_convert_word_to_pdf,
            tools::audit::tool_audit_scan,
            tools::audit::tool_audit_clean,
            tools::audit::tool_audit_verify,
            tools::dedupe::tool_dedupe_scan,
            tools::dedupe::tool_dedupe_remove,
            tools::preflight::tool_preflight_scan,
            tools::preflight::tool_preflight_clean,
            tools::similar::tool_similar_scan,
            tools::similar::tool_similar_remove,
            tools::metadata::tool_metadata_clean,
            tools::qr::tool_share_qr_svg,
            tools::share_card::tool_share_card_save,
            tools::index_page::tool_index_generate,
            tools::image_shrink::tool_image_shrink,
            tools::pdf::tool_pdf_merge,
            tools::pdf::tool_pdf_split,
            tools::pdf::tool_pdf_images,
            tools::pdf::tool_pdf_organize,
            tools::csv_tool::tool_csv_tool,
            tools::doc_text::tool_doc_text_extract,
            tools::doc_meta::tool_doc_metadata_clean,
            tools::rename::tool_rename_plan,
            tools::rename::tool_rename_apply,
            tools::rename::tool_rename_undo,
            tools::xlsx_tool::tool_xlsx_tool,
            tools::ocr_tool::tool_ocr_images,
            tools::archive_tool::tool_archive_pack,
            tools::archive_tool::tool_archive_unpack,
            tools::archive_tool::tool_crypto_encrypt,
            tools::archive_tool::tool_crypto_decrypt,
            tools::image_format::tool_image_format,
            tools::pdf_extra::tool_pdf_render,
            tools::pdf_extra::tool_pdf_compress,
            tools::pdf_extra::tool_pdf_mark,
            tools::table_diff::tool_table_diff,
            tools::doc_diff::tool_doc_diff,
            tools::folder_diff::tool_folder_diff,
            tools::split_archive::tool_split_archive,
            tools::date_archive::tool_date_archive_plan,
            tools::date_archive::tool_date_archive_apply,
            tools::date_archive::tool_date_archive_undo,
            tools::qr_batch::tool_qr_batch,
            tools::text_tool::tool_text_tool,
            tools::ppt_text::tool_ppt_text,
            tools::chart_tool::tool_chart_build,
            tools::big_files::tool_big_files,
            tools::calendar_tool::tool_calendar_ics,
            tools::image_mark::tool_image_mark,
            tools::yys_clicker::tool_yys_clicker_start,
            tools::yys_clicker::tool_yys_clicker_stop,
            tools::yys_clicker::tool_yys_clicker_status,
            tools::yys_clicker::tool_yys_clicker_mouse_position
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(move |app, event| match event {
        RunEvent::ExitRequested { api, code, .. } => {
            if code == Some(tauri::RESTART_EXIT_CODE) {
                return;
            }
            if exit_handled.swap(true, Ordering::AcqRel) {
                return;
            }
            api.prevent_exit();
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(node) = app.state::<AppState>().started_node() {
                    node.shutdown_helper().await;
                }
                app.exit(0);
            });
        }
        RunEvent::Exit => {
            if exit_handled.swap(true, Ordering::AcqRel) {
                return;
            }
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(node) = app.state::<AppState>().started_node() {
                    node.shutdown_helper().await;
                }
            });
        }
        _ => {}
    });
}

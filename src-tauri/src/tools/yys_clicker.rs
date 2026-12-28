//! Desktop auto clicker inspired by game/auto3.py (macOS + Windows).
//! Runs in a background thread and emits progress events to the frontend.

use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::state::AppState;

const EVENT: &str = "yys-clicker-state";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YysClickStep {
    pub point: [i32; 2],
    pub wait_secs: u64,
    pub clicks: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YysClickerConfig {
    pub steps: Vec<YysClickStep>,
    pub loops: u32,
    pub offset: i32,
    pub start_delay_secs: u64,
}

impl Default for YysClickerConfig {
    fn default() -> Self {
        Self {
            steps: vec![
                YysClickStep { point: [4381, 1020], wait_secs: 35, clicks: 1 },
                YysClickStep { point: [3747, 849], wait_secs: 5, clicks: 2 },
            ],
            loops: 1000,
            offset: 5,
            start_delay_secs: 10,
        }
    }
}



fn emit_and_store(app: &AppHandle, status_arc: &Arc<std::sync::Mutex<YysClickerStatus>>, status: &YysClickerStatus) {
    if let Ok(mut guard) = status_arc.lock() {
        *guard = status.clone();
    }
    let _ = app.emit(EVENT, status);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YysClickerStatus {
    pub running: bool,
    pub current_loop: u32,
    pub total_loops: u32,
    pub phase: String,
    pub countdown: u64,
    pub message: String,
    pub config: YysClickerConfig,
}

pub struct YysClickerHandle {
    stop: Arc<AtomicBool>,
    status: Arc<std::sync::Mutex<YysClickerStatus>>,
}

#[tauri::command]
pub async fn tool_yys_clicker_status(state: State<'_, AppState>) -> Result<YysClickerStatus, String> {
    let guard = state.yys_clicker.lock().await;
    Ok(match guard.as_ref() {
        Some(handle) => handle.status.lock().unwrap_or_else(|e| e.into_inner()).clone(),
        None => YysClickerStatus {
            running: false,
            current_loop: 0,
            total_loops: 0,
            phase: "idle".to_string(),
            countdown: 0,
            message: "未运行".to_string(),
            config: YysClickerConfig::default(),
        },
    })
}

#[tauri::command]
pub async fn tool_yys_clicker_stop(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.yys_clicker.lock().await;
    if let Some(handle) = guard.take() {
        handle.stop.store(true, Ordering::SeqCst);
        let mut status = handle
            .status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        status.running = false;
        status.phase = "idle".to_string();
        status.countdown = 0;
        status.message = "已停止".to_string();
        if let Ok(mut guard) = handle.status.lock() {
            *guard = status.clone();
        }
        let _ = app.emit(EVENT, status);
    } else {
        let _ = app.emit(
            EVENT,
            YysClickerStatus {
                running: false,
                current_loop: 0,
                total_loops: 0,
                phase: "idle".to_string(),
                countdown: 0,
                message: "已停止".to_string(),
                config: YysClickerConfig::default(),
            },
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn tool_yys_clicker_mouse_position() -> Result<[i32; 2], String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        return get_mouse_pos().map(|(x, y)| [x, y]);
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Err("这个工具目前只支持 macOS 和 Windows。".to_string())
    }
}

#[tauri::command]
pub async fn tool_yys_clicker_start(
    app: AppHandle,
    state: State<'_, AppState>,
    config: YysClickerConfig,
) -> Result<YysClickerStatus, String> {
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (app, state, config);
        return Err("这个工具目前只支持 macOS 和 Windows。".to_string());
    }

    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        validate(&config)?;
        let mut guard = state.yys_clicker.lock().await;
        if guard.is_some() {
            return Err("自动点击器已经在运行。".to_string());
        }
        let stop = Arc::new(AtomicBool::new(false));
        let initial = YysClickerStatus {
            running: true,
            current_loop: 0,
            total_loops: config.loops,
            phase: "starting".to_string(),
            countdown: config.start_delay_secs,
            message: "准备开始".to_string(),
            config: config.clone(),
        };
        let status_arc = Arc::new(std::sync::Mutex::new(initial.clone()));
        let handle = YysClickerHandle {
            stop: stop.clone(),
            status: status_arc.clone(),
        };
        *guard = Some(handle);
        drop(guard);

        let app_clone = app.clone();
        let cfg = config.clone();
        let status_arc_for_cleanup = status_arc.clone();
        thread::spawn(move || {
            run_loop(app_clone.clone(), cfg.clone(), stop.clone(), status_arc.clone());
            let app2 = app_clone.clone();
            tauri::async_runtime::spawn(async move {
                let state = app2.state::<AppState>();
                let mut guard = state.yys_clicker.lock().await;
                let should_clear = guard
                    .as_ref()
                    .map(|h| Arc::ptr_eq(&h.stop, &stop))
                    .unwrap_or(false);
                if should_clear {
                    *guard = None;
                }
                drop(guard);
                if should_clear {
                    let last = status_arc_for_cleanup
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .clone();
                    let message = if last.phase == "done" {
                        "任务完成".to_string()
                    } else {
                        "已停止".to_string()
                    };
                    let status = YysClickerStatus {
                        running: false,
                        current_loop: last.current_loop,
                        total_loops: cfg.loops,
                        phase: if last.phase == "done" { "done".to_string() } else { "idle".to_string() },
                        countdown: 0,
                        message,
                        config: cfg,
                    };
                    let _ = app2.emit(EVENT, status);
                }
            });
        });

        Ok(initial)
    }
}

fn validate(config: &YysClickerConfig) -> Result<(), String> {
    if config.steps.is_empty() {
        return Err("至少需要一个点击位置。".to_string());
    }
    if config.steps.len() > 20 {
        return Err("最多支持 20 个点击位置。".to_string());
    }
    if config.loops == 0 || config.loops > 200000 {
        return Err("循环次数需要在 1 到 200000 之间。".to_string());
    }
    for (idx, step) in config.steps.iter().enumerate() {
        if step.wait_secs > 3600 {
            return Err(format!("位置{}等待时间不能超过 3600 秒。", idx + 1));
        }
        if step.clicks == 0 || step.clicks > 20 {
            return Err(format!("位置{}点击次数需要在 1 到 20 之间。", idx + 1));
        }
    }
    if config.offset < 0 || config.offset > 200 {
        return Err("随机偏移需要在 0 到 200 像素之间。".to_string());
    }
    if config.start_delay_secs > 60 {
        return Err("启动延迟不能超过 60 秒。".to_string());
    }
    Ok(())
}

fn rand_offset(max: i32) -> i32 {
    if max <= 0 {
        return 0;
    }
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos() as i32;
    let span = max * 2 + 1;
    (nanos % span) - max
}

fn sleep_abortable(
    stop: &Arc<AtomicBool>,
    total_secs: u64,
    app: &AppHandle,
    status_base: &YysClickerStatus,
    status_arc: &Arc<std::sync::Mutex<YysClickerStatus>>,
) -> bool {
    for left in (1..=total_secs).rev() {
        if stop.load(Ordering::SeqCst) {
            return true;
        }
        let mut s = status_base.clone();
        s.countdown = left;
        emit_and_store(app, status_arc, &s);
        thread::sleep(Duration::from_secs(1));
    }
    if stop.load(Ordering::SeqCst) {
        return true;
    }
    let mut s = status_base.clone();
    s.countdown = 0;
    emit_and_store(app, status_arc, &s);
    false
}

#[cfg(target_os = "macos")]
fn get_mouse_pos() -> Result<(i32, i32), String> {
    use core_graphics::event::CGEvent;
    use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState)
        .map_err(|_| "无法创建事件源".to_string())?;
    let event = CGEvent::new(source).map_err(|_| "无法读取鼠标位置".to_string())?;
    let p = event.location();
    Ok((p.x.round() as i32, p.y.round() as i32))
}

#[cfg(target_os = "macos")]
fn post_click(x: i32, y: i32) -> Result<(), String> {
    use core_graphics::display::CGDisplay;
    use core_graphics::event::{CGEvent, CGEventTapLocation, CGEventType, CGMouseButton};
    use core_graphics::event_source::{CGEventSource, CGEventSourceStateID};
    use core_graphics::geometry::CGPoint;

    let source = CGEventSource::new(CGEventSourceStateID::HIDSystemState)
        .map_err(|_| "无法创建事件源".to_string())?;
    let point = CGPoint::new(x as f64, y as f64);
    let _ = CGDisplay::warp_mouse_cursor_position(point);
    let _ = CGDisplay::associate_mouse_and_mouse_cursor_position(true);
    thread::sleep(Duration::from_millis(20));

    let move_event = CGEvent::new_mouse_event(
        source.clone(),
        CGEventType::MouseMoved,
        point,
        CGMouseButton::Left,
    )
    .map_err(|_| "无法创建移动事件".to_string())?;
    move_event.post(CGEventTapLocation::HID);
    thread::sleep(Duration::from_millis(20));

    let down = CGEvent::new_mouse_event(
        source.clone(),
        CGEventType::LeftMouseDown,
        point,
        CGMouseButton::Left,
    )
    .map_err(|_| "无法创建按下事件".to_string())?;
    down.post(CGEventTapLocation::HID);
    thread::sleep(Duration::from_millis(20));

    let up = CGEvent::new_mouse_event(source, CGEventType::LeftMouseUp, point, CGMouseButton::Left)
        .map_err(|_| "无法创建抬起事件".to_string())?;
    up.post(CGEventTapLocation::HID);
    Ok(())
}

#[cfg(target_os = "macos")]
fn restore_mouse_pos(pos: (i32, i32)) {
    use core_graphics::display::CGDisplay;
    use core_graphics::geometry::CGPoint;
    let point = CGPoint::new(pos.0 as f64, pos.1 as f64);
    let _ = CGDisplay::warp_mouse_cursor_position(point);
    let _ = CGDisplay::associate_mouse_and_mouse_cursor_position(true);
}

#[cfg(target_os = "windows")]
fn get_mouse_pos() -> Result<(i32, i32), String> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut p = POINT::default();
    unsafe { GetCursorPos(&mut p).map_err(|e| format!("无法读取鼠标位置：{e}"))?; }
    Ok((p.x, p.y))
}

#[cfg(target_os = "windows")]
fn restore_mouse_pos(pos: (i32, i32)) {
    use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;
    unsafe {
        let _ = SetCursorPos(pos.0, pos.1);
    }
}

#[cfg(target_os = "windows")]
fn post_click(x: i32, y: i32) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
        MOUSEINPUT,
    };
    use windows::Win32::UI::WindowsAndMessaging::SetCursorPos;

    unsafe { SetCursorPos(x, y).map_err(|e| format!("无法移动鼠标：{e}"))?; }
    thread::sleep(Duration::from_millis(20));

    let make = |flags: windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS| INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: 0,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [make(MOUSEEVENTF_LEFTDOWN), make(MOUSEEVENTF_LEFTUP)];
    let sent = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent != 2 {
        return Err("发送鼠标点击失败。".to_string());
    }
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn get_mouse_pos() -> Result<(i32, i32), String> {
    Err("这个工具目前只支持 macOS 和 Windows。".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn post_click(_x: i32, _y: i32) -> Result<(), String> {
    Err("这个工具目前只支持 macOS 和 Windows。".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn restore_mouse_pos(_pos: (i32, i32)) {}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn run_loop(
    app: AppHandle,
    config: YysClickerConfig,
    stop: Arc<AtomicBool>,
    status_arc: Arc<std::sync::Mutex<YysClickerStatus>>,
) {
    fn stop_requested(
        stop: &Arc<AtomicBool>,
        app: &AppHandle,
        status_arc: &Arc<std::sync::Mutex<YysClickerStatus>>,
        status: &mut YysClickerStatus,
    ) -> bool {
        if !stop.load(Ordering::SeqCst) {
            return false;
        }
        status.running = false;
        status.phase = "idle".to_string();
        status.countdown = 0;
        status.message = "已停止".to_string();
        emit_and_store(app, status_arc, status);
        true
    }
    let mut status = YysClickerStatus {
        running: true,
        current_loop: 0,
        total_loops: config.loops,
        phase: "starting".to_string(),
        countdown: config.start_delay_secs,
        message: format!("{} 秒后开始…", config.start_delay_secs),
        config: config.clone(),
    };
    emit_and_store(&app, &status_arc, &status);
    if config.start_delay_secs > 0 {
        if sleep_abortable(&stop, config.start_delay_secs, &app, &status, &status_arc) {
            stop_requested(&stop, &app, &status_arc, &mut status);
            return;
        }
    }

    for i in 1..=config.loops {
        if stop_requested(&stop, &app, &status_arc, &mut status) {
            return;
        }
        let step_count = config.steps.len();
        for (idx, step) in config.steps.iter().enumerate() {
            if stop_requested(&stop, &app, &status_arc, &mut status) {
                return;
            }
            let ox = rand_offset(config.offset);
            let oy = rand_offset(config.offset);
            let x = step.point[0] + ox;
            let y = step.point[1] + oy;

            status.current_loop = i;
            status.phase = format!("click{}", idx + 1);
            status.countdown = 0;
            status.message = format!(
                "第 {i}/{} 次：点击位置{} ({}, {}) x{}",
                config.loops,
                idx + 1,
                x,
                y,
                step.clicks
            );
            emit_and_store(&app, &status_arc, &status);

            let old = get_mouse_pos().ok();
            for click_idx in 0..step.clicks {
                if let Err(e) = post_click(x, y) {
                    status.phase = "error".to_string();
                    status.message = e;
                    emit_and_store(&app, &status_arc, &status);
                    return;
                }
                if click_idx + 1 < step.clicks {
                    thread::sleep(Duration::from_secs(1));
                }
            }
            if let Some(p) = old {
                restore_mouse_pos(p);
            }

            let is_last_step = idx + 1 == step_count;
            let is_last_loop = i == config.loops;
            if !(is_last_step && is_last_loop) && step.wait_secs > 0 {
                status.phase = format!("wait{}", idx + 1);
                status.message = format!(
                    "第 {i}/{} 次：位置{}后等待 {} 秒",
                    config.loops,
                    idx + 1,
                    step.wait_secs
                );
                emit_and_store(&app, &status_arc, &status);
                if sleep_abortable(&stop, step.wait_secs, &app, &status, &status_arc) {
                    stop_requested(&stop, &app, &status_arc, &mut status);
                    return;
                }
            }
        }
    }

    status.running = false;
    status.phase = "done".to_string();
    status.message = "任务完成".to_string();
    status.countdown = 0;
    emit_and_store(&app, &status_arc, &status);
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn run_loop(
    _app: AppHandle,
    _config: YysClickerConfig,
    _stop: Arc<AtomicBool>,
    _status_arc: Arc<std::sync::Mutex<YysClickerStatus>>,
) {
}

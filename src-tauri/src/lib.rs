mod autostart;
pub mod bt;
pub mod config;
mod manager;
mod volume;

use manager::{ConnectionManager, ConnState};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

/// Tray-click toggling vs. focus-loss auto-hide race: remember when the
/// popup hid itself so the same click does not immediately reopen it.
static LAST_POPUP_HIDE: Mutex<Option<Instant>> = Mutex::new(None);
/// Main tray panel auto-hide vs. tray left-click toggle race guard.
static LAST_MAIN_HIDE: Mutex<Option<Instant>> = Mutex::new(None);
/// Tracks whether the main window is anchored as the bottom-right tray panel.
static TRAY_PANEL_OPEN: AtomicBool = AtomicBool::new(false);
/// Active UI language flag for tray menu & tooltip localization.
static IS_ZH: AtomicBool = AtomicBool::new(false);

use bt::protocol::AncMode;

pub struct AppState {
    pub manager: ConnectionManager,
}

#[tauri::command]
fn scan_buds(state: State<AppState>) -> Result<Vec<manager::DiscoveredBuds>, String> {
    state.manager.scan()
}

#[tauri::command]
fn connect_buds(
    app: AppHandle,
    state: State<AppState>,
    address: u64,
    name: String,
) -> Result<(), String> {
    let event_app = app.clone();
    let name_for_save = name.clone();

    // Windows can take 3–5 s to activate A2DP/HFP after the RFCOMM link is up.
    // Kick the audio driver in parallel so the output becomes available at once.
    std::thread::spawn(move || {
        let _ = bt::discovery::reconnect_bluetooth_audio(address);
    });

    match state.manager.connect(address, &name, move |event| {
        // Remember the device once authentication succeeds (for auto-reconnect).
        if matches!(event, bt::session::SessionEvent::Authenticated) {
            config::save_last_device(&config::LastDevice {
                address,
                name: name_for_save.clone(),
            });
        }
        update_tray_battery(&event_app, &event);
        let _ = event_app.emit("buds-event", event);
    }) {
        Ok(true) => Ok(()),
        Ok(false) => {
            // Already connected to this device: re-emit the current state so
            // the UI settles back to the connected view.
            let s = state.manager.state();
            let _ = app.emit(
                "buds-event",
                bt::session::SessionEvent::StateUpdated { state: s.state },
            );
            Ok(())
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
async fn disconnect_buds(state: State<'_, AppState>) -> Result<(), String> {
    // Capture before disconnect() clears it: the radio-level IOCTL needs the address.
    let addr = state.manager.active_address();
    let res = state.manager.disconnect();
    if let Some(addr) = addr {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            // Let the RFCOMM StreamSocket close before dropping the ACL link.
            std::thread::sleep(std::time::Duration::from_millis(150));
            let _ = bt::discovery::disconnect_bluetooth_device(addr);
        })
        .await;
    }
    res
}

#[tauri::command]
fn set_anc(state: State<AppState>, mode: u8) -> Result<(), String> {
    let mode = AncMode::from_u8(mode).ok_or("invalid ANC mode")?;
    state.manager.set_anc(mode)
}

#[tauri::command]
fn set_eq_preset(state: State<AppState>, preset: u8) -> Result<(), String> {
    state.manager.set_eq_preset(preset)
}

#[tauri::command]
fn set_eq_curve(state: State<AppState>, bands: Vec<i8>) -> Result<(), String> {
    if bands.len() != 10 {
        return Err("expected 10 EQ bands".into());
    }
    let mut arr = [0i8; 10];
    arr.copy_from_slice(&bands);
    state.manager.set_eq_curve(arr)
}

#[tauri::command]
fn set_gesture(state: State<AppState>, interaction: u8, left: bool, value: u8) -> Result<(), String> {
    state.manager.set_gesture(interaction, left, value)
}

#[tauri::command]
fn set_bool_config(state: State<AppState>, config_id: u8, value: bool) -> Result<(), String> {
    state.manager.set_bool_config(config_id, value)
}

#[tauri::command]
fn set_strength(state: State<AppState>, target: u8, mode: u8) -> Result<(), String> {
    state.manager.set_strength(target, mode)
}

#[tauri::command]
fn connection_state(state: State<AppState>) -> ConnState {
    state.manager.state()
}

#[tauri::command]
fn get_autostart() -> bool {
    autostart::is_enabled()
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<(), String> {
    autostart::set_enabled(enabled)
}

#[tauri::command]
fn get_volume() -> Result<volume::VolumeState, String> {
    volume::get()
}

#[tauri::command]
fn set_volume(level: f32) -> Result<(), String> {
    volume::set_level(level)
}

#[tauri::command]
fn set_muted(muted: bool) -> Result<(), String> {
    volume::set_muted(muted)
}

#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

fn position_main_near_tray(window: &tauri::WebviewWindow) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let logical = LogicalSize::new(360.0, 720.0);
    let _ = window.set_size(logical);
    let size = window.outer_size().unwrap_or_else(|_| PhysicalSize::new(
        (360.0 * scale).round() as u32,
        (720.0 * scale).round() as u32,
    ));

    let monitor = window
        .cursor_position()
        .ok()
        .and_then(|pos| window.monitor_from_point(pos.x as f64, pos.y as f64).ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());

    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        let left = area.position.x;
        let top = area.position.y;
        let right = left + area.size.width as i32;
        let bottom = top + area.size.height as i32;
        let margin = (12.0 * scale).round() as i32;

        let mut x = right - size.width as i32 - margin;
        let mut y = bottom - size.height as i32 - margin;
        if y < top {
            y = top + margin;
        }
        x = x.max(left + margin);
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

fn show_main_window_inner(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        position_main_near_tray(&window);
        TRAY_PANEL_OPEN.store(true, Ordering::Relaxed);
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.hide();
    }
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    show_main_window_inner(&app);
}

#[tauri::command]
fn hide_popup(app: AppHandle) {
    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.hide();
    }
}

fn toggle_main_panel(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    let recently_hidden = LAST_MAIN_HIDE
        .lock()
        .ok()
        .and_then(|value| *value)
        .is_some_and(|at| at.elapsed() < Duration::from_millis(300));

    if (window.is_visible().unwrap_or(false) && TRAY_PANEL_OPEN.load(Ordering::Relaxed)) || recently_hidden {
        let _ = window.hide();
        TRAY_PANEL_OPEN.store(false, Ordering::Relaxed);
        return;
    }

    show_main_window_inner(app);
}

fn build_tray_menu(app: &AppHandle, is_zh: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let show_label = if is_zh {
        "显示 Xiaomi Earbuds"
    } else {
        "Show Xiaomi Earbuds"
    };
    let quit_label = if is_zh { "退出" } else { "Quit" };
    let show = MenuItem::with_id(app, "show", show_label, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;
    Menu::with_items(app, &[&show, &quit])
}

fn format_tray_tooltip(state: &ConnState, is_zh: bool) -> String {
    if !state.connected && !state.authenticated {
        return if is_zh {
            "Xiaomi Earbuds\n未连接".to_string()
        } else {
            "Xiaomi Earbuds\nNot connected".to_string()
        };
    }
    let fmt = |v: Option<u8>, ch: bool| -> String {
        match v {
            Some(p) => {
                if ch {
                    if is_zh {
                        format!("{p}% (充电中)")
                    } else {
                        format!("{p}% (charging)")
                    }
                } else {
                    format!("{p}%")
                }
            }
            None => "-".to_string(),
        }
    };
    let b = &state.state.battery;
    if is_zh {
        format!(
            "Xiaomi Earbuds\n左 {} | 右 {} | 充电盒 {}",
            fmt(b.left, b.left_charging),
            fmt(b.right, b.right_charging),
            fmt(b.case, b.case_charging)
        )
    } else {
        format!(
            "Xiaomi Earbuds\nL {} | R {} | Case {}",
            fmt(b.left, b.left_charging),
            fmt(b.right, b.right_charging),
            fmt(b.case, b.case_charging)
        )
    }
}

#[tauri::command]
fn set_language(app: AppHandle, state: State<AppState>, lang: String) -> Result<(), String> {
    let is_zh = lang.to_lowercase().starts_with("zh");
    IS_ZH.store(is_zh, Ordering::Relaxed);

    if let Some(tray) = app.tray_by_id("main-tray") {
        let menu = build_tray_menu(&app, is_zh).map_err(|e| e.to_string())?;
        let _ = tray.set_menu(Some(menu));
        let tooltip = format_tray_tooltip(&state.manager.state(), is_zh);
        let _ = tray.set_tooltip(Some(tooltip.as_str()));
    }
    if let Some(popup) = app.get_webview_window("popup") {
        let title = if is_zh {
            "Xiaomi Earbuds 快捷控制"
        } else {
            "Xiaomi Earbuds Quick Controls"
        };
        let _ = popup.set_title(title);
    }
    Ok(())
}

/// Keep the tray tooltip showing live battery.
fn update_tray_battery(app: &AppHandle, event: &bt::session::SessionEvent) {
    use bt::session::SessionEvent;

    let is_zh = IS_ZH.load(Ordering::Relaxed);
    let tooltip = match event {
        SessionEvent::StateUpdated { state } => {
            let fmt = |v: Option<u8>, ch: bool| -> String {
                match v {
                    Some(p) => {
                        if ch {
                            if is_zh {
                                format!("{p}% (充电中)")
                            } else {
                                format!("{p}% (charging)")
                            }
                        } else {
                            format!("{p}%")
                        }
                    }
                    None => "-".to_string(),
                }
            };
            let b = &state.battery;
            if is_zh {
                format!(
                    "Xiaomi Earbuds\n左 {} | 右 {} | 充电盒 {}",
                    fmt(b.left, b.left_charging),
                    fmt(b.right, b.right_charging),
                    fmt(b.case, b.case_charging)
                )
            } else {
                format!(
                    "Xiaomi Earbuds\nL {} | R {} | Case {}",
                    fmt(b.left, b.left_charging),
                    fmt(b.right, b.right_charging),
                    fmt(b.case, b.case_charging)
                )
            }
        }
        SessionEvent::Disconnected { .. } => {
            if is_zh {
                "Xiaomi Earbuds\n未连接".to_string()
            } else {
                "Xiaomi Earbuds\nNot connected".to_string()
            }
        }
        _ => return,
    };
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(tooltip.as_str()));
    }
}

/// Try to reconnect to the last device in the background; emits normal
/// buds-events so the UI reflects progress.
fn auto_reconnect(app: AppHandle) {
    if let Some(dev) = config::load_last_device() {
        let event_app = app.clone();
        let _ = app
            .state::<AppState>()
            .manager
            .connect(dev.address, &dev.name, move |event| {
                update_tray_battery(&event_app, &event);
                let _ = event_app.emit("buds-event", event);
            });
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let is_zh = IS_ZH.load(Ordering::Relaxed);
    let menu = build_tray_menu(app, is_zh)?;

    TrayIconBuilder::with_id("main-tray")
        .icon(app.default_window_icon().unwrap().clone())
        .tooltip("Xiaomi Earbuds Desktop")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window_inner(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                position,
                ..
            } = event
            {
                let _ = position;
                toggle_main_panel(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

/// Log panics to a file: release builds use `panic = "abort"`, so without
/// this a crash leaves no trace at all.
fn install_panic_logger() {
    std::panic::set_hook(Box::new(|info| {
        use std::io::Write;

        let location = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_else(|| "unknown location".to_string());
        let message = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| (*s).to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "unknown panic".to_string());
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let backtrace = format!("{:?}", std::backtrace::Backtrace::force_capture());
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(config::crash_log_path())
        {
            let _ = writeln!(file, "[{stamp}] panic at {location}: {message}\n{backtrace}");
        }
        eprintln!("panic at {location}: {message}");
    }));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    install_panic_logger();
    tauri::Builder::default()
        // Must be registered first: a second launch must not open a second
        // tray icon and RFCOMM session; it focuses the running window instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window_inner(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState {
            manager: ConnectionManager::new(),
        })
        .setup(|app| {
            setup_tray(app.handle())?;

            // The window starts hidden so an autostart launch can go straight
            // to the tray without flashing the main window.
            if !std::env::args().any(|arg| arg == "--minimized") {
                if let Some(main) = app.get_webview_window("main") {
                    position_main_near_tray(&main);
                    TRAY_PANEL_OPEN.store(true, Ordering::Relaxed);
                    main.show()?;
                }
            }

            // Auto-reconnect to the last buds, in the background.
            let handle = app.handle().clone();
            std::thread::spawn(move || auto_reconnect(handle));
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // Close-to-tray: closing a window keeps the app running.
            tauri::WindowEvent::CloseRequested { api, .. } => {
                let _ = window.hide();
                if window.label() == "main" {
                    TRAY_PANEL_OPEN.store(false, Ordering::Relaxed);
                }
                api.prevent_close();
            }
            // Keep the tray panel docked to the bottom-right corner unless the user moves it away.
            tauri::WindowEvent::Moved(_) => {
                if window.label() == "main" {
                    TRAY_PANEL_OPEN.store(false, Ordering::Relaxed);
                }
            }
            // The quick-controls flyout closes when it loses focus.
            tauri::WindowEvent::Focused(false) if window.label() == "popup" => {
                let _ = window.hide();
                if let Ok(mut last) = LAST_POPUP_HIDE.lock() {
                    *last = Some(Instant::now());
                }
            }
            // Main tray panel also hides on focus loss, like a flyout.
            tauri::WindowEvent::Focused(false) if window.label() == "main" => {
                if TRAY_PANEL_OPEN.load(Ordering::Relaxed) {
                    let _ = window.hide();
                    TRAY_PANEL_OPEN.store(false, Ordering::Relaxed);
                    if let Ok(mut last) = LAST_MAIN_HIDE.lock() {
                        *last = Some(Instant::now());
                    }
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            scan_buds,
            connect_buds,
            disconnect_buds,
            set_anc,
            set_eq_preset,
            set_eq_curve,
            set_gesture,
            set_bool_config,
            set_strength,
            connection_state,
            get_autostart,
            set_autostart,
            get_volume,
            set_volume,
            set_muted,
            app_version,
            show_main_window,
            hide_popup,
            set_language
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

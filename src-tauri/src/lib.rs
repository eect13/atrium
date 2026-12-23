#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;

pub mod backup;
pub mod gcal;
pub mod net;
pub mod snap;
pub mod startup;
pub mod state_file;
pub mod sysmon;
#[cfg(desktop)]
mod desk;

#[cfg(desktop)]
fn is_float_label(label: &str) -> bool {
    label.starts_with("note-") || label.starts_with("widget-")
}

#[cfg(desktop)]
fn raise_floats(app: &tauri::AppHandle) {
    for (label, win) in app.webview_windows() {
        if !is_float_label(&label) {
            continue;
        }
        let _ = win.unminimize();
        let _ = win.show();
    }
}

/// Did Ctrl+Shift+F12 register? (false on mobile, or when another app owns it)
#[tauri::command]
fn desk_shortcut_ok() -> bool {
    #[cfg(desktop)]
    return desk::shortcut_ok();
    #[cfg(not(desktop))]
    false
}

/// Main has captured + saved after tray Quit; finish the exit.
#[tauri::command]
fn desk_quit(app: tauri::AppHandle) {
    #[cfg(desktop)]
    desk::quit_now(&app);
    let _ = app;
}

/// Open in Atrium raises main through desk::focus_main (foreground-lock safe).
#[tauri::command]
fn desk_focus_main(app: tauri::AppHandle) {
    #[cfg(desktop)]
    desk::focus_main(&app);
    let _ = app;
}

/// Options › Unlock all, same path as the tray and the shortcut.
#[tauri::command]
fn desk_unlock_all(app: tauri::AppHandle) {
    #[cfg(desktop)]
    desk::unlock_all(&app);
    let _ = app;
}

fn state_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_local_data_dir().map_err(|e| e.to_string())
}

async fn off_worker<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

/// Main's atrium.v1 save, mirrored to an app-data file (atomic). Main is the only caller.
#[tauri::command]
async fn state_save(app: tauri::AppHandle, text: String) -> Result<(), String> {
    state_file::stash(&state_dir(&app)?, text);
    off_worker(state_file::write_pending).await?
}

#[tauri::command]
async fn state_load(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let dir = state_dir(&app)?;
    off_worker(move || state_file::read(&dir)).await
}

/// Windows logoff/shutdown hook: flush pending state synchronously on WM_QUERYENDSESSION / WM_ENDSESSION.
#[cfg(windows)]
mod endsession {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{WM_ENDSESSION, WM_NCDESTROY, WM_QUERYENDSESSION};

    const SUBCLASS_ID: usize = 0x0A7_211;
    static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

    unsafe extern "system" fn proc(
        hwnd: HWND,
        msg: u32,
        wp: WPARAM,
        lp: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        if msg == WM_QUERYENDSESSION || (msg == WM_ENDSESSION && wp != 0) {
            if let Some(app) = APP.get() {
                use tauri::Emitter;
                let _ = app.emit_to("main", "atrium:flush", ());
            }
            let _ = super::state_file::write_pending();
        }
        if msg == WM_NCDESTROY {
            RemoveWindowSubclass(hwnd, Some(proc), SUBCLASS_ID);
        }
        DefSubclassProc(hwnd, msg, wp, lp)
    }

    pub fn install(app: &tauri::AppHandle, win: &tauri::WebviewWindow) {
        let _ = APP.set(app.clone());
        if let Ok(h) = win.hwnd() {
            unsafe {
                SetWindowSubclass(h.0 as HWND, Some(proc), SUBCLASS_ID, 0);
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            desk::focus_main(app);
            raise_floats(app);
        }));
        builder = builder.plugin(desk::plugin());
    }

    builder
        .invoke_handler(tauri::generate_handler![
            net::fetch_text,
            net::open_url,
            gcal::cal_oauth_start,
            gcal::cal_oauth_cancel,
            gcal::cal_oauth_autodetect,
            gcal::cal_gcal_status,
            gcal::cal_gcal_request,
            gcal::cal_gcal_disconnect,
            gcal::cal_session_clear,
            desk_shortcut_ok,
            desk_unlock_all,
            desk_quit,
            desk_focus_main,
            state_save,
            state_load,
            backup::state_info,
            backup::backup_pick_dir,
            backup::backup_save_dialog,
            backup::backup_write_file,
            backup::backup_open_folder,
            backup::backup_pick_open_file,
            snap::desk_set_snap_mode,
            snap::desk_attach_snap,
            startup::startup_get,
            startup::startup_set,
            sysmon::system_stats
        ])
        .setup(|app| {
            #[cfg(desktop)]
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_icon(tauri::include_image!("icons/icon.png"));
                #[cfg(windows)]
                endsession::install(app.handle(), &win);
                let args: Vec<String> = std::env::args().collect();
                if startup::launched_minimized_from_args(&args) {
                    let _ = win.hide();
                }
            }
            #[cfg(desktop)]
            {
                desk::register_shortcut(app.handle());
                let _ = desk::build_tray(app.handle());
                let _ = desk::create_menu_window(app.handle());
                if let Some(main) = app.get_webview_window("main") {
                    let h = app.handle().clone();
                    main.on_window_event(move |ev| {
                        if let tauri::WindowEvent::Destroyed = ev {
                            if let Some(m) = h.get_webview_window(desk::MENU_LABEL) {
                                let _ = m.destroy();
                            }
                        }
                    });
                }
            }
            let _ = app;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Atrium")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                use tauri::Emitter;
                let _ = app.emit_to("main", "atrium:flush", ());
            }
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = event {
                desk::unregister_shortcut(app);
            }
        });
}

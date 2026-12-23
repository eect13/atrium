//! Card 212 (Form Card 209): desktop-widget escape hatches that never need the widget itself,
//! so a locked (click-through) or behind-everything widget can always be unlocked:
//! - global shortcut Ctrl+Shift+F12 = Unlock all (fails gracefully if another app owns it);
//! - tray menu: Open Atrium · Show widgets · Hide widgets | Unlock all widgets · Bring widgets to front | Quit.
//! Unlock clears click-through from Rust directly (works even if a webview is busy), then tells
//! main, the only writer, to clear `locked` on every window so it persists.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Card 217 R-b: tray Quit asks main to capture + save first.
pub const QUIT_EVENT: &str = "atrium:quit";
pub const QUIT_GRACE: std::time::Duration = std::time::Duration::from_millis(1500);

/// Card 222 (Critic 221 #3): bring main to the front reliably. Windows' foreground lock can
/// refuse a plain set_focus, so allow any process to take foreground and briefly pin main on top.
pub fn focus_main(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    let _ = w.unminimize();
    let _ = w.show();
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};
        AllowSetForegroundWindow(ASFW_ANY);
    }
    let _ = w.set_always_on_top(true);
    let _ = w.set_focus();
    let _ = w.set_always_on_top(false);
}

/// Card 228 (Form 227 B4): the shared ⋯ popup for desktop floats, created hidden at startup so the
/// first open is instant. Frameless, see-through, no taskbar entry, on top; never click-through.
/// JS (`menu-window.tsx`) sizes, places, shows and hides it; it is never destroyed while main lives.
pub const MENU_LABEL: &str = "menu";
pub fn create_menu_window(app: &AppHandle) -> tauri::Result<()> {
    if app.get_webview_window(MENU_LABEL).is_some() {
        return Ok(());
    }
    let b = tauri::WebviewWindowBuilder::new(app, MENU_LABEL, tauri::WebviewUrl::App("index.html?float=menu".into()))
        .title("Atrium menu")
        .decorations(false)
        .shadow(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .resizable(false)
        .focused(false)
        .visible(false)
        .inner_size(256.0, 120.0);
    #[cfg(not(target_os = "macos"))]
    let b = b.transparent(true);
    let w = b.build()?;
    let _ = w.set_ignore_cursor_events(false);
    Ok(())
}

/// Write whatever state is pending, release the shortcut, exit.
pub fn quit_now(app: &AppHandle) {
    let _ = super::state_file::write_pending();
    unregister_shortcut(app);
    app.exit(0);
}

pub const UNLOCK_EVENT: &str = "atrium:unlock-all";
pub const SHORTCUT_LABEL: &str = "Ctrl+Shift+F12";
pub const SUMMON_SHORTCUT_LABEL: &str = "Ctrl+Shift+A";
static SHORTCUT_OK: AtomicBool = AtomicBool::new(false);
static HIDDEN_POS: Mutex<Option<HashMap<String, tauri::PhysicalPosition<i32>>>> = Mutex::new(None);

pub fn unlock_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::F12)
}

pub fn summon_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyA)
}

pub fn toggle_main(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    let visible = w.is_visible().unwrap_or(false);
    let focused = w.is_focused().unwrap_or(false);
    if visible && focused {
        let _ = w.hide();
    } else {
        focus_main(app);
    }
}

pub fn shortcut_ok() -> bool {
    SHORTCUT_OK.load(Ordering::Relaxed)
}

fn floats(app: &AppHandle) -> Vec<tauri::WebviewWindow> {
    app.webview_windows().into_iter().filter(|(l, _)| super::is_float_label(l)).map(|(_, w)| w).collect()
}

pub fn unlock_all(app: &AppHandle) {
    for w in floats(app) {
        let _ = w.set_ignore_cursor_events(false);
    }
    let _ = app.emit_to("main", UNLOCK_EVENT, ());
}

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, sc, ev| {
            if ev.state() == ShortcutState::Pressed && *sc == unlock_shortcut() {
                unlock_all(app);
            } else if ev.state() == ShortcutState::Pressed && *sc == summon_shortcut() {
                toggle_main(app);
            }
        })
        .build()
}

/// Register the shortcuts; on failure (another app owns it) remember that for unlock and carry on.
pub fn register_shortcut(app: &AppHandle) {
    let ok = app.global_shortcut().register(unlock_shortcut()).is_ok();
    SHORTCUT_OK.store(ok, Ordering::Relaxed);
    let _ = app.global_shortcut().register(summon_shortcut());
}

pub fn unregister_shortcut(app: &AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

pub fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", format!("Open Atrium\t{SUMMON_SHORTCUT_LABEL}"), true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Show widgets", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "Hide widgets", true, None::<&str>)?;
    let unlock = MenuItem::with_id(app, "unlock", format!("Unlock all widgets\t{SHORTCUT_LABEL}"), true, None::<&str>)?;
    let front = MenuItem::with_id(app, "front", "Bring widgets to front", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &show, &hide, &sep1, &unlock, &front, &sep2, &quit])?;
    let mut tray = TrayIconBuilder::with_id("atrium").tooltip("Atrium").menu(&menu).show_menu_on_left_click(true);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(|app, ev| match ev.id().as_ref() {
        "open" => focus_main(app),
        "show" => {
            let mut saved = HIDDEN_POS.lock().ok();
            floats(app).iter().for_each(|w| {
                let _ = w.unminimize();
                let _ = w.show();
                if let Some(pos) = saved.as_mut().and_then(|m| m.as_mut()).and_then(|m| m.remove(w.label())) {
                    let _ = w.set_position(pos);
                }
            });
        }
        "hide" => {
            let mut saved = HIDDEN_POS.lock().ok();
            let mut map = saved.as_mut().map(|opt| opt.get_or_insert_with(HashMap::new));
            floats(app).iter().for_each(|w| {
                if let (Some(m), Ok(pos)) = (map.as_deref_mut(), w.outer_position()) {
                    if pos.x > -10_000 && pos.y > -10_000 {
                        m.insert(w.label().to_string(), pos);
                    }
                }
                let _ = w.hide();
            });
        }
        "unlock" => unlock_all(app),
        "front" => floats(app).iter().for_each(|w| {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }),
        // Card 217 R-b: same path as the main close — main captures live float boxes and saves
        // through the state file, then calls `desk_quit`. Exit anyway if main never answers.
        "quit" => {
            if app.get_webview_window("main").is_some() && app.emit_to("main", QUIT_EVENT, ()).is_ok() {
                let h = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(QUIT_GRACE);
                    quit_now(&h);
                });
            } else {
                quit_now(app);
            }
        }
        _ => {}
    })
    .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unlock_shortcut_is_ctrl_shift_f12_and_starts_unregistered() {
        let sc = unlock_shortcut();
        assert!(sc.matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::F12));
        assert!(!sc.matches(Modifiers::CONTROL, Code::F12));
        assert!(!shortcut_ok(), "nothing claims success before register_shortcut ran");
    }

    #[test]
    fn summon_shortcut_is_ctrl_shift_a() {
        let sc = summon_shortcut();
        assert!(sc.matches(Modifiers::CONTROL | Modifiers::SHIFT, Code::KeyA));
        assert!(!sc.matches(Modifiers::CONTROL, Code::KeyA));
    }
}

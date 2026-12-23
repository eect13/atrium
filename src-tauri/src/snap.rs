//! Zero-latency native window snapping for detached desktop floats.
//! On Windows, subclasses each float HWND to snap inside `WM_MOVING` / `WM_SIZING`
//! during the OS modal drag/resize loop (holding Alt bypasses), and emits
//! `atrium:bounds-done` on `WM_EXITSIZEMOVE` so JS persists immediately on release.
use std::sync::atomic::{AtomicU8, Ordering};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SnapRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl SnapRect {
    pub fn width(&self) -> i32 {
        self.right - self.left
    }
    pub fn height(&self) -> i32 {
        self.bottom - self.top
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum SnapMode {
    Off = 0,
    Edges = 1,
    Grid = 2,
}

impl SnapMode {
    pub fn parse(s: &str) -> Self {
        match s {
            "edges" => Self::Edges,
            "grid" => Self::Grid,
            _ => Self::Off,
        }
    }

    pub fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Edges,
            2 => Self::Grid,
            _ => Self::Off,
        }
    }
}

// Each native float wraps its card in `p-2` (8 logical px) transparent shadow padding.
const SNAP_RANGE_LOGICAL: f64 = 12.0;
const OUTER_EDGE_MARGIN_LOGICAL: f64 = 4.0; // + 8px padding = 12px visible card margin
const OUTER_SIBLING_GAP_LOGICAL: f64 = 0.0; // 8px + 8px padding = 16px visible card gap
const SNAP_GRID_LOGICAL: f64 = 24.0;
const MIN_W_LOGICAL: f64 = 186.0;
const MIN_H_LOGICAL: f64 = 140.0;

static SNAP_MODE: AtomicU8 = AtomicU8::new(0);

pub fn set_mode(mode: &str) {
    SNAP_MODE.store(SnapMode::parse(mode) as u8, Ordering::Relaxed);
}

#[cfg(windows)]
fn current_mode() -> SnapMode {
    SnapMode::from_u8(SNAP_MODE.load(Ordering::Relaxed))
}

fn pick_closest(cur: i32, cands: &[i32], range: i32) -> i32 {
    let mut best = cur;
    let mut best_dist = range + 1;
    for &c in cands {
        let d = (cur - c).abs();
        if d < best_dist {
            best_dist = d;
            best = c;
        }
    }
    best
}

pub fn snap_move_rect(
    r: SnapRect,
    area: SnapRect,
    others: &[SnapRect],
    mode: SnapMode,
    scale: f64,
) -> SnapRect {
    let sc = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    let w = r.width();
    let h = r.height();
    match mode {
        SnapMode::Off => r,
        SnapMode::Grid => {
            let step = (SNAP_GRID_LOGICAL * sc).round().max(1.0) as i32;
            let dx = (((r.left - area.left) as f64 / step as f64).round() as i32) * step;
            let dy = (((r.top - area.top) as f64 / step as f64).round() as i32) * step;
            let left = area.left + dx;
            let top = area.top + dy;
            SnapRect { left, top, right: left + w, bottom: top + h }
        }
        SnapMode::Edges => {
            let range = (SNAP_RANGE_LOGICAL * sc).round().max(1.0) as i32;
            let margin = (OUTER_EDGE_MARGIN_LOGICAL * sc).round() as i32;
            let gap = (OUTER_SIBLING_GAP_LOGICAL * sc).round() as i32;

            let mut x_cands = Vec::with_capacity(3 + others.len() * 5);
            x_cands.push(area.left + margin);
            x_cands.push(area.right - margin - w);
            x_cands.push(area.left + (area.width() - w) / 2);

            let mut y_cands = Vec::with_capacity(3 + others.len() * 5);
            y_cands.push(area.top + margin);
            y_cands.push(area.bottom - margin - h);
            y_cands.push(area.top + (area.height() - h) / 2);

            for o in others {
                x_cands.push(o.left);
                x_cands.push(o.right - w);
                x_cands.push(o.right + gap);
                x_cands.push(o.left - gap - w);
                x_cands.push((o.left + o.right - w) / 2);

                y_cands.push(o.top);
                y_cands.push(o.bottom - h);
                y_cands.push(o.bottom + gap);
                y_cands.push(o.top - gap - h);
                y_cands.push((o.top + o.bottom - h) / 2);
            }

            let left = pick_closest(r.left, &x_cands, range);
            let top = pick_closest(r.top, &y_cands, range);
            SnapRect { left, top, right: left + w, bottom: top + h }
        }
    }
}

pub fn snap_resize_rect(
    r: SnapRect,
    edge: u32,
    area: SnapRect,
    others: &[SnapRect],
    mode: SnapMode,
    scale: f64,
) -> SnapRect {
    if mode == SnapMode::Off {
        return r;
    }
    let sc = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    let min_w = (MIN_W_LOGICAL * sc).round().max(1.0) as i32;
    let min_h = (MIN_H_LOGICAL * sc).round().max(1.0) as i32;

    let drag_left = matches!(edge, 1 | 4 | 7);
    let drag_right = matches!(edge, 2 | 5 | 8);
    let drag_top = matches!(edge, 3 | 4 | 5);
    let drag_bottom = matches!(edge, 6 | 7 | 8);

    let mut next = r;
    match mode {
        SnapMode::Off => r,
        SnapMode::Grid => {
            let step = (SNAP_GRID_LOGICAL * sc).round().max(1.0) as i32;
            let snap_axis = |val: i32, origin: i32| {
                origin + (((val - origin) as f64 / step as f64).round() as i32) * step
            };
            if drag_left {
                let c = snap_axis(r.left, area.left);
                if r.right - c >= min_w {
                    next.left = c;
                }
            }
            if drag_right {
                let c = snap_axis(r.right, area.left);
                if c - next.left >= min_w {
                    next.right = c;
                }
            }
            if drag_top {
                let c = snap_axis(r.top, area.top);
                if r.bottom - c >= min_h {
                    next.top = c;
                }
            }
            if drag_bottom {
                let c = snap_axis(r.bottom, area.top);
                if c - next.top >= min_h {
                    next.bottom = c;
                }
            }
            next
        }
        SnapMode::Edges => {
            let range = (SNAP_RANGE_LOGICAL * sc).round().max(1.0) as i32;
            let margin = (OUTER_EDGE_MARGIN_LOGICAL * sc).round() as i32;
            let gap = (OUTER_SIBLING_GAP_LOGICAL * sc).round() as i32;

            let mut x_cands = Vec::with_capacity(2 + others.len() * 4);
            x_cands.push(area.left + margin);
            x_cands.push(area.right - margin);

            let mut y_cands = Vec::with_capacity(2 + others.len() * 4);
            y_cands.push(area.top + margin);
            y_cands.push(area.bottom - margin);

            for o in others {
                x_cands.push(o.left);
                x_cands.push(o.right);
                x_cands.push(o.left - gap);
                x_cands.push(o.right + gap);

                y_cands.push(o.top);
                y_cands.push(o.bottom);
                y_cands.push(o.top - gap);
                y_cands.push(o.bottom + gap);
            }

            if drag_left {
                let c = pick_closest(r.left, &x_cands, range);
                if r.right - c >= min_w {
                    next.left = c;
                }
            }
            if drag_right {
                let c = pick_closest(r.right, &x_cands, range);
                if c - next.left >= min_w {
                    next.right = c;
                }
            }
            if drag_top {
                let c = pick_closest(r.top, &y_cands, range);
                if r.bottom - c >= min_h {
                    next.top = c;
                }
            }
            if drag_bottom {
                let c = pick_closest(r.bottom, &y_cands, range);
                if c - next.top >= min_h {
                    next.bottom = c;
                }
            }
            next
        }
    }
}

#[cfg(windows)]
mod win_snap {
    use super::*;
    use std::sync::OnceLock;
    use tauri::{Emitter, Manager};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowRect, IsWindowVisible, WM_EXITSIZEMOVE, WM_MOVING, WM_NCDESTROY, WM_SIZING,
    };

    const SNAP_SUBCLASS_ID: usize = 0x0A7_5A9;
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

    fn to_snap_rect(r: RECT) -> SnapRect {
        SnapRect { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    }

    fn write_rect(out: *mut RECT, r: SnapRect) {
        unsafe {
            (*out).left = r.left;
            (*out).top = r.top;
            (*out).right = r.right;
            (*out).bottom = r.bottom;
        }
    }

    fn work_area_for(r: &RECT) -> Option<SnapRect> {
        unsafe {
            let hmon = MonitorFromRect(r, MONITOR_DEFAULTTONEAREST);
            if hmon.is_null() {
                return None;
            }
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            if GetMonitorInfoW(hmon, &mut mi) == 0 {
                return None;
            }
            Some(to_snap_rect(mi.rcWork))
        }
    }

    fn sibling_rects(self_hwnd: HWND) -> Vec<SnapRect> {
        let Some(app) = APP.get() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for (label, win) in app.webview_windows() {
            if !crate::is_float_label(&label) {
                continue;
            }
            let Ok(h) = win.hwnd() else { continue };
            let sib = h.0 as HWND;
            if sib == self_hwnd {
                continue;
            }
            unsafe {
                if IsWindowVisible(sib) == 0 {
                    continue;
                }
                let mut rc = std::mem::zeroed::<RECT>();
                if GetWindowRect(sib, &mut rc) != 0 {
                    out.push(to_snap_rect(rc));
                }
            }
        }
        out
    }

    fn window_label(self_hwnd: HWND) -> Option<String> {
        let app = APP.get()?;
        for (label, win) in app.webview_windows() {
            if let Ok(h) = win.hwnd() {
                if h.0 as HWND == self_hwnd {
                    return Some(label);
                }
            }
        }
        None
    }

    unsafe extern "system" fn snap_proc(
        hwnd: HWND,
        msg: u32,
        wp: WPARAM,
        lp: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        match msg {
            WM_MOVING | WM_SIZING => {
                let mode = current_mode();
                let alt_down = GetAsyncKeyState(VK_MENU as i32) < 0;
                if mode != SnapMode::Off && !alt_down && lp != 0 {
                    let rc_ptr = lp as *mut RECT;
                    let cur = *rc_ptr;
                    if let Some(area) = work_area_for(&cur) {
                        let dpi = GetDpiForWindow(hwnd);
                        let scale = if dpi > 0 { dpi as f64 / 96.0 } else { 1.0 };
                        let others = sibling_rects(hwnd);
                        let snapped = if msg == WM_MOVING {
                            snap_move_rect(to_snap_rect(cur), area, &others, mode, scale)
                        } else {
                            snap_resize_rect(to_snap_rect(cur), wp as u32, area, &others, mode, scale)
                        };
                        write_rect(rc_ptr, snapped);
                    }
                }
            }
            WM_EXITSIZEMOVE => {
                if let (Some(app), Some(label)) = (APP.get(), window_label(hwnd)) {
                    let _ = app.emit_to(&label, "atrium:bounds-done", ());
                }
            }
            WM_NCDESTROY => {
                RemoveWindowSubclass(hwnd, Some(snap_proc), SNAP_SUBCLASS_ID);
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wp, lp)
    }

    pub fn install(app: &tauri::AppHandle, win: &tauri::WebviewWindow) -> bool {
        let _ = APP.set(app.clone());
        let Ok(h) = win.hwnd() else {
            return false;
        };
        unsafe { SetWindowSubclass(h.0 as HWND, Some(snap_proc), SNAP_SUBCLASS_ID, 0) != 0 }
    }
}

#[tauri::command]
pub fn desk_set_snap_mode(mode: String) {
    set_mode(&mode);
}

#[tauri::command]
pub fn desk_attach_snap(app: tauri::AppHandle, window: tauri::WebviewWindow, mode: String) -> bool {
    set_mode(&mode);
    #[cfg(windows)]
    {
        return win_snap::install(&app, &window);
    }
    #[cfg(not(windows))]
    {
        let _ = (app, window);
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, w: i32, h: i32) -> SnapRect {
        SnapRect { left: x, top: y, right: x + w, bottom: y + h }
    }

    #[test]
    fn move_off_grid_and_edges() {
        let area = rect(0, 0, 1920, 1040);
        let r = rect(11, 200, 300, 200);
        assert_eq!(snap_move_rect(r, area, &[], SnapMode::Off, 1.0), r);

        // Grid rounds relative to area origin to 24px
        let g = snap_move_rect(rect(37, 11, 300, 200), area, &[], SnapMode::Grid, 1.0);
        assert_eq!((g.left, g.top, g.width(), g.height()), (48, 0, 300, 200));

        // Work-area left margin (4px outer + 8px padding = 12px visible)
        let e = snap_move_rect(rect(10, 200, 300, 200), area, &[], SnapMode::Edges, 1.0);
        assert_eq!((e.left, e.top, e.width(), e.height()), (4, 200, 300, 200));

        // Work-area horizontal center
        let c = snap_move_rect(rect(816, 200, 300, 200), area, &[], SnapMode::Edges, 1.0);
        assert_eq!(c.left, (1920 - 300) / 2);

        // Sibling edge align + horizontal dock
        let sib = rect(400, 100, 300, 250);
        let near = snap_move_rect(rect(708, 106, 220, 180), area, &[sib], SnapMode::Edges, 1.0);
        assert_eq!((near.left, near.top), (700, 100));
    }

    #[test]
    fn resize_edges_grid_and_min_size() {
        let area = rect(0, 0, 1920, 1040);
        let sib = rect(600, 100, 300, 250);

        // Right edge (WMSZ_RIGHT = 2) snaps to sibling left edge
        let r = snap_resize_rect(rect(200, 100, 394, 250), 2, area, &[sib], SnapMode::Edges, 1.0);
        assert_eq!(r.right, 600);

        // Grid right edge + bottom edge (WMSZ_BOTTOMRIGHT = 8)
        let g = snap_resize_rect(rect(200, 100, 309, 205), 8, area, &[], SnapMode::Grid, 1.0);
        assert_eq!((g.right, g.bottom), (504, 312));

        // Enforces min width
        let m = snap_resize_rect(rect(500, 100, 200, 200), 2, area, &[rect(600, 100, 100, 100)], SnapMode::Edges, 1.0);
        assert_eq!(m.right, 700, "ignores snap target that would shrink below min width");
    }
}

//! Windows login auto-start (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`).
//! Zero admin privileges required, per-user only, supports starting minimized to tray.
use serde::Serialize;

pub const RUN_VALUE_NAME: &str = "Atrium";
pub const STARTUP_ARG: &str = "--startup";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StartupState {
    pub supported: bool,
    pub enabled: bool,
    pub minimized: bool,
}

pub fn format_run_command(exe_path: &str, minimized: bool) -> String {
    let clean = exe_path.trim().trim_matches('"');
    if minimized {
        format!("\"{clean}\" {STARTUP_ARG}")
    } else {
        format!("\"{clean}\"")
    }
}

pub fn parse_run_command(raw: &str) -> (bool, bool) {
    let t = raw.trim();
    if t.is_empty() {
        return (false, false);
    }
    let minimized = t
        .split_whitespace()
        .any(|tok| tok == STARTUP_ARG || tok == "--minimized");
    (true, minimized)
}

pub fn launched_minimized_from_args(args: &[String]) -> bool {
    args.iter()
        .skip(1)
        .any(|a| a == STARTUP_ARG || a == "--minimized")
}

#[cfg(windows)]
mod win_reg {
    use super::*;
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_SZ,
    };

    const RUN_SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";

    fn wide_z(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn get_state() -> StartupState {
        let subkey = wide_z(RUN_SUBKEY);
        let name = wide_z(RUN_VALUE_NAME);
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                KEY_QUERY_VALUE,
                &mut hkey,
            )
        };
        if rc != ERROR_SUCCESS {
            return StartupState { supported: true, enabled: false, minimized: false };
        }
        let mut val_type = 0u32;
        let mut byte_len = 0u32;
        let q1 = unsafe {
            RegQueryValueExW(
                hkey,
                name.as_ptr(),
                std::ptr::null(),
                &mut val_type,
                std::ptr::null_mut(),
                &mut byte_len,
            )
        };
        let state = if q1 == ERROR_SUCCESS && val_type == REG_SZ && byte_len >= 2 {
            let mut buf = vec![0u16; (byte_len as usize).div_ceil(2)];
            let mut read_len = byte_len;
            let q2 = unsafe {
                RegQueryValueExW(
                    hkey,
                    name.as_ptr(),
                    std::ptr::null(),
                    &mut val_type,
                    buf.as_mut_ptr() as *mut u8,
                    &mut read_len,
                )
            };
            if q2 == ERROR_SUCCESS {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                let raw = String::from_utf16_lossy(&buf[..end]);
                let (enabled, minimized) = parse_run_command(&raw);
                StartupState { supported: true, enabled, minimized }
            } else {
                StartupState { supported: true, enabled: false, minimized: false }
            }
        } else {
            StartupState { supported: true, enabled: false, minimized: false }
        };
        unsafe { RegCloseKey(hkey) };
        state
    }

    pub fn set_state(enabled: bool, minimized: bool) -> Result<StartupState, String> {
        let subkey = wide_z(RUN_SUBKEY);
        let name = wide_z(RUN_VALUE_NAME);
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                KEY_SET_VALUE,
                &mut hkey,
            )
        };
        if rc != ERROR_SUCCESS {
            return Err(format!("Could not open Windows startup registry key (error {rc})"));
        }
        let res = if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let cmd = format_run_command(&exe.to_string_lossy(), minimized);
            let data = wide_z(&cmd);
            let byte_len = (data.len() * std::mem::size_of::<u16>()) as u32;
            let wrc = unsafe {
                RegSetValueExW(
                    hkey,
                    name.as_ptr(),
                    0,
                    REG_SZ,
                    data.as_ptr() as *const u8,
                    byte_len,
                )
            };
            if wrc == ERROR_SUCCESS {
                Ok(StartupState { supported: true, enabled: true, minimized })
            } else {
                Err(format!("Could not save Windows startup setting (error {wrc})"))
            }
        } else {
            let drc = unsafe { RegDeleteValueW(hkey, name.as_ptr()) };
            if drc == ERROR_SUCCESS || drc == ERROR_FILE_NOT_FOUND {
                Ok(StartupState { supported: true, enabled: false, minimized: false })
            } else {
                Err(format!("Could not remove Windows startup setting (error {drc})"))
            }
        };
        unsafe { RegCloseKey(hkey) };
        res
    }
}

#[tauri::command]
pub fn startup_get() -> StartupState {
    #[cfg(windows)]
    {
        return win_reg::get_state();
    }
    #[cfg(not(windows))]
    {
        StartupState { supported: false, enabled: false, minimized: false }
    }
}

#[tauri::command]
pub fn startup_set(enabled: bool, minimized: bool) -> Result<StartupState, String> {
    #[cfg(windows)]
    {
        return win_reg::set_state(enabled, minimized);
    }
    #[cfg(not(windows))]
    {
        let _ = (enabled, minimized);
        Err("Windows startup is only supported on Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_and_parse_run_command() {
        let plain = format_run_command("C:\\Users\\Me\\Atrium.exe", false);
        assert_eq!(plain, "\"C:\\Users\\Me\\Atrium.exe\"");
        assert_eq!(parse_run_command(&plain), (true, false));

        let min = format_run_command("C:\\Users\\Me\\Atrium.exe", true);
        assert_eq!(min, "\"C:\\Users\\Me\\Atrium.exe\" --startup");
        assert_eq!(parse_run_command(&min), (true, true));

        assert_eq!(parse_run_command(""), (false, false));
        assert_eq!(parse_run_command("   "), (false, false));
    }

    #[test]
    fn launched_minimized_checks_args_after_exe() {
        assert!(!launched_minimized_from_args(&["atrium.exe".into()]));
        assert!(!launched_minimized_from_args(&["--startup".into()]));
        assert!(launched_minimized_from_args(&["atrium.exe".into(), "--startup".into()]));
        assert!(launched_minimized_from_args(&["atrium.exe".into(), "--minimized".into()]));
    }
}

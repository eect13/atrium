//! Native profile backup destination helpers: state info, folder picker, Save As / Open dialogs,
//! atomic backup file writes, and safe folder opening.
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::Manager;

use crate::state_file;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StateInfo {
    pub data_dir: String,
    pub state_bytes: u64,
    pub default_backup_dir: String,
}

/// Rejects path traversal, separators, colons, NULs, empty names, or outer whitespace.
pub fn validate_filename(name: &str) -> Result<&str, String> {
    if name.is_empty() || name.trim() != name {
        return Err("Invalid backup filename".into());
    }
    if name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
        || name.contains('\0')
        || name == "."
    {
        return Err("Invalid backup filename".into());
    }
    Ok(name)
}

/// Atomically writes `text` to `path` via a temp sibling + `sync_all()` + retry-on-busy rename.
pub fn write_path_atomic(path: &Path, text: &str) -> Result<PathBuf, String> {
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| "Invalid backup destination path".to_string())?;
    let fname = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid backup filename".to_string())?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let tmp = parent.join(format!(".{fname}.tmp"));
    {
        let mut f = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        f.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    let res = state_file::retry_busy(
        || fs::rename(&tmp, path),
        |ms| std::thread::sleep(std::time::Duration::from_millis(ms)),
    );
    if let Err(err) = res {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }
    #[cfg(unix)]
    if let Ok(d) = fs::File::open(parent) {
        let _ = d.sync_all();
    }
    Ok(path.to_path_buf())
}

pub fn write_file_atomic(dir: &Path, filename: &str, text: &str) -> Result<PathBuf, String> {
    let valid = validate_filename(filename)?;
    write_path_atomic(&dir.join(valid), text)
}

async fn off_worker<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn state_info(app: tauri::AppHandle) -> Result<StateInfo, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let default_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .unwrap_or_else(|_| dir.clone());
    off_worker(move || {
        let state_bytes = fs::metadata(state_file::path_in(&dir))
            .map(|m| m.len())
            .unwrap_or(0);
        StateInfo {
            data_dir: dir.to_string_lossy().into_owned(),
            state_bytes,
            default_backup_dir: default_dir.to_string_lossy().into_owned(),
        }
    })
    .await
}

#[tauri::command]
pub async fn backup_write_file(dir: String, filename: String, text: String) -> Result<String, String> {
    let trimmed = dir.trim().to_string();
    if trimmed.is_empty() {
        return Err("Backup folder is empty".into());
    }
    off_worker(move || {
        let written = write_file_atomic(Path::new(&trimmed), &filename, &text)?;
        Ok::<String, String>(written.to_string_lossy().into_owned())
    })
    .await?
}

#[tauri::command]
pub async fn backup_open_folder(dir: String) -> Result<(), String> {
    let trimmed = dir.trim().to_string();
    if trimmed.is_empty() {
        return Err("Folder path is empty".into());
    }
    off_worker(move || {
        let p = Path::new(&trimmed);
        if !p.is_dir() {
            return Err("That folder does not exist".into());
        }
        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::UI::Shell::ShellExecuteW;
            use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
            let op: Vec<u16> = "open\0".encode_utf16().collect();
            let target: Vec<u16> = trimmed.encode_utf16().chain(std::iter::once(0)).collect();
            let res = unsafe {
                ShellExecuteW(
                    std::ptr::null_mut(),
                    op.as_ptr(),
                    target.as_ptr(),
                    std::ptr::null(),
                    std::ptr::null(),
                    SW_SHOWNORMAL,
                )
            };
            if (res as isize) <= 32 {
                return Err("Could not open folder".into());
            }
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(p)
                .spawn()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
        #[cfg(all(unix, not(target_os = "macos"), not(target_os = "android")))]
        {
            std::process::Command::new("xdg-open")
                .arg(p)
                .spawn()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
        #[allow(unreachable_code)]
        Err("Opening folders is not supported on this platform".into())
    })
    .await?
}

#[cfg(target_os = "windows")]
fn wide_z(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(target_os = "windows")]
fn from_wide_z(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn browse_callback(
    hwnd: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    _lparam: windows_sys::Win32::Foundation::LPARAM,
    data: windows_sys::Win32::Foundation::LPARAM,
) -> i32 {
    use windows_sys::Win32::UI::Shell::{BFFM_INITIALIZED, BFFM_SETSELECTIONW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SendMessageW;
    if msg == BFFM_INITIALIZED && data != 0 {
        SendMessageW(hwnd, BFFM_SETSELECTIONW, 1, data);
    }
    0
}

#[tauri::command]
pub async fn backup_pick_dir(initial_dir: Option<String>) -> Result<Option<String>, String> {
    off_worker(move || {
        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::System::Com::{
                CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED,
            };
            use windows_sys::Win32::UI::Shell::{
                SHBrowseForFolderW, SHGetPathFromIDListW, BIF_EDITBOX, BIF_NEWDIALOGSTYLE,
                BIF_RETURNONLYFSDIRS, BROWSEINFOW,
            };
            let title = wide_z("Choose backup folder for Atrium");
            let mut display = [0u16; 260];
            let init_path = initial_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && Path::new(s).is_dir())
                .map(wide_z);
            let hr = unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32) };
            let mut bi: BROWSEINFOW = unsafe { std::mem::zeroed() };
            bi.pszDisplayName = display.as_mut_ptr();
            bi.lpszTitle = title.as_ptr();
            bi.ulFlags = BIF_NEWDIALOGSTYLE | BIF_RETURNONLYFSDIRS | BIF_EDITBOX;
            if let Some(ref init) = init_path {
                bi.lpfn = Some(browse_callback);
                bi.lParam = init.as_ptr() as isize;
            }
            let pidl = unsafe { SHBrowseForFolderW(&bi) };
            let mut result = None;
            if !pidl.is_null() {
                let mut path_buf = [0u16; 4096];
                let ok = unsafe { SHGetPathFromIDListW(pidl, path_buf.as_mut_ptr()) };
                if ok != 0 {
                    let s = from_wide_z(&path_buf);
                    if !s.is_empty() {
                        result = Some(s);
                    }
                }
                unsafe { CoTaskMemFree(pidl as *const core::ffi::c_void) };
            }
            if hr >= 0 {
                unsafe { CoUninitialize() };
            }
            return Ok(result);
        }
        #[cfg(target_os = "macos")]
        {
            let _ = initial_dir;
            let out = std::process::Command::new("osascript")
                .args(["-e", "POSIX path of (choose folder with prompt \"Choose backup folder for Atrium\")"])
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Ok(None);
            }
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            return Ok(if s.is_empty() { None } else { Some(s) });
        }
        #[cfg(all(unix, not(target_os = "macos"), not(target_os = "android")))]
        {
            let _ = initial_dir;
            let zen = std::process::Command::new("zenity")
                .args(["--file-selection", "--directory", "--title=Choose backup folder for Atrium"])
                .output();
            if let Ok(out) = zen {
                if !out.status.success() {
                    return Ok(None);
                }
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                return Ok(if s.is_empty() { None } else { Some(s) });
            }
            let kd = std::process::Command::new("kdialog")
                .args(["--getexistingdirectory", "."])
                .output()
                .map_err(|e| e.to_string())?;
            if !kd.status.success() {
                return Ok(None);
            }
            let s = String::from_utf8_lossy(&kd.stdout).trim().to_string();
            return Ok(if s.is_empty() { None } else { Some(s) });
        }
        #[allow(unreachable_code)]
        {
            let _ = initial_dir;
            Ok(None)
        }
    })
    .await?
}

#[tauri::command]
pub async fn backup_save_dialog(
    default_name: String,
    initial_dir: Option<String>,
    text: String,
) -> Result<Option<String>, String> {
    validate_filename(&default_name)?;
    off_worker(move || {
        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::UI::Controls::Dialogs::{
                GetSaveFileNameW, OFN_EXPLORER, OFN_NOCHANGEDIR, OFN_OVERWRITEPROMPT,
                OFN_PATHMUSTEXIST, OPENFILENAMEW,
            };
            let filter: Vec<u16> = "Atrium Profile Backup (*.json)\0*.json\0All Files (*.*)\0*.*\0\0"
                .encode_utf16()
                .collect();
            let def_ext = wide_z("json");
            let title = wide_z("Save Atrium profile backup");
            let init_dir_w = initial_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && Path::new(s).is_dir())
                .map(wide_z);
            let mut file_buf = vec![0u16; 4096];
            let name_w: Vec<u16> = default_name.encode_utf16().collect();
            let copy_len = name_w.len().min(file_buf.len() - 1);
            file_buf[..copy_len].copy_from_slice(&name_w[..copy_len]);

            let mut ofn: OPENFILENAMEW = unsafe { std::mem::zeroed() };
            ofn.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
            ofn.lpstrFilter = filter.as_ptr();
            ofn.lpstrFile = file_buf.as_mut_ptr();
            ofn.nMaxFile = file_buf.len() as u32;
            ofn.lpstrInitialDir = init_dir_w
                .as_ref()
                .map_or(std::ptr::null(), |v| v.as_ptr());
            ofn.lpstrTitle = title.as_ptr();
            ofn.lpstrDefExt = def_ext.as_ptr();
            ofn.Flags = OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER;

            let ok = unsafe { GetSaveFileNameW(&mut ofn) };
            if ok == 0 {
                return Ok(None);
            }
            let picked = from_wide_z(&file_buf);
            if picked.is_empty() {
                return Ok(None);
            }
            let written = write_path_atomic(Path::new(&picked), &text)?;
            return Ok(Some(written.to_string_lossy().into_owned()));
        }
        #[cfg(target_os = "macos")]
        {
            let _ = initial_dir;
            let script = format!(
                "POSIX path of (choose file name with prompt \"Save Atrium profile backup\" default name \"{}\")",
                default_name.replace('"', "")
            );
            let out = std::process::Command::new("osascript")
                .args(["-e", &script])
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Ok(None);
            }
            let picked = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if picked.is_empty() {
                return Ok(None);
            }
            let written = write_path_atomic(Path::new(&picked), &text)?;
            return Ok(Some(written.to_string_lossy().into_owned()));
        }
        #[cfg(all(unix, not(target_os = "macos"), not(target_os = "android")))]
        {
            let _ = initial_dir;
            let out = std::process::Command::new("zenity")
                .args([
                    "--file-selection",
                    "--save",
                    "--confirm-overwrite",
                    &format!("--filename={default_name}"),
                ])
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Ok(None);
            }
            let picked = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if picked.is_empty() {
                return Ok(None);
            }
            let written = write_path_atomic(Path::new(&picked), &text)?;
            return Ok(Some(written.to_string_lossy().into_owned()));
        }
        #[allow(unreachable_code)]
        {
            let _ = (default_name, initial_dir, text);
            Ok(None)
        }
    })
    .await?
}

#[tauri::command]
pub async fn backup_pick_open_file(initial_dir: Option<String>) -> Result<Option<String>, String> {
    off_worker(move || {
        #[cfg(target_os = "windows")]
        {
            use windows_sys::Win32::UI::Controls::Dialogs::{
                GetOpenFileNameW, OFN_EXPLORER, OFN_FILEMUSTEXIST, OFN_NOCHANGEDIR,
                OFN_PATHMUSTEXIST, OPENFILENAMEW,
            };
            let filter: Vec<u16> = "Atrium Profile Backup (*.json)\0*.json\0All Files (*.*)\0*.*\0\0"
                .encode_utf16()
                .collect();
            let title = wide_z("Open Atrium profile backup");
            let init_dir_w = initial_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && Path::new(s).is_dir())
                .map(wide_z);
            let mut file_buf = vec![0u16; 4096];

            let mut ofn: OPENFILENAMEW = unsafe { std::mem::zeroed() };
            ofn.lStructSize = std::mem::size_of::<OPENFILENAMEW>() as u32;
            ofn.lpstrFilter = filter.as_ptr();
            ofn.lpstrFile = file_buf.as_mut_ptr();
            ofn.nMaxFile = file_buf.len() as u32;
            ofn.lpstrInitialDir = init_dir_w
                .as_ref()
                .map_or(std::ptr::null(), |v| v.as_ptr());
            ofn.lpstrTitle = title.as_ptr();
            ofn.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER;

            let ok = unsafe { GetOpenFileNameW(&mut ofn) };
            if ok == 0 {
                return Ok(None);
            }
            let picked = from_wide_z(&file_buf);
            if picked.is_empty() {
                return Ok(None);
            }
            let contents = fs::read_to_string(&picked).map_err(|e| e.to_string())?;
            return Ok(Some(contents));
        }
        #[cfg(target_os = "macos")]
        {
            let _ = initial_dir;
            let out = std::process::Command::new("osascript")
                .args(["-e", "POSIX path of (choose file with prompt \"Open Atrium profile backup\" of type {\"json\"})"])
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Ok(None);
            }
            let picked = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if picked.is_empty() {
                return Ok(None);
            }
            let contents = fs::read_to_string(&picked).map_err(|e| e.to_string())?;
            return Ok(Some(contents));
        }
        #[cfg(all(unix, not(target_os = "macos"), not(target_os = "android")))]
        {
            let _ = initial_dir;
            let out = std::process::Command::new("zenity")
                .args(["--file-selection", "--file-filter=*.json"])
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Ok(None);
            }
            let picked = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if picked.is_empty() {
                return Ok(None);
            }
            let contents = fs::read_to_string(&picked).map_err(|e| e.to_string())?;
            return Ok(Some(contents));
        }
        #[allow(unreachable_code)]
        {
            let _ = initial_dir;
            Ok(None)
        }
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_filename_rejects_traversal_and_separators() {
        assert!(validate_filename("atrium-profile-2026-12-21.json").is_ok());
        for bad in [
            "",
            ".",
            "..",
            "../evil.json",
            "a/b.json",
            "a\\b.json",
            "C:evil.json",
            "lead.json ",
            " lead.json",
            "bad\0.json",
        ] {
            assert!(validate_filename(bad).is_err(), "expected error for {bad:?}");
        }
    }

    #[test]
    fn write_file_atomic_writes_and_cleans_tmp() {
        let d = std::env::temp_dir().join(format!("atrium-backup-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        let p = write_file_atomic(&d, "atrium-profile-test.json", "{\"ok\":true}").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "{\"ok\":true}");
        assert!(!d.join(".atrium-profile-test.json.tmp").exists());
        let p2 = write_file_atomic(&d, "atrium-profile-test.json", "{\"ok\":2}").unwrap();
        assert_eq!(fs::read_to_string(&p2).unwrap(), "{\"ok\":2}");
        assert!(!d.join(".atrium-profile-test.json.tmp").exists());
        let _ = fs::remove_dir_all(&d);
    }
}

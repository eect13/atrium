//! Lightweight native OS system resource telemetry (CPU, GPU, memory, disks, I/O, network, thermals, processes).
//! Uses zero extra crates on Windows (`windows-sys` already linked + optional runtime `nvml.dll`).
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskStat {
    pub label: String,
    pub used_bytes: u64,
    pub total_bytes: u64,
    pub pct: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuStat {
    pub name: String,
    pub util_pct: f64,
    pub vram_used_bytes: u64,
    pub vram_total_bytes: u64,
    pub vram_pct: f64,
    pub temp_c: Option<f64>,
    pub fan_pct: Option<u32>,
    pub power_watts: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessStat {
    pub name: String,
    pub count: u32,
    pub mem_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub native: bool,
    pub platform: String,
    pub cpu_available: bool,
    pub cpu_pct: f64,
    pub cpu_cores: u32,
    pub cpu_name: Option<String>,
    pub cpu_freq_mhz: Option<u32>,
    pub mem_used_bytes: u64,
    pub mem_total_bytes: u64,
    pub mem_pct: f64,
    pub commit_used_bytes: u64,
    pub commit_total_bytes: u64,
    pub disk_label: String,
    pub disk_used_bytes: u64,
    pub disk_total_bytes: u64,
    pub disk_pct: f64,
    pub disks: Vec<DiskStat>,
    pub disk_read_bps: Option<u64>,
    pub disk_write_bps: Option<u64>,
    pub gpu: Option<GpuStat>,
    pub uptime_secs: u64,
    pub battery_pct: Option<u8>,
    pub battery_charging: Option<bool>,
    pub battery_temp_c: Option<f64>,
    pub thermal_status: Option<String>,
    pub net_rx_bps: Option<u64>,
    pub net_tx_bps: Option<u64>,
    pub process_count: Option<u32>,
    pub thread_count: Option<u32>,
    pub handle_count: Option<u32>,
    pub top_processes: Vec<ProcessStat>,
}

pub fn calc_pct(used: u64, total: u64) -> f64 {
    if total == 0 {
        return 0.0;
    }
    let raw = (used as f64 / total as f64) * 100.0;
    (raw.clamp(0.0, 100.0) * 10.0).round() / 10.0
}

/// Win32 `GetSystemTimes`: `kernel` includes `idle`.
pub fn calc_cpu_pct(prev: (u64, u64, u64), curr: (u64, u64, u64)) -> f64 {
    let idle = curr.0.saturating_sub(prev.0);
    let kernel = curr.1.saturating_sub(prev.1);
    let user = curr.2.saturating_sub(prev.2);
    let total = kernel.saturating_add(user);
    if total == 0 {
        return 0.0;
    }
    let busy = total.saturating_sub(idle);
    calc_pct(busy, total)
}

pub fn calc_rate_bps(prev_bytes: u64, curr_bytes: u64, elapsed_ms: u64) -> u64 {
    if elapsed_ms == 0 {
        return 0;
    }
    let delta = curr_bytes.saturating_sub(prev_bytes);
    ((delta as u128).saturating_mul(1000) / (elapsed_ms as u128)) as u64
}

/// Aggregates PDH `\GPU Engine(*)\Utilization Percentage` rows the same way
/// Windows Task Manager does: sum utilization per `engtype_*`, then take the max.
pub fn aggregate_gpu_engine_pct(samples: &[(&str, f64)]) -> f64 {
    let mut by_type: HashMap<String, f64> = HashMap::new();
    for (name, val) in samples {
        if !val.is_finite() || *val <= 0.0 {
            continue;
        }
        let lower = name.to_ascii_lowercase();
        let eng = lower
            .find("engtype_")
            .map(|i| {
                let rest = &lower[i + 8..];
                let end = rest.find(|c: char| !c.is_ascii_alphanumeric() && c != '_').unwrap_or(rest.len());
                &rest[..end]
            })
            .unwrap_or("default");
        *by_type.entry(eng.to_string()).or_insert(0.0) += *val;
    }
    let peak = by_type.values().copied().fold(0.0f64, f64::max);
    (peak.clamp(0.0, 100.0) * 10.0).round() / 10.0
}

/// Groups processes case-insensitively by executable name, sums working set memory,
/// sorts descending by memory, and keeps the top `limit`.
pub fn aggregate_top_processes(entries: Vec<(String, u64)>, limit: usize) -> Vec<ProcessStat> {
    if limit == 0 {
        return Vec::new();
    }
    let mut map: HashMap<String, ProcessStat> = HashMap::new();
    for (name, mem_bytes) in entries {
        let trimmed = name.trim();
        if trimmed.is_empty() || mem_bytes == 0 {
            continue;
        }
        let key = trimmed.to_ascii_lowercase();
        let slot = map.entry(key).or_insert_with(|| ProcessStat {
            name: trimmed.to_string(),
            count: 0,
            mem_bytes: 0,
        });
        slot.count = slot.count.saturating_add(1);
        slot.mem_bytes = slot.mem_bytes.saturating_add(mem_bytes);
    }
    let mut out: Vec<ProcessStat> = map.into_values().collect();
    out.sort_by(|a, b| b.mem_bytes.cmp(&a.mem_bytes).then_with(|| a.name.cmp(&b.name)));
    out.truncate(limit);
    out
}

#[allow(dead_code)]
pub fn thermal_status_label(code: i32) -> Option<String> {
    match code {
        0 => Some("Nominal".to_string()),
        1 => Some("Light".to_string()),
        2 => Some("Moderate".to_string()),
        3 => Some("Severe".to_string()),
        4 => Some("Critical".to_string()),
        5 => Some("Emergency".to_string()),
        6 => Some("Shutdown".to_string()),
        _ => None,
    }
}

#[cfg(windows)]
mod win_sysmon {
    use super::*;
    use std::ffi::{c_char, c_void};
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_SUCCESS, FILETIME, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        FreeMibTable, GetIfTable2, IF_TYPE_SOFTWARE_LOOPBACK, IF_TYPE_TUNNEL, MIB_IF_TABLE2,
    };
    use windows_sys::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    use windows_sys::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives,
    };
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    use windows_sys::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhGetFormattedCounterValue, PdhOpenQueryW, PDH_FMT_COUNTERVALUE,
        PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_MORE_DATA,
    };
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows_sys::Win32::System::ProcessStatus::{
        GetPerformanceInfo, K32GetProcessMemoryInfo, PERFORMANCE_INFORMATION,
        PROCESS_MEMORY_COUNTERS,
    };
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ,
        REG_BINARY, REG_DWORD, REG_QWORD, REG_SZ,
    };
    use windows_sys::Win32::System::SystemInformation::{
        GetSystemInfo, GetTickCount64, GlobalMemoryStatusEx, MEMORYSTATUSEX, SYSTEM_INFO,
    };
    use windows_sys::Win32::System::Threading::{
        GetSystemTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };

    const DRIVE_FIXED: u32 = 3;
    const TOP_PROCESS_LIMIT: usize = 6;
    static PREV_CPU: Mutex<Option<(u64, u64, u64)>> = Mutex::new(None);
    static PREV_NET: Mutex<Option<(Instant, u64, u64, u64, u64)>> = Mutex::new(None);
    static CPU_INFO: OnceLock<(Option<String>, Option<u32>)> = OnceLock::new();
    static GPU_REG_INFO: OnceLock<Option<(String, u64)>> = OnceLock::new();
    static NVML: OnceLock<Option<Nvml>> = OnceLock::new();
    static PDH: Mutex<Option<PdhQuery>> = Mutex::new(None);

    fn wide_z(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn utf16_z_to_string(buf: &[u16]) -> String {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len]).trim().to_string()
    }

    fn reg_query_string(hkey: HKEY, name: &str) -> Option<String> {
        let val_w = wide_z(name);
        let mut kind = 0u32;
        let mut size = 0u32;
        let status = unsafe {
            RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                std::ptr::null(),
                &mut kind,
                std::ptr::null_mut(),
                &mut size,
            )
        };
        if status != ERROR_SUCCESS || size < 2 || kind != REG_SZ {
            return None;
        }
        let mut words = vec![0u16; (size as usize).div_ceil(2)];
        let status = unsafe {
            RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                std::ptr::null(),
                &mut kind,
                words.as_mut_ptr() as *mut u8,
                &mut size,
            )
        };
        if status != ERROR_SUCCESS {
            return None;
        }
        let s = utf16_z_to_string(&words);
        if s.is_empty() { None } else { Some(s) }
    }

    fn reg_query_u64(hkey: HKEY, name: &str) -> Option<u64> {
        let val_w = wide_z(name);
        let mut kind = 0u32;
        let mut buf = [0u8; 8];
        let mut size = buf.len() as u32;
        let status = unsafe {
            RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                std::ptr::null(),
                &mut kind,
                buf.as_mut_ptr(),
                &mut size,
            )
        };
        if status != ERROR_SUCCESS {
            return None;
        }
        match (kind, size) {
            (REG_DWORD, 4) => Some(u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]) as u64),
            (REG_QWORD, 8) | (REG_BINARY, 8) => Some(u64::from_le_bytes(buf)),
            (REG_BINARY, 4) => Some(u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]) as u64),
            _ => None,
        }
    }

    fn read_cpu_info() -> (Option<String>, Option<u32>) {
        CPU_INFO
            .get_or_init(|| {
                let path = wide_z(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
                let mut hkey: HKEY = std::ptr::null_mut();
                if unsafe { RegOpenKeyExW(HKEY_LOCAL_MACHINE, path.as_ptr(), 0, KEY_READ, &mut hkey) }
                    != ERROR_SUCCESS
                {
                    return (None, None);
                }
                let name = reg_query_string(hkey, "ProcessorNameString");
                let mhz = reg_query_u64(hkey, "~MHz")
                    .filter(|&v| v > 0 && v < 100_000)
                    .map(|v| v as u32);
                unsafe { RegCloseKey(hkey) };
                (name, mhz)
            })
            .clone()
    }

    fn read_gpu_reg_info() -> Option<(String, u64)> {
        GPU_REG_INFO
            .get_or_init(|| {
                let mut best: Option<(String, u64)> = None;
                for idx in 0..4u32 {
                    let path = wide_z(&format!(
                        r"SYSTEM\CurrentControlSet\Control\Class\{{4d36e968-e325-11ce-bfc1-08002be10318}}\{idx:04}"
                    ));
                    let mut hkey: HKEY = std::ptr::null_mut();
                    if unsafe {
                        RegOpenKeyExW(HKEY_LOCAL_MACHINE, path.as_ptr(), 0, KEY_READ, &mut hkey)
                    } != ERROR_SUCCESS
                    {
                        continue;
                    }
                    let name = reg_query_string(hkey, "DriverDesc");
                    let vram = reg_query_u64(hkey, "HardwareInformation.qwMemorySize")
                        .or_else(|| reg_query_u64(hkey, "HardwareInformation.MemorySize"))
                        .unwrap_or(0);
                    unsafe { RegCloseKey(hkey) };
                    if let Some(desc) = name {
                        let replace = match &best {
                            None => true,
                            Some((_, best_vram)) => vram > *best_vram,
                        };
                        if replace {
                            best = Some((desc, vram));
                        }
                    }
                }
                best
            })
            .clone()
    }

    // --- Dynamic optional NVIDIA NVML loader (no hard DLL dependency) ---
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct NvmlUtilization {
        gpu: u32,
        memory: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct NvmlMemory {
        total: u64,
        free: u64,
        used: u64,
    }

    struct Nvml {
        get_count: unsafe extern "C" fn(*mut u32) -> i32,
        get_handle: unsafe extern "C" fn(u32, *mut *mut c_void) -> i32,
        get_name: unsafe extern "C" fn(*mut c_void, *mut c_char, u32) -> i32,
        get_util: unsafe extern "C" fn(*mut c_void, *mut NvmlUtilization) -> i32,
        get_mem: unsafe extern "C" fn(*mut c_void, *mut NvmlMemory) -> i32,
        get_temp: Option<unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32>,
        get_fan: Option<unsafe extern "C" fn(*mut c_void, *mut u32) -> i32>,
        get_power: Option<unsafe extern "C" fn(*mut c_void, *mut u32) -> i32>,
    }

    unsafe impl Send for Nvml {}
    unsafe impl Sync for Nvml {}

    unsafe fn sym<T: Copy>(lib: *mut c_void, name: &[u8]) -> Option<T> {
        let addr = GetProcAddress(lib, name.as_ptr())?;
        Some(std::mem::transmute_copy(&addr))
    }

    fn load_nvml() -> Option<&'static Nvml> {
        NVML.get_or_init(|| unsafe {
            let dll = wide_z("nvml.dll");
            let lib = LoadLibraryW(dll.as_ptr());
            if lib.is_null() {
                return None;
            }
            let init: unsafe extern "C" fn() -> i32 = sym(lib, b"nvmlInit_v2\0")
                .or_else(|| sym(lib, b"nvmlInit\0"))?;
            if init() != 0 {
                return None;
            }
            Some(Nvml {
                get_count: sym(lib, b"nvmlDeviceGetCount_v2\0")?,
                get_handle: sym(lib, b"nvmlDeviceGetHandleByIndex_v2\0")?,
                get_name: sym(lib, b"nvmlDeviceGetName\0")?,
                get_util: sym(lib, b"nvmlDeviceGetUtilizationRates\0")?,
                get_mem: sym(lib, b"nvmlDeviceGetMemoryInfo\0")?,
                get_temp: sym(lib, b"nvmlDeviceGetTemperature\0"),
                get_fan: sym(lib, b"nvmlDeviceGetFanSpeed\0"),
                get_power: sym(lib, b"nvmlDeviceGetPowerUsage\0"),
            })
        })
        .as_ref()
    }

    fn sample_nvml_gpu() -> Option<GpuStat> {
        let nv = load_nvml()?;
        unsafe {
            let mut count = 0u32;
            if (nv.get_count)(&mut count) != 0 || count == 0 {
                return None;
            }
            let mut best: Option<(*mut c_void, NvmlMemory)> = None;
            for i in 0..count {
                let mut dev: *mut c_void = std::ptr::null_mut();
                if (nv.get_handle)(i, &mut dev) != 0 || dev.is_null() {
                    continue;
                }
                let mut mem = NvmlMemory { total: 0, free: 0, used: 0 };
                if (nv.get_mem)(dev, &mut mem) != 0 {
                    continue;
                }
                let replace = match best {
                    None => true,
                    Some((_, prev)) => mem.total > prev.total,
                };
                if replace {
                    best = Some((dev, mem));
                }
            }
            let (dev, mem) = best?;
            let mut name_buf = [0u8; 96];
            let name = if (nv.get_name)(dev, name_buf.as_mut_ptr() as *mut c_char, name_buf.len() as u32) == 0 {
                let end = name_buf.iter().position(|&b| b == 0).unwrap_or(name_buf.len());
                String::from_utf8_lossy(&name_buf[..end]).trim().to_string()
            } else {
                "NVIDIA GPU".to_string()
            };
            let mut util = NvmlUtilization { gpu: 0, memory: 0 };
            let util_pct = if (nv.get_util)(dev, &mut util) == 0 {
                (util.gpu as f64).clamp(0.0, 100.0)
            } else {
                0.0
            };
            let temp_c = nv.get_temp.and_then(|f| {
                let mut t = 0u32;
                if f(dev, 0, &mut t) == 0 && t < 150 {
                    Some(t as f64)
                } else {
                    None
                }
            });
            let fan_pct = nv.get_fan.and_then(|f| {
                let mut pct = 0u32;
                if f(dev, &mut pct) == 0 && pct <= 100 {
                    Some(pct)
                } else {
                    None
                }
            });
            let power_watts = nv.get_power.and_then(|f| {
                let mut mw = 0u32;
                if f(dev, &mut mw) == 0 && mw > 0 && mw < 2_000_000 {
                    Some(((mw as f64 / 1000.0) * 10.0).round() / 10.0)
                } else {
                    None
                }
            });
            Some(GpuStat {
                name,
                util_pct,
                vram_used_bytes: mem.used,
                vram_total_bytes: mem.total,
                vram_pct: calc_pct(mem.used, mem.total),
                temp_c,
                fan_pct,
                power_watts,
            })
        }
    }

    // --- Persistent PDH query for Disk I/O, CPU Frequency %, and universal GPU fallback ---
    struct PdhQuery {
        query: isize,
        disk_read: isize,
        disk_write: isize,
        cpu_perf: isize,
        gpu_eng: isize,
        gpu_mem: isize,
    }

    unsafe impl Send for PdhQuery {}

    fn pdh_add(query: isize, path: &str) -> isize {
        let p = wide_z(path);
        let mut h = 0isize;
        let rc = unsafe { PdhAddEnglishCounterW(query, p.as_ptr(), 0, &mut h) };
        if rc == ERROR_SUCCESS { h } else { 0 }
    }

    fn pdh_read_double(counter: isize) -> Option<f64> {
        if counter == 0 {
            return None;
        }
        unsafe {
            let mut val = std::mem::zeroed::<PDH_FMT_COUNTERVALUE>();
            let rc = PdhGetFormattedCounterValue(counter, PDH_FMT_DOUBLE, std::ptr::null_mut(), &mut val);
            if rc != ERROR_SUCCESS {
                return None;
            }
            let d = val.Anonymous.doubleValue;
            if d.is_finite() && d >= 0.0 { Some(d) } else { None }
        }
    }

    fn pdh_read_array(counter: isize) -> Vec<(String, f64)> {
        if counter == 0 {
            return Vec::new();
        }
        unsafe {
            let mut buf_size = 0u32;
            let mut count = 0u32;
            let rc = PdhGetFormattedCounterArrayW(
                counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut count,
                std::ptr::null_mut(),
            );
            if rc != PDH_MORE_DATA || buf_size == 0 {
                return Vec::new();
            }
            let item_sz = std::mem::size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>();
            let cap = (buf_size as usize).div_ceil(item_sz).max(1);
            let mut buf: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> = vec![std::mem::zeroed(); cap];
            buf_size = (cap * item_sz) as u32;
            count = 0;
            let rc = PdhGetFormattedCounterArrayW(
                counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut count,
                buf.as_mut_ptr(),
            );
            if rc != ERROR_SUCCESS {
                return Vec::new();
            }
            let mut out = Vec::with_capacity(count as usize);
            for item in &buf[..count as usize] {
                if item.szName.is_null() {
                    continue;
                }
                let mut len = 0usize;
                while *item.szName.add(len) != 0 && len < 512 {
                    len += 1;
                }
                let name = String::from_utf16_lossy(std::slice::from_raw_parts(item.szName, len));
                let val = item.FmtValue.Anonymous.doubleValue;
                if val.is_finite() {
                    out.push((name, val));
                }
            }
            out
        }
    }

    fn ensure_pdh_init() {
        let Ok(mut guard) = PDH.lock() else {
            return;
        };
        if guard.is_some() {
            return;
        }
        unsafe {
            let mut query = 0isize;
            if PdhOpenQueryW(std::ptr::null(), 0, &mut query) != ERROR_SUCCESS || query == 0 {
                return;
            }
            let q = PdhQuery {
                query,
                disk_read: pdh_add(query, r"\PhysicalDisk(_Total)\Disk Read Bytes/sec"),
                disk_write: pdh_add(query, r"\PhysicalDisk(_Total)\Disk Write Bytes/sec"),
                cpu_perf: pdh_add(query, r"\Processor Information(_Total)\% Processor Performance"),
                gpu_eng: pdh_add(query, r"\GPU Engine(*)\Utilization Percentage"),
                gpu_mem: pdh_add(query, r"\GPU Adapter Memory(*)\Dedicated Usage"),
            };
            let _ = PdhCollectQueryData(q.query);
            *guard = Some(q);
        }
    }

    struct PdhSnapshot {
        disk_read_bps: Option<u64>,
        disk_write_bps: Option<u64>,
        cpu_perf_pct: Option<f64>,
        gpu_util_pct: Option<f64>,
        gpu_vram_used: Option<u64>,
    }

    fn sample_pdh(need_gpu_fallback: bool) -> PdhSnapshot {
        let Ok(guard) = PDH.lock() else {
            return PdhSnapshot {
                disk_read_bps: None,
                disk_write_bps: None,
                cpu_perf_pct: None,
                gpu_util_pct: None,
                gpu_vram_used: None,
            };
        };
        let Some(q) = guard.as_ref() else {
            return PdhSnapshot {
                disk_read_bps: None,
                disk_write_bps: None,
                cpu_perf_pct: None,
                gpu_util_pct: None,
                gpu_vram_used: None,
            };
        };
        let ok = unsafe { PdhCollectQueryData(q.query) == ERROR_SUCCESS };
        if !ok {
            return PdhSnapshot {
                disk_read_bps: None,
                disk_write_bps: None,
                cpu_perf_pct: None,
                gpu_util_pct: None,
                gpu_vram_used: None,
            };
        }
        let disk_read_bps = pdh_read_double(q.disk_read).map(|v| v.round() as u64);
        let disk_write_bps = pdh_read_double(q.disk_write).map(|v| v.round() as u64);
        let cpu_perf_pct = pdh_read_double(q.cpu_perf);
        let (gpu_util_pct, gpu_vram_used) = if need_gpu_fallback {
            let eng_rows = pdh_read_array(q.gpu_eng);
            let refs: Vec<(&str, f64)> = eng_rows.iter().map(|(s, v)| (s.as_str(), *v)).collect();
            let util = if eng_rows.is_empty() {
                None
            } else {
                Some(aggregate_gpu_engine_pct(&refs))
            };
            let mem_rows = pdh_read_array(q.gpu_mem);
            let max_vram = mem_rows
                .iter()
                .map(|(_, v)| (*v).max(0.0) as u64)
                .max()
                .filter(|&v| v > 0);
            (util, max_vram)
        } else {
            (None, None)
        };
        PdhSnapshot {
            disk_read_bps,
            disk_write_bps,
            cpu_perf_pct,
            gpu_util_pct,
            gpu_vram_used,
        }
    }

    fn ft_to_u64(ft: FILETIME) -> u64 {
        ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
    }

    fn read_cpu_times() -> Option<(u64, u64, u64)> {
        unsafe {
            let mut idle = std::mem::zeroed::<FILETIME>();
            let mut kernel = std::mem::zeroed::<FILETIME>();
            let mut user = std::mem::zeroed::<FILETIME>();
            if GetSystemTimes(&mut idle, &mut kernel, &mut user) == 0 {
                return None;
            }
            Some((ft_to_u64(idle), ft_to_u64(kernel), ft_to_u64(user)))
        }
    }

    fn sample_cpu_pct() -> f64 {
        let Some(curr) = read_cpu_times() else {
            return 0.0;
        };
        let mut guard = match PREV_CPU.lock() {
            Ok(g) => g,
            Err(_) => return 0.0,
        };
        if let Some(prev) = *guard {
            let pct = calc_cpu_pct(prev, curr);
            *guard = Some(curr);
            return pct;
        }
        drop(guard);
        // First call: 60ms baseline serves both GetSystemTimes and initial PDH counter delta.
        std::thread::sleep(std::time::Duration::from_millis(60));
        let second = read_cpu_times().unwrap_or(curr);
        if let Ok(mut g) = PREV_CPU.lock() {
            *g = Some(second);
        }
        calc_cpu_pct(curr, second)
    }

    fn collect_disks() -> Vec<DiskStat> {
        let mut out = Vec::new();
        let mask = unsafe { GetLogicalDrives() };
        for i in 0..26u32 {
            if (mask & (1 << i)) == 0 {
                continue;
            }
            let letter = (b'A' + i as u8) as char;
            let root = format!("{letter}:\\");
            let root_w = wide_z(&root);
            let kind = unsafe { GetDriveTypeW(root_w.as_ptr()) };
            if kind != DRIVE_FIXED {
                continue;
            }
            let mut free_avail = 0u64;
            let mut total = 0u64;
            let mut total_free = 0u64;
            let ok = unsafe {
                GetDiskFreeSpaceExW(
                    root_w.as_ptr(),
                    &mut free_avail,
                    &mut total,
                    &mut total_free,
                )
            };
            if ok == 0 || total == 0 {
                continue;
            }
            let used = total.saturating_sub(total_free);
            out.push(DiskStat {
                label: format!("{letter}:"),
                used_bytes: used,
                total_bytes: total,
                pct: calc_pct(used, total),
            });
        }
        out
    }

    fn collect_top_processes(limit: usize) -> Vec<ProcessStat> {
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE || snap.is_null() {
                return Vec::new();
            }
            let mut pe = std::mem::zeroed::<PROCESSENTRY32W>();
            pe.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut entries = Vec::new();
            if Process32FirstW(snap, &mut pe) != 0 {
                loop {
                    let pid = pe.th32ProcessID;
                    if pid > 4 {
                        let mut h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid);
                        if h.is_null() {
                            h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                        }
                        if !h.is_null() {
                            let mut pmc = std::mem::zeroed::<PROCESS_MEMORY_COUNTERS>();
                            pmc.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
                            if K32GetProcessMemoryInfo(h, &mut pmc, pmc.cb) != 0 {
                                let name = utf16_z_to_string(&pe.szExeFile);
                                if !name.is_empty() && pmc.WorkingSetSize > 0 {
                                    entries.push((name, pmc.WorkingSetSize as u64));
                                }
                            }
                            CloseHandle(h);
                        }
                    }
                    if Process32NextW(snap, &mut pe) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
            aggregate_top_processes(entries, limit)
        }
    }

    pub fn collect() -> SystemStats {
        ensure_pdh_init();
        let cpu_pct = sample_cpu_pct();
        let (cpu_name, base_mhz) = read_cpu_info();

        let nvml_gpu = sample_nvml_gpu();
        let pdh = sample_pdh(nvml_gpu.is_none());

        let cpu_freq_mhz = match (base_mhz, pdh.cpu_perf_pct) {
            (Some(base), Some(perf)) if perf > 1.0 => Some(((base as f64) * (perf / 100.0)).round() as u32),
            (Some(base), _) => Some(base),
            _ => None,
        };

        let gpu = nvml_gpu.or_else(|| {
            let (name, total_vram) = read_gpu_reg_info()?;
            let util_pct = pdh.gpu_util_pct?;
            let used_vram = pdh.gpu_vram_used.unwrap_or(0);
            Some(GpuStat {
                name,
                util_pct,
                vram_used_bytes: used_vram,
                vram_total_bytes: total_vram,
                vram_pct: calc_pct(used_vram, total_vram),
                temp_c: None,
                fan_pct: None,
                power_watts: None,
            })
        });

        let mut si = unsafe { std::mem::zeroed::<SYSTEM_INFO>() };
        unsafe { GetSystemInfo(&mut si) };
        let cpu_cores = si.dwNumberOfProcessors.max(1);

        let mut ms = unsafe { std::mem::zeroed::<MEMORYSTATUSEX>() };
        ms.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        let (mem_used_bytes, mem_total_bytes, mem_pct) = if unsafe { GlobalMemoryStatusEx(&mut ms) } != 0 {
            let total = ms.ullTotalPhys;
            let used = total.saturating_sub(ms.ullAvailPhys);
            (used, total, calc_pct(used, total))
        } else {
            (0, 0, 0.0)
        };

        let mut pi = unsafe { std::mem::zeroed::<PERFORMANCE_INFORMATION>() };
        pi.cb = std::mem::size_of::<PERFORMANCE_INFORMATION>() as u32;
        let (commit_used_bytes, commit_total_bytes, process_count, thread_count, handle_count) =
            if unsafe { GetPerformanceInfo(&mut pi, pi.cb) } != 0 {
                let page = pi.PageSize as u64;
                (
                    (pi.CommitTotal as u64).saturating_mul(page),
                    (pi.CommitLimit as u64).saturating_mul(page),
                    Some(pi.ProcessCount),
                    Some(pi.ThreadCount),
                    Some(pi.HandleCount),
                )
            } else {
                (0, 0, None, None, None)
            };

        let disks = collect_disks();
        let sys_drive = std::env::var("SystemDrive")
            .unwrap_or_else(|_| "C:".to_string())
            .to_ascii_uppercase();
        let primary = disks
            .iter()
            .find(|d| d.label.eq_ignore_ascii_case(&sys_drive))
            .or_else(|| disks.first());
        let (disk_label, disk_used_bytes, disk_total_bytes, disk_pct) = match primary {
            Some(d) => (d.label.clone(), d.used_bytes, d.total_bytes, d.pct),
            None => (sys_drive, 0, 0, 0.0),
        };

        let uptime_secs = unsafe { GetTickCount64() } / 1000;

        let mut ps = unsafe { std::mem::zeroed::<SYSTEM_POWER_STATUS>() };
        let (battery_pct, battery_charging) = if unsafe { GetSystemPowerStatus(&mut ps) } != 0
            && ps.BatteryFlag != 128
            && ps.BatteryFlag != 255
            && ps.BatteryLifePercent <= 100
        {
            (Some(ps.BatteryLifePercent), Some(ps.ACLineStatus == 1))
        } else {
            (None, None)
        };

        let (net_rx_bps, net_tx_bps) = sample_net_bps();
        let top_processes = collect_top_processes(TOP_PROCESS_LIMIT);

        SystemStats {
            native: true,
            platform: "windows".to_string(),
            cpu_available: true,
            cpu_pct,
            cpu_cores,
            cpu_name,
            cpu_freq_mhz,
            mem_used_bytes,
            mem_total_bytes,
            mem_pct,
            commit_used_bytes,
            commit_total_bytes,
            disk_label,
            disk_used_bytes,
            disk_total_bytes,
            disk_pct,
            disks,
            disk_read_bps: pdh.disk_read_bps,
            disk_write_bps: pdh.disk_write_bps,
            gpu,
            uptime_secs,
            battery_pct,
            battery_charging,
            battery_temp_c: None,
            thermal_status: None,
            net_rx_bps,
            net_tx_bps,
            process_count,
            thread_count,
            handle_count,
            top_processes,
        }
    }

    fn read_net_totals() -> Option<(u64, u64)> {
        unsafe {
            let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
            if GetIfTable2(&mut table) != 0 || table.is_null() {
                return None;
            }
            let count = (*table).NumEntries as usize;
            let rows = std::slice::from_raw_parts((*table).Table.as_ptr(), count);
            let mut hw_in = 0u64;
            let mut hw_out = 0u64;
            let mut hw_matched = false;
            let mut fallback_in = 0u64;
            let mut fallback_out = 0u64;
            for row in rows {
                if row.OperStatus != IfOperStatusUp
                    || row.Type == IF_TYPE_SOFTWARE_LOOPBACK
                    || row.Type == IF_TYPE_TUNNEL
                {
                    continue;
                }
                let flags = row.InterfaceAndOperStatusFlags._bitfield;
                if (flags & 0x01) != 0 {
                    hw_matched = true;
                    hw_in = hw_in.saturating_add(row.InOctets);
                    hw_out = hw_out.saturating_add(row.OutOctets);
                }
                if (flags & 0x02) == 0 {
                    fallback_in = fallback_in.saturating_add(row.InOctets);
                    fallback_out = fallback_out.saturating_add(row.OutOctets);
                }
            }
            FreeMibTable(table as *const c_void);
            if hw_matched {
                Some((hw_in, hw_out))
            } else {
                Some((fallback_in, fallback_out))
            }
        }
    }

    fn sample_net_bps() -> (Option<u64>, Option<u64>) {
        let Some((in_b, out_b)) = read_net_totals() else {
            return (None, None);
        };
        let now = Instant::now();
        let mut guard = match PREV_NET.lock() {
            Ok(g) => g,
            Err(_) => return (None, None),
        };
        if let Some((prev_t, prev_in, prev_out, last_rx, last_tx)) = *guard {
            let elapsed_ms = now.duration_since(prev_t).as_millis() as u64;
            if elapsed_ms < 100 {
                return (Some(last_rx), Some(last_tx));
            }
            let rx = calc_rate_bps(prev_in, in_b, elapsed_ms);
            let tx = calc_rate_bps(prev_out, out_b, elapsed_ms);
            *guard = Some((now, in_b, out_b, rx, tx));
            return (Some(rx), Some(tx));
        }
        *guard = Some((now, in_b, out_b, 0, 0));
        (Some(0), Some(0))
    }
}

#[cfg(any(target_os = "linux", target_os = "android"))]
mod unix_sysmon {
    use super::*;
    use std::fs;

    fn read_meminfo() -> (u64, u64, u64, u64) {
        let Ok(raw) = fs::read_to_string("/proc/meminfo") else {
            return (0, 0, 0, 0);
        };
        let mut total_kb = 0u64;
        let mut avail_kb = 0u64;
        let mut swap_total_kb = 0u64;
        let mut swap_free_kb = 0u64;
        for line in raw.lines() {
            let mut parts = line.split_whitespace();
            match parts.next() {
                Some("MemTotal:") => total_kb = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0),
                Some("MemAvailable:") => avail_kb = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0),
                Some("SwapTotal:") => swap_total_kb = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0),
                Some("SwapFree:") => swap_free_kb = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0),
                _ => {}
            }
        }
        let total = total_kb.saturating_mul(1024);
        let used = total_kb.saturating_sub(avail_kb).saturating_mul(1024);
        let swap_total = swap_total_kb.saturating_mul(1024);
        let swap_used = swap_total_kb.saturating_sub(swap_free_kb).saturating_mul(1024);
        (used, total, swap_used, swap_total)
    }

    fn read_uptime() -> u64 {
        let Ok(raw) = fs::read_to_string("/proc/uptime") else {
            return 0;
        };
        raw.split_whitespace()
            .next()
            .and_then(|v| v.parse::<f64>().ok())
            .map(|s| s.max(0.0) as u64)
            .unwrap_or(0)
    }

    #[cfg(target_os = "android")]
    static PREV_NET: std::sync::Mutex<Option<(std::time::Instant, u64, u64, u64, u64)>> =
        std::sync::Mutex::new(None);

    #[cfg(target_os = "android")]
    fn sample_android_net_bps(in_b: u64, out_b: u64) -> (Option<u64>, Option<u64>) {
        let now = std::time::Instant::now();
        let mut guard = match PREV_NET.lock() {
            Ok(g) => g,
            Err(_) => return (None, None),
        };
        if let Some((prev_t, prev_in, prev_out, last_rx, last_tx)) = *guard {
            let elapsed_ms = now.duration_since(prev_t).as_millis() as u64;
            if elapsed_ms < 100 {
                return (Some(last_rx), Some(last_tx));
            }
            let rx = calc_rate_bps(prev_in, in_b, elapsed_ms);
            let tx = calc_rate_bps(prev_out, out_b, elapsed_ms);
            *guard = Some((now, in_b, out_b, rx, tx));
            return (Some(rx), Some(tx));
        }
        *guard = Some((now, in_b, out_b, 0, 0));
        (Some(0), Some(0))
    }

    #[cfg(target_os = "android")]
    struct AndroidMetrics {
        disk: Option<DiskStat>,
        battery_pct: Option<u8>,
        battery_charging: Option<bool>,
        battery_temp_c: Option<f64>,
        thermal_status: Option<String>,
        net_totals: Option<(u64, u64)>,
    }

    #[cfg(target_os = "android")]
    fn read_android_device_metrics(app: &tauri::AppHandle) -> AndroidMetrics {
        use jni::objects::{JObject, JValue};
        use tauri::Manager;

        let empty = AndroidMetrics {
            disk: None,
            battery_pct: None,
            battery_charging: None,
            battery_temp_c: None,
            thermal_status: None,
            net_totals: None,
        };
        let Some(win) = app.get_webview_window("main") else {
            return empty;
        };
        let (tx, rx) = std::sync::mpsc::channel();
        if win
            .with_webview(move |wv| {
                wv.jni_handle().exec(move |env, activity, _webview| {
                    let disk: Option<DiskStat> = (|| {
                        let data_dir = env
                            .call_static_method(
                                "android/os/Environment",
                                "getDataDirectory",
                                "()Ljava/io/File;",
                                &[],
                            )
                            .ok()?
                            .l()
                            .ok()?;
                        if data_dir.is_null() {
                            return None;
                        }
                        let path = env
                            .call_method(&data_dir, "getPath", "()Ljava/lang/String;", &[])
                            .ok()?
                            .l()
                            .ok()?;
                        if path.is_null() {
                            return None;
                        }
                        let statfs = env
                            .new_object(
                                "android/os/StatFs",
                                "(Ljava/lang/String;)V",
                                &[JValue::Object(&path)],
                            )
                            .ok()?;
                        let total = env
                            .call_method(&statfs, "getTotalBytes", "()J", &[])
                            .ok()?
                            .j()
                            .ok()?
                            .max(0) as u64;
                        let avail = env
                            .call_method(&statfs, "getAvailableBytes", "()J", &[])
                            .ok()?
                            .j()
                            .ok()?
                            .max(0) as u64;
                        if total == 0 {
                            return None;
                        }
                        let used = total.saturating_sub(avail);
                        Some(DiskStat {
                            label: "Internal".to_string(),
                            used_bytes: used,
                            total_bytes: total,
                            pct: calc_pct(used, total),
                        })
                    })();
                    if env.exception_check().unwrap_or(false) {
                        let _ = env.exception_clear();
                    }

                    let battery: Option<(u8, bool, Option<f64>)> = (|| {
                        let action = env
                            .new_string("android.intent.action.BATTERY_CHANGED")
                            .ok()?;
                        let filter = env
                            .new_object(
                                "android/content/IntentFilter",
                                "(Ljava/lang/String;)V",
                                &[JValue::Object(&action)],
                            )
                            .ok()?;
                        let intent = env
                            .call_method(
                                activity,
                                "registerReceiver",
                                "(Landroid/content/BroadcastReceiver;Landroid/content/IntentFilter;)Landroid/content/Intent;",
                                &[JValue::Object(&JObject::null()), JValue::Object(&filter)],
                            )
                            .ok()?
                            .l()
                            .ok()?;
                        if intent.is_null() {
                            return None;
                        }
                        let level_key = env.new_string("level").ok()?;
                        let scale_key = env.new_string("scale").ok()?;
                        let status_key = env.new_string("status").ok()?;
                        let temp_key = env.new_string("temperature").ok()?;
                        let level = env
                            .call_method(
                                &intent,
                                "getIntExtra",
                                "(Ljava/lang/String;I)I",
                                &[JValue::Object(&level_key), JValue::Int(-1)],
                            )
                            .ok()?
                            .i()
                            .ok()?;
                        let scale = env
                            .call_method(
                                &intent,
                                "getIntExtra",
                                "(Ljava/lang/String;I)I",
                                &[JValue::Object(&scale_key), JValue::Int(-1)],
                            )
                            .ok()?
                            .i()
                            .ok()?;
                        let status = env
                            .call_method(
                                &intent,
                                "getIntExtra",
                                "(Ljava/lang/String;I)I",
                                &[JValue::Object(&status_key), JValue::Int(-1)],
                            )
                            .ok()?
                            .i()
                            .ok()?;
                        let temp_raw = env
                            .call_method(
                                &intent,
                                "getIntExtra",
                                "(Ljava/lang/String;I)I",
                                &[JValue::Object(&temp_key), JValue::Int(-1)],
                            )
                            .ok()?
                            .i()
                            .ok()
                            .unwrap_or(-1);
                        if level < 0 || scale <= 0 {
                            return None;
                        }
                        let pct = ((level as f64 / scale as f64) * 100.0)
                            .round()
                            .clamp(0.0, 100.0) as u8;
                        let charging = status == 2 || status == 5;
                        let temp_c = if temp_raw > 0 { Some((temp_raw as f64) / 10.0) } else { None };
                        Some((pct, charging, temp_c))
                    })();
                    if env.exception_check().unwrap_or(false) {
                        let _ = env.exception_clear();
                    }

                    let thermal_status: Option<String> = (|| {
                        let svc = env.new_string("power").ok()?;
                        let pm = env
                            .call_method(
                                activity,
                                "getSystemService",
                                "(Ljava/lang/String;)Ljava/lang/Object;",
                                &[JValue::Object(&svc)],
                            )
                            .ok()?
                            .l()
                            .ok()?;
                        if pm.is_null() {
                            return None;
                        }
                        let code = env
                            .call_method(&pm, "getCurrentThermalStatus", "()I", &[])
                            .ok()?
                            .i()
                            .ok()?;
                        thermal_status_label(code)
                    })();
                    if env.exception_check().unwrap_or(false) {
                        let _ = env.exception_clear();
                    }

                    let net_totals: Option<(u64, u64)> = (|| {
                        let rx_b = env
                            .call_static_method(
                                "android/net/TrafficStats",
                                "getTotalRxBytes",
                                "()J",
                                &[],
                            )
                            .ok()?
                            .j()
                            .ok()?;
                        let tx_b = env
                            .call_static_method(
                                "android/net/TrafficStats",
                                "getTotalTxBytes",
                                "()J",
                                &[],
                            )
                            .ok()?
                            .j()
                            .ok()?;
                        if rx_b >= 0 && tx_b >= 0 {
                            Some((rx_b as u64, tx_b as u64))
                        } else {
                            None
                        }
                    })();
                    if env.exception_check().unwrap_or(false) {
                        let _ = env.exception_clear();
                    }

                    let _ = tx.send(AndroidMetrics {
                        disk,
                        battery_pct: battery.map(|b| b.0),
                        battery_charging: battery.map(|b| b.1),
                        battery_temp_c: battery.and_then(|b| b.2),
                        thermal_status,
                        net_totals,
                    });
                });
            })
            .is_err()
        {
            return empty;
        }
        rx.recv_timeout(std::time::Duration::from_millis(1500))
            .unwrap_or(empty)
    }

    pub fn collect(app: &tauri::AppHandle) -> SystemStats {
        let cpu_cores = std::thread::available_parallelism()
            .map(|n| n.get() as u32)
            .unwrap_or(1);
        let (mem_used_bytes, mem_total_bytes, commit_used_bytes, commit_total_bytes) = read_meminfo();
        let mem_pct = calc_pct(mem_used_bytes, mem_total_bytes);
        let uptime_secs = read_uptime();

        #[cfg(target_os = "android")]
        let (disk, battery_pct, battery_charging, battery_temp_c, thermal_status, net_rx_bps, net_tx_bps) = {
            let m = read_android_device_metrics(app);
            let (rx, tx) = match m.net_totals {
                Some((in_b, out_b)) => sample_android_net_bps(in_b, out_b),
                None => (None, None),
            };
            (m.disk, m.battery_pct, m.battery_charging, m.battery_temp_c, m.thermal_status, rx, tx)
        };
        #[cfg(not(target_os = "android"))]
        let (disk, battery_pct, battery_charging, battery_temp_c, thermal_status, net_rx_bps, net_tx_bps): (
            Option<DiskStat>,
            Option<u8>,
            Option<bool>,
            Option<f64>,
            Option<String>,
            Option<u64>,
            Option<u64>,
        ) = {
            let _ = app;
            (None, None, None, None, None, None, None)
        };

        let (disk_label, disk_used_bytes, disk_total_bytes, disk_pct, disks) = match disk {
            Some(d) => (d.label.clone(), d.used_bytes, d.total_bytes, d.pct, vec![d]),
            None => (
                if cfg!(target_os = "android") {
                    "Internal".to_string()
                } else {
                    "/".to_string()
                },
                0,
                0,
                0.0,
                Vec::new(),
            ),
        };

        SystemStats {
            native: true,
            platform: if cfg!(target_os = "android") { "android" } else { "linux" }.to_string(),
            cpu_available: false,
            cpu_pct: 0.0,
            cpu_cores,
            cpu_name: None,
            cpu_freq_mhz: None,
            mem_used_bytes,
            mem_total_bytes,
            mem_pct,
            commit_used_bytes,
            commit_total_bytes,
            disk_label,
            disk_used_bytes,
            disk_total_bytes,
            disk_pct,
            disks,
            disk_read_bps: None,
            disk_write_bps: None,
            gpu: None,
            uptime_secs,
            battery_pct,
            battery_charging,
            battery_temp_c,
            thermal_status,
            net_rx_bps,
            net_tx_bps,
            process_count: None,
            thread_count: None,
            handle_count: None,
            top_processes: Vec::new(),
        }
    }
}

#[tauri::command]
pub async fn system_stats(app: tauri::AppHandle) -> Result<SystemStats, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            let _ = app;
            return win_sysmon::collect();
        }
        #[cfg(any(target_os = "linux", target_os = "android"))]
        {
            return unix_sysmon::collect(&app);
        }
        #[allow(unreachable_code)]
        {
            let _ = app;
            SystemStats {
                native: false,
                platform: std::env::consts::OS.to_string(),
                cpu_available: false,
                cpu_pct: 0.0,
                cpu_cores: std::thread::available_parallelism()
                    .map(|n| n.get() as u32)
                    .unwrap_or(1),
                cpu_name: None,
                cpu_freq_mhz: None,
                mem_used_bytes: 0,
                mem_total_bytes: 0,
                mem_pct: 0.0,
                commit_used_bytes: 0,
                commit_total_bytes: 0,
                disk_label: "/".to_string(),
                disk_used_bytes: 0,
                disk_total_bytes: 0,
                disk_pct: 0.0,
                disks: Vec::new(),
                disk_read_bps: None,
                disk_write_bps: None,
                gpu: None,
                uptime_secs: 0,
                battery_pct: None,
                battery_charging: None,
                battery_temp_c: None,
                thermal_status: None,
                net_rx_bps: None,
                net_tx_bps: None,
                process_count: None,
                thread_count: None,
                handle_count: None,
                top_processes: Vec::new(),
            }
        }
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calc_pct_handles_zero_and_clamps() {
        assert_eq!(calc_pct(0, 0), 0.0);
        assert_eq!(calc_pct(50, 100), 50.0);
        assert_eq!(calc_pct(1, 3), 33.3);
        assert_eq!(calc_pct(150, 100), 100.0);
    }

    #[test]
    fn calc_cpu_pct_subtracts_idle_from_kernel_plus_user() {
        assert_eq!(calc_cpu_pct((1000, 2000, 1000), (1250, 2600, 1400)), 75.0);
        assert_eq!(calc_cpu_pct((100, 200, 300), (100, 200, 300)), 0.0);
    }

    #[test]
    fn calc_rate_bps_computes_bytes_per_sec() {
        assert_eq!(calc_rate_bps(100, 200, 0), 0);
        assert_eq!(calc_rate_bps(500, 1500, 1000), 1000);
        assert_eq!(calc_rate_bps(0, 2048, 500), 4096);
        assert_eq!(calc_rate_bps(500, 400, 1000), 0);
    }

    #[test]
    fn aggregate_gpu_engine_pct_takes_max_per_engine_type() {
        let rows = [
            ("pid_100_luid_0x0_eng_0_engtype_3D", 14.2),
            ("pid_200_luid_0x0_eng_0_engtype_3D", 21.3),
            ("pid_100_luid_0x0_eng_1_engtype_VideoDecode", 8.0),
            ("pid_100_luid_0x0_eng_2_engtype_Copy", 4.5),
        ];
        assert_eq!(aggregate_gpu_engine_pct(&rows), 35.5);
        assert_eq!(aggregate_gpu_engine_pct(&[]), 0.0);
    }

    #[test]
    fn aggregate_top_processes_groups_sorts_and_limits() {
        let list = vec![
            ("chrome.exe".to_string(), 400),
            ("Chrome.exe".to_string(), 600),
            ("code.exe".to_string(), 800),
            ("atrium.exe".to_string(), 200),
            ("ignored.exe".to_string(), 0),
        ];
        let top = aggregate_top_processes(list, 2);
        assert_eq!(top.len(), 2);
        assert_eq!(top[0].name, "chrome.exe");
        assert_eq!(top[0].count, 2);
        assert_eq!(top[0].mem_bytes, 1000);
        assert_eq!(top[1].name, "code.exe");
        assert_eq!(top[1].count, 1);
    }

    #[test]
    fn thermal_status_label_maps_android_codes() {
        assert_eq!(thermal_status_label(0).as_deref(), Some("Nominal"));
        assert_eq!(thermal_status_label(2).as_deref(), Some("Moderate"));
        assert_eq!(thermal_status_label(4).as_deref(), Some("Critical"));
        assert_eq!(thermal_status_label(-1), None);
    }

    #[cfg(windows)]
    #[test]
    fn live_windows_collect_reports_hardware_metrics() {
        let _first = win_sysmon::collect();
        std::thread::sleep(std::time::Duration::from_millis(150));
        let s = win_sysmon::collect();
        assert!(s.native);
        assert!(s.cpu_available);
        assert!(s.cpu_cores >= 1);
        assert!(s.mem_total_bytes > 0);
        assert!(s.disk_total_bytes > 0);
        assert!(s.process_count.unwrap_or(0) > 0);
        assert!(!s.top_processes.is_empty());

        println!(
            "CPU: {} | {} cores | {:.1}% | {:?} MHz",
            s.cpu_name.as_deref().unwrap_or("unknown"),
            s.cpu_cores,
            s.cpu_pct,
            s.cpu_freq_mhz
        );
        if let Some(g) = &s.gpu {
            println!(
                "GPU: {} | {:.1}% | VRAM {:.1}/{:.1} GB ({:.1}%) | temp={:?}C fan={:?}% power={:?}W",
                g.name,
                g.util_pct,
                g.vram_used_bytes as f64 / 1024.0_f64.powi(3),
                g.vram_total_bytes as f64 / 1024.0_f64.powi(3),
                g.vram_pct,
                g.temp_c,
                g.fan_pct,
                g.power_watts
            );
        } else {
            println!("GPU: none detected");
        }
        println!(
            "RAM: {:.2}/{:.2} GB ({:.1}%) | Commit: {:.2}/{:.2} GB",
            s.mem_used_bytes as f64 / 1024.0_f64.powi(3),
            s.mem_total_bytes as f64 / 1024.0_f64.powi(3),
            s.mem_pct,
            s.commit_used_bytes as f64 / 1024.0_f64.powi(3),
            s.commit_total_bytes as f64 / 1024.0_f64.powi(3)
        );
        println!(
            "DISK ({}): {:.1}/{:.1} GB ({:.1}%) | R={:?} B/s W={:?} B/s | disks={}",
            s.disk_label,
            s.disk_used_bytes as f64 / 1024.0_f64.powi(3),
            s.disk_total_bytes as f64 / 1024.0_f64.powi(3),
            s.disk_pct,
            s.disk_read_bps,
            s.disk_write_bps,
            s.disks.len()
        );
        println!(
            "NET: rx={:?} B/s tx={:?} B/s | PROCS={:?} THR={:?} HDL={:?} | TOP={:?}",
            s.net_rx_bps,
            s.net_tx_bps,
            s.process_count,
            s.thread_count,
            s.handle_count,
            s.top_processes
                .iter()
                .map(|p| format!("{} (x{}, {:.0} MB)", p.name, p.count, p.mem_bytes as f64 / 1024.0 / 1024.0))
                .collect::<Vec<_>>()
        );
    }
}

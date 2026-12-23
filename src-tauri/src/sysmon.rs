//! Lightweight native OS system resource telemetry (CPU, multi-GPU, memory, disks, I/O, network, thermals, processes).
//! Uses zero extra crates on Windows (`windows-sys` already linked + runtime `dxgi.dll` & optional `nvml.dll`).
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Instant;
use tauri::Emitter;

const SAMPLE_COALESCE_MS: u128 = 700;
static LAST_SAMPLE: Mutex<Option<(Instant, SystemStats)>> = Mutex::new(None);

pub fn is_sample_fresh(elapsed_ms: u128, max_ms: u128) -> bool {
    elapsed_ms < max_ms
}

pub fn effective_coalesce_ms(min_interval_ms: Option<u64>) -> u128 {
    match min_interval_ms {
        Some(ms) if ms >= 1000 => ((ms as u128) * 85) / 100,
        _ => SAMPLE_COALESCE_MS,
    }
}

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
    pub vendor: Option<String>,
    pub util_available: bool,
    pub util_pct: f64,
    pub memory_kind: String,
    pub vram_used_bytes: u64,
    pub vram_total_bytes: u64,
    pub vram_pct: f64,
    pub shared_used_bytes: u64,
    pub shared_total_bytes: u64,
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
    pub gpus: Vec<GpuStat>,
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

/// Prefers PDH `% Processor Utility` (matching Windows Task Manager) when available,
/// falling back to `GetSystemTimes` delta. Clamps to 0–100 and rounds to 0.1%.
pub fn select_cpu_pct(pdh_util_pct: Option<f64>, fallback_times_pct: f64) -> f64 {
    match pdh_util_pct {
        Some(v) if v.is_finite() && v >= 0.0 => (v.clamp(0.0, 100.0) * 10.0).round() / 10.0,
        _ => fallback_times_pct,
    }
}

pub fn calc_rate_bps(prev_bytes: u64, curr_bytes: u64, elapsed_ms: u64) -> u64 {
    if elapsed_ms == 0 {
        return 0;
    }
    let delta = curr_bytes.saturating_sub(prev_bytes);
    ((delta as u128).saturating_mul(1000) / (elapsed_ms as u128)) as u64
}

pub fn gpu_vendor_from_id(id: u32) -> Option<String> {
    match id {
        0x10DE => Some("NVIDIA".to_string()),
        0x1002 | 0x1022 => Some("AMD".to_string()),
        0x8086 => Some("Intel".to_string()),
        0x5143 => Some("Qualcomm".to_string()),
        0x13B5 => Some("ARM".to_string()),
        _ => None,
    }
}

#[allow(dead_code)]
pub fn format_luid_tag(high: i32, low: u32) -> String {
    format!("luid_0x{:08x}_0x{:08x}", high as u32, low)
}

fn extract_luid_tag(name: &str) -> Option<String> {
    let lower = name.to_ascii_lowercase();
    let idx = lower.find("luid_0x")?;
    let rest = &lower[idx..];
    // "luid_0x12345678_0x12345678" is 26 chars.
    if rest.len() >= 26 && rest.as_bytes()[15] == b'_' && &rest[16..18] == "0x" {
        Some(rest[..26].to_string())
    } else {
        None
    }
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

pub fn aggregate_gpu_engine_pct_by_luid(samples: &[(&str, f64)]) -> HashMap<String, f64> {
    let mut by_luid: HashMap<String, HashMap<String, f64>> = HashMap::new();
    for (name, val) in samples {
        if !val.is_finite() || *val <= 0.0 {
            continue;
        }
        let Some(luid) = extract_luid_tag(name) else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        let eng = lower
            .find("engtype_")
            .map(|i| {
                let rest = &lower[i + 8..];
                let end = rest.find(|c: char| !c.is_ascii_alphanumeric() && c != '_').unwrap_or(rest.len());
                &rest[..end]
            })
            .unwrap_or("default");
        *by_luid.entry(luid).or_default().entry(eng.to_string()).or_insert(0.0) += *val;
    }
    by_luid
        .into_iter()
        .map(|(luid, types)| {
            let peak = types.values().copied().fold(0.0f64, f64::max);
            (luid, (peak.clamp(0.0, 100.0) * 10.0).round() / 10.0)
        })
        .collect()
}

pub fn sum_gpu_mem_by_luid(samples: &[(&str, f64)]) -> HashMap<String, u64> {
    let mut out: HashMap<String, u64> = HashMap::new();
    for (name, val) in samples {
        if !val.is_finite() || *val <= 0.0 {
            continue;
        }
        let Some(luid) = extract_luid_tag(name) else {
            continue;
        };
        let entry = out.entry(luid).or_insert(0);
        *entry = entry.saturating_add(*val as u64);
    }
    out
}

#[allow(dead_code)]
pub fn parse_adreno_gpubusy(raw: &str) -> Option<f64> {
    let mut parts = raw.split_whitespace();
    let busy: u64 = parts.next()?.parse().ok()?;
    let total: u64 = parts.next()?.parse().ok()?;
    if total == 0 {
        return None;
    }
    Some(calc_pct(busy, total))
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
    const IGPU_THRESHOLD_BYTES: u64 = 512 * 1024 * 1024;
    static PREV_CPU: Mutex<Option<(u64, u64, u64)>> = Mutex::new(None);
    static PREV_NET: Mutex<Option<(Instant, u64, u64, u64, u64)>> = Mutex::new(None);
    static CPU_INFO: OnceLock<(Option<String>, Option<u32>)> = OnceLock::new();
    static DXGI_ADAPTERS: OnceLock<Vec<DxgiAdapterInfo>> = OnceLock::new();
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

    // --- Runtime DXGI adapter enumeration (AMD, Intel, NVIDIA, multi-GPU) ---
    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    const IID_IDXGI_FACTORY1: Guid = Guid {
        data1: 0x770aae78,
        data2: 0xf26f,
        data3: 0x4dba,
        data4: [0xa8, 0x29, 0x25, 0x3c, 0x83, 0xd1, 0xb3, 0x87],
    };

    #[repr(C)]
    struct DxgiAdapterDesc1 {
        description: [u16; 128],
        vendor_id: u32,
        device_id: u32,
        sub_sys_id: u32,
        revision: u32,
        dedicated_video_memory: usize,
        dedicated_system_memory: usize,
        shared_system_memory: usize,
        adapter_luid_low: u32,
        adapter_luid_high: i32,
        flags: u32,
    }

    #[derive(Clone)]
    struct DxgiAdapterInfo {
        name: String,
        vendor_id: u32,
        vendor: Option<String>,
        dedicated_total: u64,
        shared_total: u64,
        luid_tag: String,
    }

    unsafe fn com_release(ptr: *mut c_void) {
        if ptr.is_null() {
            return;
        }
        let vtbl = *(ptr as *mut *mut *const c_void);
        let release: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vtbl.add(2));
        release(ptr);
    }

    fn enumerate_dxgi_adapters() -> &'static [DxgiAdapterInfo] {
        DXGI_ADAPTERS.get_or_init(|| unsafe {
            let dll = wide_z("dxgi.dll");
            let lib = LoadLibraryW(dll.as_ptr());
            if lib.is_null() {
                return Vec::new();
            }
            let Some(create_fn): Option<unsafe extern "system" fn(*const Guid, *mut *mut c_void) -> i32> =
                sym(lib, b"CreateDXGIFactory1\0")
            else {
                return Vec::new();
            };
            let mut factory: *mut c_void = std::ptr::null_mut();
            if create_fn(&IID_IDXGI_FACTORY1, &mut factory) < 0 || factory.is_null() {
                return Vec::new();
            }
            let mut out = Vec::new();
            let f_vtbl = *(factory as *mut *mut *const c_void);
            let enum_adapters1: unsafe extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> i32 =
                std::mem::transmute(*f_vtbl.add(12));
            for idx in 0..8u32 {
                let mut adapter: *mut c_void = std::ptr::null_mut();
                if enum_adapters1(factory, idx, &mut adapter) < 0 || adapter.is_null() {
                    break;
                }
                let a_vtbl = *(adapter as *mut *mut *const c_void);
                let get_desc1: unsafe extern "system" fn(*mut c_void, *mut DxgiAdapterDesc1) -> i32 =
                    std::mem::transmute(*a_vtbl.add(10));
                let mut desc = std::mem::zeroed::<DxgiAdapterDesc1>();
                let hr = get_desc1(adapter, &mut desc);
                com_release(adapter);
                if hr < 0 || (desc.flags & 2) != 0 {
                    continue;
                }
                let name = utf16_z_to_string(&desc.description);
                if name.is_empty() {
                    continue;
                }
                out.push(DxgiAdapterInfo {
                    name,
                    vendor_id: desc.vendor_id,
                    vendor: gpu_vendor_from_id(desc.vendor_id),
                    dedicated_total: desc.dedicated_video_memory as u64,
                    shared_total: desc.shared_system_memory as u64,
                    luid_tag: format_luid_tag(desc.adapter_luid_high, desc.adapter_luid_low),
                });
            }
            com_release(factory);
            out
        })
    }

    fn read_gpu_reg_info() -> Option<(String, u64)> {
        GPU_REG_INFO
            .get_or_init(|| {
                let mut best: Option<(String, u64)> = None;
                for idx in 0..16u32 {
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

    fn sample_nvml_gpus() -> Vec<GpuStat> {
        let Some(nv) = load_nvml() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        unsafe {
            let mut count = 0u32;
            if (nv.get_count)(&mut count) != 0 || count == 0 {
                return out;
            }
            for i in 0..count {
                let mut dev: *mut c_void = std::ptr::null_mut();
                if (nv.get_handle)(i, &mut dev) != 0 || dev.is_null() {
                    continue;
                }
                let mut mem = NvmlMemory { total: 0, free: 0, used: 0 };
                if (nv.get_mem)(dev, &mut mem) != 0 {
                    continue;
                }
                let mut name_buf = [0u8; 96];
                let name = if (nv.get_name)(dev, name_buf.as_mut_ptr() as *mut c_char, name_buf.len() as u32) == 0 {
                    let end = name_buf.iter().position(|&b| b == 0).unwrap_or(name_buf.len());
                    String::from_utf8_lossy(&name_buf[..end]).trim().to_string()
                } else {
                    "NVIDIA GPU".to_string()
                };
                let mut util = NvmlUtilization { gpu: 0, memory: 0 };
                let (util_available, util_pct) = if (nv.get_util)(dev, &mut util) == 0 {
                    (true, (util.gpu as f64).clamp(0.0, 100.0))
                } else {
                    (false, 0.0)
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
                out.push(GpuStat {
                    name,
                    vendor: Some("NVIDIA".to_string()),
                    util_available,
                    util_pct,
                    memory_kind: "dedicated".to_string(),
                    vram_used_bytes: mem.used,
                    vram_total_bytes: mem.total,
                    vram_pct: calc_pct(mem.used, mem.total),
                    shared_used_bytes: 0,
                    shared_total_bytes: 0,
                    temp_c,
                    fan_pct,
                    power_watts,
                });
            }
        }
        out
    }

    // --- Persistent PDH query for Disk I/O, CPU Frequency %, and universal per-LUID GPU telemetry ---
    struct PdhQuery {
        query: isize,
        disk_read: isize,
        disk_write: isize,
        cpu_perf: isize,
        cpu_util: isize,
        gpu_eng: isize,
        gpu_mem: isize,
        gpu_shared_mem: isize,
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
            let mut buf: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> = Vec::new();
            let mut ok = false;
            for _ in 0..2 {
                let base_items = (buf_size as usize).div_ceil(item_sz).max(1);
                let pad = (base_items / 4).max(8);
                let cap = base_items.saturating_add(pad);
                buf = vec![std::mem::zeroed(); cap];
                buf_size = (cap * item_sz) as u32;
                count = 0;
                let rc = PdhGetFormattedCounterArrayW(
                    counter,
                    PDH_FMT_DOUBLE,
                    &mut buf_size,
                    &mut count,
                    buf.as_mut_ptr(),
                );
                if rc == ERROR_SUCCESS {
                    ok = true;
                    break;
                }
                if rc != PDH_MORE_DATA || buf_size == 0 {
                    break;
                }
            }
            if !ok {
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
                cpu_util: pdh_add(query, r"\Processor Information(_Total)\% Processor Utility"),
                gpu_eng: pdh_add(query, r"\GPU Engine(*)\Utilization Percentage"),
                gpu_mem: pdh_add(query, r"\GPU Adapter Memory(*)\Dedicated Usage"),
                gpu_shared_mem: pdh_add(query, r"\GPU Adapter Memory(*)\Shared Usage"),
            };
            let _ = PdhCollectQueryData(q.query);
            *guard = Some(q);
        }
    }

    struct PdhSnapshot {
        disk_read_bps: Option<u64>,
        disk_write_bps: Option<u64>,
        cpu_perf_pct: Option<f64>,
        cpu_util_pct: Option<f64>,
        gpu_util_global: Option<f64>,
        gpu_util_by_luid: HashMap<String, f64>,
        gpu_ded_by_luid: HashMap<String, u64>,
        gpu_shared_by_luid: HashMap<String, u64>,
        gpu_ded_max: Option<u64>,
    }

    fn sample_pdh(need_gpu_pdh: bool) -> PdhSnapshot {
        let empty = PdhSnapshot {
            disk_read_bps: None,
            disk_write_bps: None,
            cpu_perf_pct: None,
            cpu_util_pct: None,
            gpu_util_global: None,
            gpu_util_by_luid: HashMap::new(),
            gpu_ded_by_luid: HashMap::new(),
            gpu_shared_by_luid: HashMap::new(),
            gpu_ded_max: None,
        };
        let Ok(guard) = PDH.lock() else {
            return empty;
        };
        let Some(q) = guard.as_ref() else {
            return empty;
        };
        let ok = unsafe { PdhCollectQueryData(q.query) == ERROR_SUCCESS };
        if !ok {
            return empty;
        }
        let disk_read_bps = pdh_read_double(q.disk_read).map(|v| v.round() as u64);
        let disk_write_bps = pdh_read_double(q.disk_write).map(|v| v.round() as u64);
        let cpu_perf_pct = pdh_read_double(q.cpu_perf);
        let cpu_util_pct = pdh_read_double(q.cpu_util);
        let (gpu_util_global, gpu_util_by_luid, gpu_ded_by_luid, gpu_shared_by_luid, gpu_ded_max) =
            if need_gpu_pdh {
                let eng_rows = pdh_read_array(q.gpu_eng);
                let eng_refs: Vec<(&str, f64)> = eng_rows.iter().map(|(s, v)| (s.as_str(), *v)).collect();
                let global = if eng_rows.is_empty() {
                    None
                } else {
                    Some(aggregate_gpu_engine_pct(&eng_refs))
                };
                let by_luid = aggregate_gpu_engine_pct_by_luid(&eng_refs);
                let mem_rows = pdh_read_array(q.gpu_mem);
                let mem_refs: Vec<(&str, f64)> = mem_rows.iter().map(|(s, v)| (s.as_str(), *v)).collect();
                let ded_by_luid = sum_gpu_mem_by_luid(&mem_refs);
                let ded_max = ded_by_luid.values().copied().max().filter(|&v| v > 0);
                let sh_rows = pdh_read_array(q.gpu_shared_mem);
                let sh_refs: Vec<(&str, f64)> = sh_rows.iter().map(|(s, v)| (s.as_str(), *v)).collect();
                let shared_by_luid = sum_gpu_mem_by_luid(&sh_refs);
                (global, by_luid, ded_by_luid, shared_by_luid, ded_max)
            } else {
                (None, HashMap::new(), HashMap::new(), HashMap::new(), None)
            };
        PdhSnapshot {
            disk_read_bps,
            disk_write_bps,
            cpu_perf_pct,
            cpu_util_pct,
            gpu_util_global,
            gpu_util_by_luid,
            gpu_ded_by_luid,
            gpu_shared_by_luid,
            gpu_ded_max,
        }
    }

    fn collect_gpus(adapters: &[DxgiAdapterInfo], mut nvml_gpus: Vec<GpuStat>, pdh: &PdhSnapshot) -> Vec<GpuStat> {
        let mut out = Vec::new();
        if !adapters.is_empty() {
            let nvidia_count = adapters.iter().filter(|a| a.vendor_id == 0x10DE).count();
            for ad in adapters {
                let norm_ad = ad.name.to_ascii_lowercase();
                let nv_idx = nvml_gpus.iter().position(|n| {
                    let norm_n = n.name.to_ascii_lowercase();
                    norm_n == norm_ad || norm_n.contains(&norm_ad) || norm_ad.contains(&norm_n)
                }).or_else(|| {
                    if ad.vendor_id == 0x10DE && nvidia_count == 1 && nvml_gpus.len() == 1 {
                        Some(0)
                    } else {
                        None
                    }
                });
                let shared_used = pdh.gpu_shared_by_luid.get(&ad.luid_tag).copied().unwrap_or(0);
                if let Some(i) = nv_idx {
                    let mut g = nvml_gpus.remove(i);
                    g.shared_used_bytes = shared_used;
                    g.shared_total_bytes = ad.shared_total;
                    if let Some(&ded_used) = pdh.gpu_ded_by_luid.get(&ad.luid_tag) {
                        if ded_used > 0 && (g.vram_total_bytes == 0 || ded_used <= g.vram_total_bytes) {
                            g.vram_used_bytes = ded_used;
                            g.vram_pct = calc_pct(ded_used, g.vram_total_bytes);
                        }
                    }
                    if !g.util_available {
                        if let Some(&u) = pdh.gpu_util_by_luid.get(&ad.luid_tag) {
                            g.util_available = true;
                            g.util_pct = u;
                        }
                    }
                    out.push(g);
                } else {
                    let util_pct = pdh.gpu_util_by_luid.get(&ad.luid_tag).copied().unwrap_or(0.0);
                    let ded_used = pdh.gpu_ded_by_luid.get(&ad.luid_tag).copied().unwrap_or(0);
                    let is_igpu = ad.dedicated_total <= IGPU_THRESHOLD_BYTES && ad.shared_total > 0;
                    let (memory_kind, vram_used_bytes, vram_total_bytes) = if is_igpu {
                        ("shared".to_string(), ded_used.saturating_add(shared_used), ad.dedicated_total.saturating_add(ad.shared_total))
                    } else {
                        ("dedicated".to_string(), ded_used, ad.dedicated_total)
                    };
                    out.push(GpuStat {
                        name: ad.name.clone(),
                        vendor: ad.vendor.clone(),
                        util_available: true,
                        util_pct,
                        memory_kind,
                        vram_used_bytes,
                        vram_total_bytes,
                        vram_pct: calc_pct(vram_used_bytes, vram_total_bytes),
                        shared_used_bytes: shared_used,
                        shared_total_bytes: ad.shared_total,
                        temp_c: None,
                        fan_pct: None,
                        power_watts: None,
                    });
                }
            }
            // Keep any extra NVML GPUs DXGI skipped.
            out.extend(nvml_gpus);
        } else if !nvml_gpus.is_empty() {
            out = nvml_gpus;
        } else if let Some((name, total_vram)) = read_gpu_reg_info() {
            let used_vram = pdh.gpu_ded_max.unwrap_or(0);
            let util_available = pdh.gpu_util_global.is_some();
            let util_pct = pdh.gpu_util_global.unwrap_or(0.0);
            out.push(GpuStat {
                name,
                vendor: None,
                util_available,
                util_pct,
                memory_kind: "dedicated".to_string(),
                vram_used_bytes: used_vram,
                vram_total_bytes: total_vram,
                vram_pct: calc_pct(used_vram, total_vram),
                shared_used_bytes: 0,
                shared_total_bytes: 0,
                temp_c: None,
                fan_pct: None,
                power_watts: None,
            });
        }
        out.sort_by(|a, b| {
            let a_disc = a.memory_kind == "dedicated" && a.vram_total_bytes > IGPU_THRESHOLD_BYTES;
            let b_disc = b.memory_kind == "dedicated" && b.vram_total_bytes > IGPU_THRESHOLD_BYTES;
            b_disc
                .cmp(&a_disc)
                .then_with(|| b.vram_total_bytes.cmp(&a.vram_total_bytes))
                .then_with(|| b.util_pct.partial_cmp(&a.util_pct).unwrap_or(std::cmp::Ordering::Equal))
        });
        out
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

    pub fn collect(include_processes: bool) -> SystemStats {
        ensure_pdh_init();
        let raw_cpu_pct = sample_cpu_pct();
        let (cpu_name, base_mhz) = read_cpu_info();

        let adapters = enumerate_dxgi_adapters();
        let nvml_gpus = sample_nvml_gpus();
        let has_non_nvml = adapters.len() > nvml_gpus.len() || adapters.is_empty() && nvml_gpus.is_empty();
        let pdh = sample_pdh(has_non_nvml || !adapters.is_empty());

        let cpu_pct = select_cpu_pct(pdh.cpu_util_pct, raw_cpu_pct);

        let cpu_freq_mhz = match (base_mhz, pdh.cpu_perf_pct) {
            (Some(base), Some(perf)) if perf > 1.0 => Some(((base as f64) * (perf / 100.0)).round() as u32),
            (Some(base), _) => Some(base),
            _ => None,
        };

        let gpus = collect_gpus(adapters, nvml_gpus, &pdh);
        let gpu = gpus.first().cloned();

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
        let top_processes = if include_processes {
            collect_top_processes(TOP_PROCESS_LIMIT)
        } else {
            Vec::new()
        };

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
            gpus,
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
                if (flags & 0x01) != 0 && (flags & 0x02) == 0 {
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

    #[cfg(target_os = "linux")]
    fn read_linux_gpus() -> Vec<GpuStat> {
        let Ok(entries) = fs::read_dir("/sys/class/drm") else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            if !fname.starts_with("card") || fname.contains('-') {
                continue;
            }
            let dev = entry.path().join("device");
            let busy = fs::read_to_string(dev.join("gpu_busy_percent"))
                .ok()
                .and_then(|s| s.trim().parse::<f64>().ok())
                .map(|v| v.clamp(0.0, 100.0));
            let vram_used = fs::read_to_string(dev.join("mem_info_vram_used"))
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(0);
            let vram_total = fs::read_to_string(dev.join("mem_info_vram_total"))
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(0);
            if busy.is_none() && vram_total == 0 {
                continue;
            }
            let vendor = fs::read_to_string(dev.join("vendor"))
                .ok()
                .and_then(|s| u32::from_str_radix(s.trim().trim_start_matches("0x"), 16).ok())
                .and_then(gpu_vendor_from_id);
            let temp_c = fs::read_dir(dev.join("hwmon"))
                .ok()
                .and_then(|mut it| it.next())
                .and_then(Result::ok)
                .and_then(|hm| fs::read_to_string(hm.path().join("temp1_input")).ok())
                .and_then(|s| s.trim().parse::<f64>().ok())
                .map(|mc| (mc / 100.0).round() / 10.0);
            let label = match &vendor {
                Some(v) => format!("{v} GPU"),
                None => format!("GPU ({fname})"),
            };
            out.push(GpuStat {
                name: label,
                vendor,
                util_available: busy.is_some(),
                util_pct: busy.unwrap_or(0.0),
                memory_kind: if vram_total > 0 { "dedicated" } else { "shared" }.to_string(),
                vram_used_bytes: vram_used,
                vram_total_bytes: vram_total,
                vram_pct: calc_pct(vram_used, vram_total),
                shared_used_bytes: 0,
                shared_total_bytes: 0,
                temp_c,
                fan_pct: None,
                power_watts: None,
            });
        }
        out
    }

    #[cfg(target_os = "android")]
    fn read_android_gpu_sysfs() -> Vec<GpuStat> {
        if let Ok(raw) = fs::read_to_string("/sys/class/kgsl/kgsl-3d0/gpubusy") {
            if let Some(pct) = parse_adreno_gpubusy(&raw) {
                return vec![GpuStat {
                    name: "Android GPU".to_string(),
                    vendor: Some("Qualcomm".to_string()),
                    util_available: true,
                    util_pct: pct,
                    memory_kind: "shared".to_string(),
                    vram_used_bytes: 0,
                    vram_total_bytes: 0,
                    vram_pct: 0.0,
                    shared_used_bytes: 0,
                    shared_total_bytes: 0,
                    temp_c: None,
                    fan_pct: None,
                    power_watts: None,
                }];
            }
        }
        if let Ok(raw) = fs::read_to_string("/sys/class/misc/mali0/device/utilization") {
            if let Ok(v) = raw.trim().parse::<f64>() {
                return vec![GpuStat {
                    name: "Android GPU".to_string(),
                    vendor: Some("ARM".to_string()),
                    util_available: true,
                    util_pct: v.clamp(0.0, 100.0),
                    memory_kind: "shared".to_string(),
                    vram_used_bytes: 0,
                    vram_total_bytes: 0,
                    vram_pct: 0.0,
                    shared_used_bytes: 0,
                    shared_total_bytes: 0,
                    temp_c: None,
                    fan_pct: None,
                    power_watts: None,
                }];
            }
        }
        Vec::new()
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
        let (disk, battery_pct, battery_charging, battery_temp_c, thermal_status, net_rx_bps, net_tx_bps, gpus) = {
            let m = read_android_device_metrics(app);
            let (rx, tx) = match m.net_totals {
                Some((in_b, out_b)) => sample_android_net_bps(in_b, out_b),
                None => (None, None),
            };
            (m.disk, m.battery_pct, m.battery_charging, m.battery_temp_c, m.thermal_status, rx, tx, read_android_gpu_sysfs())
        };
        #[cfg(not(target_os = "android"))]
        let (disk, battery_pct, battery_charging, battery_temp_c, thermal_status, net_rx_bps, net_tx_bps, gpus): (
            Option<DiskStat>,
            Option<u8>,
            Option<bool>,
            Option<f64>,
            Option<String>,
            Option<u64>,
            Option<u64>,
            Vec<GpuStat>,
        ) = {
            let _ = app;
            #[cfg(target_os = "linux")]
            let lg = read_linux_gpus();
            #[cfg(not(target_os = "linux"))]
            let lg = Vec::new();
            (None, None, None, None, None, None, None, lg)
        };

        let gpu = gpus.first().cloned();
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
            gpu,
            gpus,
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
pub async fn system_stats(
    app: tauri::AppHandle,
    force: Option<bool>,
    include_processes: Option<bool>,
    min_interval_ms: Option<u64>,
) -> Result<SystemStats, String> {
    let want_procs = include_processes.unwrap_or(false);
    let coalesce_ms = effective_coalesce_ms(min_interval_ms);
    if force != Some(true) {
        if let Ok(guard) = LAST_SAMPLE.lock() {
            if let Some((at, stats)) = guard.as_ref() {
                let has_procs_if_needed = !want_procs || !stats.top_processes.is_empty();
                if has_procs_if_needed && is_sample_fresh(at.elapsed().as_millis(), coalesce_ms) {
                    return Ok(stats.clone());
                }
            }
        }
    }
    let app_for_emit = app.clone();
    let stats = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        {
            let _ = app;
            return win_sysmon::collect(want_procs);
        }
        #[cfg(any(target_os = "linux", target_os = "android"))]
        {
            let _ = want_procs;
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
                gpus: Vec::new(),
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
    .map_err(|e| e.to_string())?;
    if let Ok(mut guard) = LAST_SAMPLE.lock() {
        *guard = Some((Instant::now(), stats.clone()));
    }
    let _ = app_for_emit.emit("atrium:system-stats", &stats);
    Ok(stats)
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
    fn gpu_luid_helpers_separate_adapters() {
        assert_eq!(gpu_vendor_from_id(0x10DE).as_deref(), Some("NVIDIA"));
        assert_eq!(gpu_vendor_from_id(0x1002).as_deref(), Some("AMD"));
        assert_eq!(gpu_vendor_from_id(0x8086).as_deref(), Some("Intel"));
        assert_eq!(format_luid_tag(0, 0xd002), "luid_0x00000000_0x0000d002");

        let rows = [
            ("pid_1_luid_0x00000000_0x0000d002_phys_0_eng_0_engtype_3D", 12.0),
            ("pid_2_luid_0x00000000_0x0000d002_phys_0_eng_0_engtype_3D", 8.5),
            ("pid_3_luid_0x00000000_0x0000dfed_phys_0_eng_0_engtype_VideoDecode", 44.0),
        ];
        let util = aggregate_gpu_engine_pct_by_luid(&rows);
        assert_eq!(util.get("luid_0x00000000_0x0000d002").copied(), Some(20.5));
        assert_eq!(util.get("luid_0x00000000_0x0000dfed").copied(), Some(44.0));

        let mem = sum_gpu_mem_by_luid(&[
            ("luid_0x00000000_0x0000d002_phys_0", 1024.0),
            ("luid_0x00000000_0x0000dfed_phys_0", 2048.0),
        ]);
        assert_eq!(mem.get("luid_0x00000000_0x0000d002").copied(), Some(1024));
        assert_eq!(mem.get("luid_0x00000000_0x0000dfed").copied(), Some(2048));
        assert_eq!(parse_adreno_gpubusy("12345 100000"), Some(12.3));
        assert_eq!(parse_adreno_gpubusy("0 0"), None);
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

    #[test]
    fn is_sample_fresh_coalesces_within_window() {
        assert!(is_sample_fresh(0, SAMPLE_COALESCE_MS));
        assert!(is_sample_fresh(SAMPLE_COALESCE_MS - 1, SAMPLE_COALESCE_MS));
        assert!(!is_sample_fresh(SAMPLE_COALESCE_MS, SAMPLE_COALESCE_MS));
        assert!(!is_sample_fresh(SAMPLE_COALESCE_MS + 250, SAMPLE_COALESCE_MS));
    }

    #[test]
    fn select_cpu_pct_prefers_pdh_utility_and_clamps() {
        assert_eq!(select_cpu_pct(Some(112.4), 50.0), 100.0);
        assert_eq!(select_cpu_pct(Some(42.36), 50.0), 42.4);
        assert_eq!(select_cpu_pct(Some(-1.0), 50.0), 50.0);
        assert_eq!(select_cpu_pct(Some(f64::NAN), 50.0), 50.0);
        assert_eq!(select_cpu_pct(None, 31.2), 31.2);
    }

    #[test]
    fn effective_coalesce_ms_scales_with_interval() {
        assert_eq!(effective_coalesce_ms(None), SAMPLE_COALESCE_MS);
        assert_eq!(effective_coalesce_ms(Some(1000)), 850);
        assert_eq!(effective_coalesce_ms(Some(2000)), 1700);
        assert_eq!(effective_coalesce_ms(Some(5000)), 4250);
        assert_eq!(effective_coalesce_ms(Some(10000)), 8500);
    }

    #[cfg(windows)]
    #[test]
    fn live_windows_collect_reports_hardware_metrics() {
        let _first = win_sysmon::collect(false);
        std::thread::sleep(std::time::Duration::from_millis(150));
        let s = win_sysmon::collect(true);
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
        for (idx, g) in s.gpus.iter().enumerate() {
            println!(
                "GPU[{idx}]: {} ({:?}) | avail={} {:.1}% | {} {:.1}/{:.1} GB ({:.1}%) | temp={:?}C fan={:?}% power={:?}W",
                g.name,
                g.vendor,
                g.util_available,
                g.util_pct,
                g.memory_kind,
                g.vram_used_bytes as f64 / 1024.0_f64.powi(3),
                g.vram_total_bytes as f64 / 1024.0_f64.powi(3),
                g.vram_pct,
                g.temp_c,
                g.fan_pct,
                g.power_watts
            );
        }
        println!(
            "RAM: {:.2}/{:.2} GB ({:.1}%) | Commit: {:.2}/{:.2} GB",
            s.mem_used_bytes as f64 / 1024.0_f64.powi(3),
            s.mem_total_bytes as f64 / 1024.0_f64.powi(3),
            s.mem_pct,
            s.commit_used_bytes as f64 / 1024.0_f64.powi(3),
            s.commit_total_bytes as f64 / 1024.0_f64.powi(3)
        );
    }
}

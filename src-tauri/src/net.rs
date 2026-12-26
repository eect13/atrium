//! Native HTTP fetch (SSRF-hardened, streaming byte cap, shared client) and safe external URL opener.
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Longest Retry-After honoured (15 min).
pub const RETRY_AFTER_CAP: u64 = 15 * 60;
const DEFAULT_MAX_BYTES: usize = 1_500_000;
const HARD_MAX_BYTES: usize = 10_000_000;
const DEFAULT_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

/// RFC 9110 §10.2.3: delay-seconds or IMF-fixdate ("Wed, 21 Oct 2026 07:28:00 GMT") → seconds, capped.
pub fn retry_after_secs(raw: &str, now_unix: u64) -> Option<u64> {
    let v = raw.trim();
    if v.is_empty() {
        return None;
    }
    if v.chars().all(|c| c.is_ascii_digit()) {
        return v.parse::<u64>().ok().map(|n| n.min(RETRY_AFTER_CAP));
    }
    let at = imf_fixdate_unix(v)?;
    Some(at.saturating_sub(now_unix).min(RETRY_AFTER_CAP))
}

pub fn imf_fixdate_unix(v: &str) -> Option<u64> {
    let p: Vec<&str> = v.split_whitespace().collect();
    if p.len() != 6 || p[5] != "GMT" {
        return None;
    }
    let day: i64 = p[1].parse().ok()?;
    let month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        .iter()
        .position(|m| *m == p[2])? as i64
        + 1;
    let year: i64 = p[3].parse().ok()?;
    let t: Vec<i64> = p[4].split(':').map(|x| x.parse().ok()).collect::<Option<Vec<i64>>>()?;
    if t.len() != 3 || !(1..=31).contains(&day) {
        return None;
    }
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let secs = days * 86_400 + t[0] * 3_600 + t[1] * 60 + t[2];
    u64::try_from(secs).ok()
}

fn is_blocked_v4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 100 && (64..=127).contains(&b))
        || ip.is_multicast()
        || ip.is_broadcast()
}

fn is_blocked_v6(ip: Ipv6Addr) -> bool {
    if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() {
        return true;
    }
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_blocked_v4(v4);
    }
    let seg0 = ip.segments()[0];
    // fc00::/7 (ULA) and fe80::/10 (link-local)
    (seg0 & 0xfe00) == 0xfc00 || (seg0 & 0xffc0) == 0xfe80
}

fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_blocked_v4(v4),
        IpAddr::V6(v6) => is_blocked_v6(v6),
    }
}

pub fn blocked_url(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return true;
    };
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return true;
    }
    let Some(host) = parsed.host_str() else {
        return true;
    };
    let h = host
        .trim_matches(|c| c == '[' || c == ']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if h.is_empty()
        || h == "localhost"
        || h.ends_with(".localhost")
        || h.ends_with(".local")
        || h.ends_with(".internal")
        || h == "metadata.google.internal"
    {
        return true;
    }
    if let Ok(ip) = h.parse::<IpAddr>() {
        return is_blocked_ip(ip);
    }
    false
}

/// DNS-rebinding guard: resolves hostnames and rejects any answer pointing at private/loopback/link-local space.
async fn resolve_is_blocked(url: &str) -> bool {
    if blocked_url(url) {
        return true;
    }
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return true;
    };
    let Some(host) = parsed.host_str() else {
        return true;
    };
    let h = host
        .trim_matches(|c| c == '[' || c == ']')
        .trim_end_matches('.');
    if let Ok(ip) = h.parse::<IpAddr>() {
        return is_blocked_ip(ip);
    }
    let port = parsed.port_or_known_default().unwrap_or(80);
    if let Ok(addrs) = tauri::async_runtime::spawn_blocking({
        let target = format!("{h}:{port}");
        move || std::net::ToSocketAddrs::to_socket_addrs(&target).ok()
    })
    .await
    {
        if let Some(iter) = addrs {
            for addr in iter {
                if is_blocked_ip(addr.ip()) {
                    return true;
                }
            }
        }
    }
    false
}

fn shared_client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            let policy = reqwest::redirect::Policy::custom(|attempt| {
                if attempt.previous().len() >= 6 {
                    return attempt.error("too many redirects");
                }
                if blocked_url(attempt.url().as_str()) {
                    return attempt.error("redirect to blocked address");
                }
                attempt.follow()
            });
            reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .redirect(policy)
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| e.clone())
}

fn safe_header_value(s: &str, max_len: usize) -> Option<&str> {
    let t = s.trim();
    if t.is_empty() || t.len() > max_len {
        return None;
    }
    if t.chars().all(|c| c.is_ascii_graphic() || c == ' ') {
        Some(t)
    } else {
        None
    }
}

#[tauri::command]
pub async fn fetch_text(
    url: String,
    ua: Option<String>,
    headers: Option<HashMap<String, String>>,
    max_bytes: Option<usize>,
) -> Result<String, String> {
    if resolve_is_blocked(&url).await {
        return Err("That address is not allowed".into());
    }
    let client = shared_client()?;
    let agent = ua
        .as_deref()
        .and_then(|s| safe_header_value(s, 200))
        .unwrap_or(DEFAULT_UA);
    let mut req = client.get(&url).header(reqwest::header::USER_AGENT, agent);

    if let Some(hdrs) = headers {
        for (k, v) in hdrs {
            let kl = k.to_ascii_lowercase();
            let allowed = matches!(kl.as_str(), "accept" | "api-user-agent" | "if-none-match");
            if allowed {
                if let Some(sv) = safe_header_value(&v, 256) {
                    req = req.header(kl.as_str(), sv);
                }
            }
        }
    }

    let mut res = req.send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let retry = res
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| retry_after_secs(v, now));
        return Err(match retry {
            Some(s) => format!("HTTP {}; retry-after={}", res.status().as_u16(), s),
            None => format!("HTTP {}", res.status().as_u16()),
        });
    }

    let limit = max_bytes.unwrap_or(DEFAULT_MAX_BYTES).clamp(64_000, HARD_MAX_BYTES);
    if let Some(cl) = res.content_length() {
        if cl as usize > limit {
            return Err("Response too large".into());
        }
    }
    let mut buf = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        if buf.len().saturating_add(chunk.len()) > limit {
            return Err("Response too large".into());
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

/// Safe cross-platform external URL opener (no `cmd.exe` shell on Windows, native Intent on Android).
pub fn open_url_inner(app: &tauri::AppHandle, url: &str) -> Result<(), String> {
    if blocked_url(url) {
        return Err("That address is not allowed".into());
    }
    #[cfg(target_os = "windows")]
    {
        let _ = app;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let op: Vec<u16> = "open\0".encode_utf16().collect();
        let target: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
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
            return Err("Could not open link in browser".into());
        }
        return Ok(());
    }
    #[cfg(target_os = "android")]
    {
        use jni::objects::JValue;
        use tauri::Manager;
        let win = app.get_webview_window("main").ok_or("no main window")?;
        let target = url.to_string();
        let (tx, rx) = std::sync::mpsc::channel();
        win.with_webview(move |wv| {
            wv.jni_handle().exec(move |env, activity, _webview| {
                let r: Result<(), String> = (|| {
                    let action = env
                        .new_string("android.intent.action.VIEW")
                        .map_err(|e| e.to_string())?;
                    let uri_str = env.new_string(&target).map_err(|e| e.to_string())?;
                    let uri = env
                        .call_static_method(
                            "android/net/Uri",
                            "parse",
                            "(Ljava/lang/String;)Landroid/net/Uri;",
                            &[JValue::Object(&uri_str)],
                        )
                        .and_then(|v| v.l())
                        .map_err(|e| e.to_string())?;
                    let intent = env
                        .new_object(
                            "android/content/Intent",
                            "(Ljava/lang/String;Landroid/net/Uri;)V",
                            &[JValue::Object(&action), JValue::Object(&uri)],
                        )
                        .map_err(|e| e.to_string())?;
                    // FLAG_ACTIVITY_NEW_TASK (0x10000000)
                    env.call_method(
                        &intent,
                        "addFlags",
                        "(I)Landroid/content/Intent;",
                        &[JValue::Int(0x1000_0000)],
                    )
                    .map_err(|e| e.to_string())?;
                    env.call_method(
                        activity,
                        "startActivity",
                        "(Landroid/content/Intent;)V",
                        &[JValue::Object(&intent)],
                    )
                    .map_err(|e| e.to_string())?;
                    Ok(())
                })();
                if env.exception_check().unwrap_or(false) {
                    let _ = env.exception_clear();
                }
                let _ = tx.send(r);
            });
        })
        .map_err(|e| e.to_string())?;
        return rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "browser launch timeout".to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        let _ = app;
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos"), not(target_os = "android")))]
    {
        let _ = app;
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[allow(unreachable_code)]
    {
        let _ = (app, url);
        Err("Open URL is not supported on this platform".into())
    }
}

#[tauri::command]
pub fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    open_url_inner(&app, &url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seconds_date_and_cap() {
        assert_eq!(retry_after_secs("120", 0), Some(120));
        assert_eq!(retry_after_secs("99999", 0), Some(RETRY_AFTER_CAP));
        assert_eq!(imf_fixdate_unix("Sun, 06 Nov 1994 08:49:37 GMT"), Some(784_111_777));
        assert_eq!(retry_after_secs("Sun, 06 Nov 1994 08:50:07 GMT", 784_111_777), Some(30));
        assert_eq!(retry_after_secs("Sun, 06 Nov 1994 08:49:37 GMT", 784_200_000), Some(0));
        assert_eq!(retry_after_secs("Sun, 06 Nov 1994 10:49:37 GMT", 784_111_777), Some(RETRY_AFTER_CAP));
        assert_eq!(retry_after_secs("soon", 0), None);
    }

    #[test]
    fn blocked_url_blocks_ssrf_variants() {
        assert!(blocked_url("http://localhost/test"));
        assert!(blocked_url("http://localhost./test"));
        assert!(blocked_url("http://foo.localhost/test"));
        assert!(blocked_url("http://127.0.0.1:8080/"));
        assert!(blocked_url("http://[::1]/"));
        assert!(blocked_url("http://[::ffff:127.0.0.1]/"));
        assert!(blocked_url("http://169.254.169.254/latest/meta-data/"));
        assert!(blocked_url("http://10.0.0.1/"));
        assert!(blocked_url("http://192.168.1.1/"));
        assert!(blocked_url("http://172.16.0.1/"));
        assert!(blocked_url("http://100.64.0.1/"));
        assert!(blocked_url("file:///C:/Windows/win.ini"));
        assert!(blocked_url("javascript:alert(1)"));
        assert!(!blocked_url("https://example.com/news?a=1&b=2"));
        assert!(!blocked_url("https://accounts.google.com/o/oauth2/v2/auth?a=1&b=2"));
    }

    #[test]
    fn is_blocked_ip_checks_v4_and_v6_ranges() {
        assert!(is_blocked_ip("127.0.0.1".parse().unwrap()));
        assert!(is_blocked_ip("10.0.0.5".parse().unwrap()));
        assert!(is_blocked_ip("169.254.169.254".parse().unwrap()));
        assert!(is_blocked_ip("192.168.1.1".parse().unwrap()));
        assert!(is_blocked_ip("::1".parse().unwrap()));
        assert!(is_blocked_ip("::ffff:127.0.0.1".parse().unwrap()));
        assert!(is_blocked_ip("fc00::1".parse().unwrap()));
        assert!(is_blocked_ip("fe80::1".parse().unwrap()));
        assert!(!is_blocked_ip("1.1.1.1".parse().unwrap()));
        assert!(!is_blocked_ip("2606:4700:4700::1111".parse().unwrap()));
    }
}

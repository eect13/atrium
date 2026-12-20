//! Pure native local-only Google Calendar OAuth 2.0 PKCE + direct Calendar v3 proxy.
//! Zero backend server, zero Postgres, zero 6-char hand-off code.
//! Refresh & access tokens stay strictly inside Rust; at rest the refresh token is sealed
//! with Windows DPAPI (Windows) or AndroidKeyStore AES-256-GCM (Android).
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::Manager;

const GOOGLE_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL: &str = "https://www.googleapis.com/oauth2/v3/userinfo";
const GOOGLE_CAL_API: &str = "https://www.googleapis.com/calendar/v3";
const GCAL_SCOPES: &str = "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly";

const BIN: &str = "calendar-session.bin";
const LEGACY: &str = "calendar-session.secret";
const AKS_MAGIC: &[u8] = b"\0AKS1";

#[cfg(windows)]
const CAL_ENTROPY: &[u8] = b"atrium-calendar-session-v1";

static IO_LOCK: Mutex<()> = Mutex::new(());
static ACCESS_CACHE: OnceLock<Mutex<Option<CachedAccess>>> = OnceLock::new();
static OAUTH_CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Clone)]
struct CachedAccess {
    token: String,
    expires_at: Instant,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CalendarSecret {
    pub refresh_token: String,
    pub email: String,
    pub scopes: String,
    pub client_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_secret: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum OpenError {
    Corrupt,
    Transient(String),
}

pub trait Sealer {
    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, String>;
    fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, OpenError>;
    fn is_sealed(&self, _b: &[u8]) -> bool {
        true
    }
}

#[cfg(windows)]
mod dpapi {
    use windows_sys::Win32::Foundation::{LocalFree, HLOCAL};
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    fn blob(b: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: b.len() as u32,
            pbData: b.as_ptr() as *mut u8,
        }
    }

    unsafe fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as HLOCAL);
        v
    }

    pub fn protect(plain: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(plain);
        let ent = blob(entropy);
        let mut out = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &input,
                std::ptr::null(),
                &ent,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            return Err("CryptProtectData failed".into());
        }
        Ok(unsafe { take(out) })
    }

    pub fn unprotect(sealed: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(sealed);
        let ent = blob(entropy);
        let mut out = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: std::ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                &ent,
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            return Err("CryptUnprotectData failed".into());
        }
        Ok(unsafe { take(out) })
    }
}

#[cfg(windows)]
struct Dpapi;
#[cfg(windows)]
impl Sealer for Dpapi {
    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, String> {
        dpapi::protect(plain, CAL_ENTROPY)
    }
    fn open(&self, b: &[u8]) -> Result<Vec<u8>, OpenError> {
        dpapi::unprotect(b, CAL_ENTROPY).map_err(|_| OpenError::Corrupt)
    }
}

#[allow(dead_code)]
struct Plain;
impl Sealer for Plain {
    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, String> {
        Ok(plain.to_vec())
    }
    fn open(&self, b: &[u8]) -> Result<Vec<u8>, OpenError> {
        Ok(b.to_vec())
    }
}

#[allow(dead_code)]
fn aks_pack(iv: &[u8], ct: &[u8]) -> Result<Vec<u8>, String> {
    if iv.is_empty() || iv.len() > 32 || ct.len() < 16 {
        return Err("bad keystore output".into());
    }
    let mut out = Vec::with_capacity(AKS_MAGIC.len() + 1 + iv.len() + ct.len());
    out.extend_from_slice(AKS_MAGIC);
    out.push(iv.len() as u8);
    out.extend_from_slice(iv);
    out.extend_from_slice(ct);
    Ok(out)
}

#[allow(dead_code)]
fn aks_unpack(b: &[u8]) -> Option<(&[u8], &[u8])> {
    let rest = b.strip_prefix(AKS_MAGIC)?;
    let (&n, rest) = rest.split_first()?;
    let n = n as usize;
    if n == 0 || n > 32 || rest.len() < n + 16 {
        return None;
    }
    Some(rest.split_at(n))
}

#[cfg(target_os = "android")]
mod keystore {
    use super::{aks_pack, aks_unpack, OpenError, Sealer};
    use jni::objects::{JByteArray, JObject, JValue};
    use jni::JNIEnv;
    use std::time::Duration;
    use tauri::Manager;

    const ALIAS: &str = "atrium-calendar-session-v1";
    const ENCRYPT: i32 = 1;
    const DECRYPT: i32 = 2;
    const PURPOSES: i32 = 3;

    pub struct Keystore(pub tauri::AppHandle);

    fn err(e: jni::errors::Error) -> String {
        e.to_string()
    }

    fn run<T: Send + 'static>(
        app: &tauri::AppHandle,
        f: impl FnOnce(&mut JNIEnv) -> Result<T, OpenError> + Send + 'static,
    ) -> Result<T, OpenError> {
        let win = app
            .get_webview_window("main")
            .ok_or_else(|| OpenError::Transient("no main window".into()))?;
        let (tx, rx) = std::sync::mpsc::channel();
        win.with_webview(move |wv| {
            wv.jni_handle().exec(move |env, _activity, _webview| {
                let r = f(env);
                if env.exception_check().unwrap_or(false) {
                    let _ = env.exception_clear();
                }
                let _ = tx.send(r);
            });
        })
        .map_err(|e| OpenError::Transient(e.to_string()))?;
        rx.recv_timeout(Duration::from_secs(5))
            .map_err(|_| OpenError::Transient("keystore timeout".into()))?
    }

    fn strings<'a>(env: &mut JNIEnv<'a>, v: &str) -> Result<JObject<'a>, String> {
        let s = env.new_string(v).map_err(err)?;
        Ok(env.new_object_array(1, "java/lang/String", &s).map_err(err)?.into())
    }

    fn key<'a>(env: &mut JNIEnv<'a>) -> Result<JObject<'a>, String> {
        let provider = env.new_string("AndroidKeyStore").map_err(err)?;
        let ks = env
            .call_static_method(
                "java/security/KeyStore",
                "getInstance",
                "(Ljava/lang/String;)Ljava/security/KeyStore;",
                &[JValue::Object(&provider)],
            )
            .and_then(|v| v.l())
            .map_err(err)?;
        env.call_method(
            &ks,
            "load",
            "(Ljava/security/KeyStore$LoadStoreParameter;)V",
            &[JValue::Object(&JObject::null())],
        )
        .map_err(err)?;
        let alias = env.new_string(ALIAS).map_err(err)?;
        let has = env
            .call_method(&ks, "containsAlias", "(Ljava/lang/String;)Z", &[JValue::Object(&alias)])
            .and_then(|v| v.z())
            .map_err(err)?;
        if !has {
            let aes = env.new_string("AES").map_err(err)?;
            let kg = env
                .call_static_method(
                    "javax/crypto/KeyGenerator",
                    "getInstance",
                    "(Ljava/lang/String;Ljava/lang/String;)Ljavax/crypto/KeyGenerator;",
                    &[JValue::Object(&aes), JValue::Object(&provider)],
                )
                .and_then(|v| v.l())
                .map_err(err)?;
            const B: &str = "android/security/keystore/KeyGenParameterSpec$Builder";
            const RB: &str = "Landroid/security/keystore/KeyGenParameterSpec$Builder;";
            let b = env
                .new_object(B, "(Ljava/lang/String;I)V", &[JValue::Object(&alias), JValue::Int(PURPOSES)])
                .map_err(err)?;
            let gcm = strings(env, "GCM")?;
            env.call_method(&b, "setBlockModes", &format!("([Ljava/lang/String;){RB}"), &[JValue::Object(&gcm)])
                .map_err(err)?;
            let pad = strings(env, "NoPadding")?;
            env.call_method(
                &b,
                "setEncryptionPaddings",
                &format!("([Ljava/lang/String;){RB}"),
                &[JValue::Object(&pad)],
            )
            .map_err(err)?;
            env.call_method(&b, "setKeySize", &format!("(I){RB}"), &[JValue::Int(256)])
                .map_err(err)?;
            let spec = env
                .call_method(&b, "build", "()Landroid/security/keystore/KeyGenParameterSpec;", &[])
                .and_then(|v| v.l())
                .map_err(err)?;
            env.call_method(&kg, "init", "(Ljava/security/spec/AlgorithmParameterSpec;)V", &[JValue::Object(&spec)])
                .map_err(err)?;
            env.call_method(&kg, "generateKey", "()Ljavax/crypto/SecretKey;", &[])
                .map_err(err)?;
        }
        let k = env
            .call_method(
                &ks,
                "getKey",
                "(Ljava/lang/String;[C)Ljava/security/Key;",
                &[JValue::Object(&alias), JValue::Object(&JObject::null())],
            )
            .and_then(|v| v.l())
            .map_err(err)?;
        if k.is_null() {
            return Err("keystore key missing".into());
        }
        Ok(k)
    }

    fn cipher<'a>(env: &mut JNIEnv<'a>) -> Result<JObject<'a>, String> {
        let t = env.new_string("AES/GCM/NoPadding").map_err(err)?;
        env.call_static_method(
            "javax/crypto/Cipher",
            "getInstance",
            "(Ljava/lang/String;)Ljavax/crypto/Cipher;",
            &[JValue::Object(&t)],
        )
        .and_then(|v| v.l())
        .map_err(err)
    }

    fn bytes(env: &mut JNIEnv, o: JObject) -> Result<Vec<u8>, String> {
        env.convert_byte_array(JByteArray::from(o)).map_err(err)
    }

    pub fn seal_in(env: &mut JNIEnv, plain: &[u8]) -> Result<Vec<u8>, String> {
        let k = key(env)?;
        let c = cipher(env)?;
        env.call_method(&c, "init", "(ILjava/security/Key;)V", &[JValue::Int(ENCRYPT), JValue::Object(&k)])
            .map_err(err)?;
        let input = env.byte_array_from_slice(plain).map_err(err)?;
        let ct = env
            .call_method(&c, "doFinal", "([B)[B", &[JValue::Object(&input)])
            .and_then(|v| v.l())
            .map_err(err)?;
        let iv = env.call_method(&c, "getIV", "()[B", &[]).and_then(|v| v.l()).map_err(err)?;
        let (iv, ct) = (bytes(env, iv)?, bytes(env, ct)?);
        aks_pack(&iv, &ct)
    }

    pub fn open_in(env: &mut JNIEnv, sealed: &[u8]) -> Result<Vec<u8>, OpenError> {
        let (iv, ct) = aks_unpack(sealed).ok_or(OpenError::Corrupt)?;
        let k = key(env).map_err(OpenError::Transient)?;
        let c = cipher(env).map_err(OpenError::Transient)?;
        let iv = env.byte_array_from_slice(iv).map_err(|e| OpenError::Transient(err(e)))?;
        let spec = env
            .new_object("javax/crypto/spec/GCMParameterSpec", "(I[B)V", &[JValue::Int(128), JValue::Object(&iv)])
            .map_err(|e| OpenError::Transient(err(e)))?;
        env.call_method(
            &c,
            "init",
            "(ILjava/security/Key;Ljava/security/spec/AlgorithmParameterSpec;)V",
            &[JValue::Int(DECRYPT), JValue::Object(&k), JValue::Object(&spec)],
        )
        .map_err(|_| OpenError::Corrupt)?;
        let input = env.byte_array_from_slice(ct).map_err(|e| OpenError::Transient(err(e)))?;
        let pt = env
            .call_method(&c, "doFinal", "([B)[B", &[JValue::Object(&input)])
            .and_then(|v| v.l())
            .map_err(|_| OpenError::Corrupt)?;
        bytes(env, pt).map_err(|_| OpenError::Corrupt)
    }

    impl Sealer for Keystore {
        fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, String> {
            let p = plain.to_vec();
            run(&self.0, move |env| seal_in(env, &p).map_err(OpenError::Transient)).map_err(|e| match e {
                OpenError::Transient(m) => m,
                OpenError::Corrupt => "seal failed".into(),
            })
        }
        fn open(&self, b: &[u8]) -> Result<Vec<u8>, OpenError> {
            let s = b.to_vec();
            run(&self.0, move |env| open_in(env, &s))
        }
        fn is_sealed(&self, b: &[u8]) -> bool {
            b.starts_with(super::AKS_MAGIC)
        }
    }
}

#[cfg(windows)]
fn sealer(_app: &tauri::AppHandle) -> Box<dyn Sealer> {
    Box::new(Dpapi)
}
#[cfg(target_os = "android")]
fn sealer(app: &tauri::AppHandle) -> Box<dyn Sealer> {
    Box::new(keystore::Keystore(app.clone()))
}
#[cfg(not(any(windows, target_os = "android")))]
fn sealer(_app: &tauri::AppHandle) -> Box<dyn Sealer> {
    Box::new(Plain)
}

fn cal_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn store_write_secret(dir: &Path, secret: &CalendarSecret, s: &dyn Sealer) -> Result<(), String> {
    if secret.refresh_token.trim().is_empty() || secret.client_id.trim().is_empty() {
        return Err("invalid calendar secret".into());
    }
    let json = serde_json::to_vec(secret).map_err(|e| e.to_string())?;
    let sealed = s.seal(&json)?;
    let _g = IO_LOCK.lock().map_err(|_| "calendar lock poisoned".to_string())?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let p = dir.join(BIN);
    let tmp = dir.join("calendar-session.tmp");
    {
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        f.write_all(&sealed).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    crate::state_file::retry_busy(
        || std::fs::rename(&tmp, &p),
        |ms| std::thread::sleep(Duration::from_millis(ms)),
    )?;
    Ok(())
}

pub fn store_read_secret(dir: &Path, s: &dyn Sealer) -> Result<Option<CalendarSecret>, OpenError> {
    let _g = IO_LOCK
        .lock()
        .map_err(|_| OpenError::Transient("calendar lock poisoned".into()))?;
    let raw = match std::fs::read(dir.join(BIN)) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(OpenError::Transient(e.to_string())),
    };
    if !s.is_sealed(&raw) {
        return Ok(None);
    }
    let plain = s.open(&raw)?;
    let parsed: CalendarSecret = serde_json::from_slice(&plain).map_err(|_| OpenError::Corrupt)?;
    if parsed.refresh_token.trim().is_empty() || parsed.client_id.trim().is_empty() {
        return Err(OpenError::Corrupt);
    }
    Ok(Some(parsed))
}

pub fn store_clear_secret(dir: &Path) -> Result<(), String> {
    let _g = IO_LOCK.lock().map_err(|_| "calendar lock poisoned".to_string())?;
    for name in [BIN, LEGACY, "calendar-session.tmp"] {
        match std::fs::remove_file(dir.join(name)) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(())
}

fn cache_slot() -> &'static Mutex<Option<CachedAccess>> {
    ACCESS_CACHE.get_or_init(|| Mutex::new(None))
}

fn clear_access_cache() {
    if let Ok(mut g) = cache_slot().lock() {
        *g = None;
    }
}

fn read_cached_access() -> Option<String> {
    let g = cache_slot().lock().ok()?;
    let c = g.as_ref()?;
    if c.expires_at > Instant::now() + Duration::from_secs(90) {
        Some(c.token.clone())
    } else {
        None
    }
}

fn write_cached_access(token: String, expires_in_secs: u64) {
    if let Ok(mut g) = cache_slot().lock() {
        *g = Some(CachedAccess {
            token,
            expires_at: Instant::now() + Duration::from_secs(expires_in_secs.clamp(60, 7200)),
        });
    }
}

fn gcal_client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| e.clone())
}

fn random_b64url(len_bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; len_bytes];
    getrandom::getrandom(&mut buf).map_err(|e| e.to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(buf))
}

fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

fn default_client_id() -> Option<String> {
    option_env!("VITE_GOOGLE_CLIENT_ID")
        .or(option_env!("ATRIUM_GOOGLE_CLIENT_ID"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn default_client_secret() -> Option<String> {
    option_env!("ATRIUM_GOOGLE_CLIENT_SECRET")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn parse_oauth_json_str(raw: &str) -> Option<(String, Option<String>)> {
    let val: serde_json::Value = serde_json::from_str(raw).ok()?;
    let root = val
        .get("installed")
        .filter(|v| v.is_object())
        .or_else(|| val.get("web").filter(|v| v.is_object()))
        .unwrap_or(&val);
    let cid = root.get("client_id")?.as_str()?.trim().to_string();
    if !cid.to_ascii_lowercase().ends_with(".apps.googleusercontent.com") {
        return None;
    }
    let csec = root
        .get("client_secret")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    Some((cid, csec))
}

fn find_local_oauth_json(app: &tauri::AppHandle, include_downloads: bool) -> Option<(String, String, Option<String>)> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(d) = cal_dir(app) {
        dirs.push(d);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.to_path_buf());
        }
    }
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let h = PathBuf::from(home);
        dirs.push(h.join(".atrium"));
        if include_downloads {
            dirs.push(h.join("Downloads"));
        }
    }
    let mut best: Option<(SystemTime, String, String, Option<String>)> = None;
    for dir in dirs {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
            let low = name.to_ascii_lowercase();
            if !(low == "google-oauth.json" || (low.starts_with("client_secret") && low.ends_with(".json"))) {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if meta.len() > 65_536 {
                continue;
            }
            let Ok(raw) = std::fs::read_to_string(&path) else { continue };
            let Some((cid, csec)) = parse_oauth_json_str(&raw) else { continue };
            let mtime = meta.modified().unwrap_or(UNIX_EPOCH);
            if best.as_ref().map(|b| mtime > b.0).unwrap_or(true) {
                best = Some((mtime, name.to_string(), cid, csec));
            }
        }
    }
    best.map(|(_, name, cid, csec)| (name, cid, csec))
}

fn has_write_scope(scopes: &str) -> bool {
    scopes.split_whitespace().any(|s| {
        s == "https://www.googleapis.com/auth/calendar.events"
            || s == "https://www.googleapis.com/auth/calendar"
    })
}

fn html_page(title: &str, body: &str) -> String {
    let html = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>{title}</title>\
         <style>body{{font-family:system-ui,-apple-system,sans-serif;background:#0c0c0d;color:#f3f1ec;\
         display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center}}\
         .card{{max-width:420px;padding:28px;border-radius:14px;border:1px solid #2b2a27;background:#161513}}\
         h1{{font-size:18px;margin:0 0 8px}}p{{font-size:14px;color:#b8b3a8;margin:0;line-height:1.5}}</style></head>\
         <body><div class=\"card\"><h1>{title}</h1><p>{body}</p></div></body></html>"
    );
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    )
}

/// Wait up to 3 minutes for the single OAuth loopback redirect on `listener`.
fn wait_for_loopback_code(listener: TcpListener, expected_state: &str) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(180);
    while Instant::now() < deadline {
        if OAUTH_CANCEL.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                let target = first_line.split_whitespace().nth(1).unwrap_or("/");
                if !target.starts_with("/callback") {
                    let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    continue;
                }
                let full = format!("http://127.0.0.1{target}");
                let parsed = url::Url::parse(&full).map_err(|e| e.to_string())?;
                let params: std::collections::HashMap<String, String> =
                    parsed.query_pairs().into_owned().collect();

                if let Some(err) = params.get("error") {
                    let msg = if err == "access_denied" {
                        "Sign-in was cancelled in Google. You can close this tab."
                    } else {
                        "Google sign-in could not complete. You can close this tab and try again in Atrium."
                    };
                    let _ = stream.write_all(html_page("Atrium — Sign-in not completed", msg).as_bytes());
                    return Err(format!("oauth_{err}"));
                }
                let got_state = params.get("state").map(|s| s.as_str()).unwrap_or("");
                if got_state != expected_state {
                    let _ = stream.write_all(
                        html_page("Atrium — Invalid sign-in state", "State mismatch. Close this tab and retry in Atrium.")
                            .as_bytes(),
                    );
                    return Err("state_mismatch".into());
                }
                let Some(code) = params.get("code").cloned().filter(|c| !c.is_empty()) else {
                    let _ = stream.write_all(
                        html_page("Atrium — Missing code", "No authorization code returned. Close this tab and retry.")
                            .as_bytes(),
                    );
                    return Err("missing_code".into());
                };
                let _ = stream.write_all(
                    html_page(
                        "Connected to Atrium",
                        "Google Calendar is now linked. You can close this tab and return to Atrium.",
                    )
                    .as_bytes(),
                );
                return Ok(code);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(120));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("timeout".into())
}

async fn exchange_token(form: &[(&str, &str)]) -> Result<(u16, serde_json::Value), String> {
    let client = gcal_client()?;
    let res = client
        .post(GOOGLE_TOKEN_URL)
        .form(form)
        .send()
        .await
        .map_err(|_| "offline".to_string())?;
    let status = res.status().as_u16();
    let text = res.text().await.unwrap_or_default();
    let json = serde_json::from_str(&text).unwrap_or(serde_json::Value::Null);
    Ok((status, json))
}

async fn fetch_user_email(access_token: &str) -> Option<String> {
    let client = gcal_client().ok()?;
    let res = client
        .get(GOOGLE_USERINFO_URL)
        .bearer_auth(access_token)
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let text = res.text().await.ok()?;
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    v.get("email").and_then(|e| e.as_str()).map(|s| s.to_string())
}

async fn refresh_access_token(app: &tauri::AppHandle) -> Result<(String, CalendarSecret), String> {
    let app_clone = app.clone();
    let secret = tauri::async_runtime::spawn_blocking(move || {
        let dir = cal_dir(&app_clone).map_err(OpenError::Transient)?;
        store_read_secret(&dir, sealer(&app_clone).as_ref())
    })
    .await
    .map_err(|e| format!("transient: {e}"))?
    .map_err(|e| match e {
        OpenError::Transient(m) => format!("transient: {m}"),
        OpenError::Corrupt => "disconnected".to_string(),
    })?;

    let Some(mut secret) = secret else {
        return Err("disconnected".into());
    };

    if let Some(tok) = read_cached_access() {
        return Ok((tok, secret));
    }

    let mut form: Vec<(&str, &str)> = vec![
        ("grant_type", "refresh_token"),
        ("refresh_token", &secret.refresh_token),
        ("client_id", &secret.client_id),
    ];
    let cs = secret.client_secret.clone().or_else(default_client_secret);
    if let Some(ref s) = cs {
        if !s.is_empty() {
            form.push(("client_secret", s.as_str()));
        }
    }

    let (status, body) = exchange_token(&form).await.map_err(|e| format!("transient: {e}"))?;
    if status == 200 {
        let access = body
            .get("access_token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "transient: missing access_token".to_string())?
            .to_string();
        let expires_in = body.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(3500);
        if let Some(new_scope) = body.get("scope").and_then(|v| v.as_str()) {
            if !new_scope.is_empty() && new_scope != secret.scopes {
                secret.scopes = new_scope.to_string();
                let a2 = app.clone();
                let s2 = secret.clone();
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    if let Ok(d) = cal_dir(&a2) {
                        let _ = store_write_secret(&d, &s2, sealer(&a2).as_ref());
                    }
                })
                .await;
            }
        }
        write_cached_access(access.clone(), expires_in);
        return Ok((access, secret));
    }

    let err_code = body.get("error").and_then(|v| v.as_str()).unwrap_or("");
    if err_code == "invalid_grant" || status == 400 || status == 401 {
        clear_access_cache();
        return Err("expired".into());
    }
    Err(format!("transient: HTTP {status}"))
}

#[tauri::command]
pub fn cal_oauth_cancel() {
    OAUTH_CANCEL.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn cal_oauth_start(
    app: tauri::AppHandle,
    client_id: Option<String>,
    client_secret: Option<String>,
    login_hint: Option<String>,
) -> Result<serde_json::Value, String> {
    let auto = find_local_oauth_json(&app, false);
    let cid = client_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(default_client_id)
        .or_else(|| auto.as_ref().map(|a| a.1.clone()))
        .ok_or_else(|| "missing_client_id".to_string())?;
    let csec = client_secret
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(default_client_secret)
        .or_else(|| auto.and_then(|a| a.2));

    OAUTH_CANCEL.store(false, Ordering::SeqCst);
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let verifier = random_b64url(32)?;
    let challenge = pkce_challenge(&verifier);
    let state = random_b64url(24)?;

    let mut auth = url::Url::parse(GOOGLE_AUTH_URL).map_err(|e| e.to_string())?;
    {
        let mut q = auth.query_pairs_mut();
        q.append_pair("client_id", &cid)
            .append_pair("redirect_uri", &redirect_uri)
            .append_pair("response_type", "code")
            .append_pair("scope", GCAL_SCOPES)
            .append_pair("code_challenge", &challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", &state)
            .append_pair("access_type", "offline")
            .append_pair("prompt", "consent");
        if let Some(hint) = login_hint.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            q.append_pair("login_hint", hint);
        }
    }

    crate::net::open_url_inner(&app, auth.as_str())?;

    let state_expected = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || wait_for_loopback_code(listener, &state_expected))
        .await
        .map_err(|e| e.to_string())??;

    let mut form: Vec<(&str, &str)> = vec![
        ("grant_type", "authorization_code"),
        ("code", &code),
        ("client_id", &cid),
        ("redirect_uri", &redirect_uri),
        ("code_verifier", &verifier),
    ];
    if let Some(ref s) = csec {
        form.push(("client_secret", s.as_str()));
    }
    let (status, body) = exchange_token(&form).await?;
    if status != 200 {
        let msg = body
            .get("error_description")
            .or_else(|| body.get("error"))
            .and_then(|v| v.as_str())
            .unwrap_or("Google rejected the sign-in code");
        return Err(msg.to_string());
    }

    let access = body
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing access token from Google".to_string())?
        .to_string();
    let refresh_token = body
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Google did not return a refresh token. Remove Atrium from your Google Account permissions and try again.".to_string())?
        .to_string();
    let expires_in = body.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(3500);
    let scopes = body
        .get("scope")
        .and_then(|v| v.as_str())
        .unwrap_or(GCAL_SCOPES)
        .to_string();
    let email = fetch_user_email(&access).await.unwrap_or_default();

    let secret = CalendarSecret {
        refresh_token,
        email: email.clone(),
        scopes: scopes.clone(),
        client_id: cid,
        client_secret: csec,
    };
    let app_clone = app.clone();
    let sec_clone = secret.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let dir = cal_dir(&app_clone)?;
        store_write_secret(&dir, &sec_clone, sealer(&app_clone).as_ref())
    })
    .await
    .map_err(|e| e.to_string())??;

    write_cached_access(access, expires_in);
    Ok(serde_json::json!({
        "state": "connected",
        "email": email,
        "canEdit": has_write_scope(&scopes),
    }))
}

#[tauri::command]
pub fn cal_oauth_autodetect(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let Some((file_name, cid, csec)) = find_local_oauth_json(&app, true) else {
        return Ok(serde_json::json!({ "found": false }));
    };
    if let Ok(dir) = cal_dir(&app) {
        let _ = std::fs::create_dir_all(&dir);
        let payload = serde_json::json!({
            "installed": {
                "client_id": cid,
                "client_secret": csec.unwrap_or_default(),
            }
        });
        let _ = std::fs::write(dir.join("google-oauth.json"), payload.to_string());
    }
    Ok(serde_json::json!({
        "found": true,
        "fileName": file_name,
        "clientId": cid,
    }))
}

#[tauri::command]
pub async fn cal_gcal_status(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let app_clone = app.clone();
    let read = tauri::async_runtime::spawn_blocking(move || {
        let dir = cal_dir(&app_clone).map_err(OpenError::Transient)?;
        store_read_secret(&dir, sealer(&app_clone).as_ref())
    })
    .await
    .map_err(|e| e.to_string())?;

    let secret = match read {
        Ok(Some(s)) => s,
        Ok(None) | Err(OpenError::Corrupt) => {
            let has_client = default_client_id().is_some() || find_local_oauth_json(&app, false).is_some();
            return Ok(serde_json::json!({
                "state": "disconnected",
                "configured": has_client,
                "hasBuiltInClient": has_client,
            }));
        }
        Err(OpenError::Transient(msg)) => {
            return Ok(serde_json::json!({
                "state": "unreachable",
                "message": format!("Keystore busy: {msg}"),
            }));
        }
    };

    match refresh_access_token(&app).await {
        Ok((_tok, s)) => Ok(serde_json::json!({
            "state": "connected",
            "email": s.email,
            "canEdit": has_write_scope(&s.scopes),
        })),
        Err(e) if e == "expired" => Ok(serde_json::json!({
            "state": "expired",
            "email": secret.email,
        })),
        Err(e) if e == "disconnected" => Ok(serde_json::json!({
            "state": "disconnected",
            "configured": true,
        })),
        Err(e) => Ok(serde_json::json!({
            "state": "unreachable",
            "email": secret.email,
            "message": e.strip_prefix("transient: ").unwrap_or(&e),
        })),
    }
}

/// Direct Google Calendar v3 proxy — tokens never enter the WebView.
#[tauri::command]
pub async fn cal_gcal_request(
    app: tauri::AppHandle,
    method: String,
    path: String,
    body: Option<serde_json::Value>,
    if_match: Option<String>,
) -> Result<serde_json::Value, String> {
    if !path.starts_with('/') || path.contains("://") || path.contains("..") {
        return Err("invalid calendar path".into());
    }
    let meth = match method.to_ascii_uppercase().as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        "PATCH" => reqwest::Method::PATCH,
        "PUT" => reqwest::Method::PUT,
        "DELETE" => reqwest::Method::DELETE,
        _ => return Err("unsupported method".into()),
    };

    let (mut token, _secret) = match refresh_access_token(&app).await {
        Ok(pair) => pair,
        Err(e) if e == "expired" => {
            return Ok(serde_json::json!({ "status": 401, "body": { "error": "expired" } }));
        }
        Err(e) if e == "disconnected" => {
            return Ok(serde_json::json!({ "status": 401, "body": { "error": "disconnected" } }));
        }
        Err(e) => {
            return Err(e.strip_prefix("transient: ").unwrap_or(&e).to_string());
        }
    };

    let url = format!("{GOOGLE_CAL_API}{path}");
    let client = gcal_client()?;

    for attempt in 0..2 {
        let mut req = client.request(meth.clone(), &url).bearer_auth(&token);
        if let Some(ref etag) = if_match {
            if !etag.trim().is_empty() {
                req = req.header("If-Match", etag.trim());
            }
        }
        if let Some(ref b) = body {
            req = req.header("content-type", "application/json").body(b.to_string());
        }
        let res = req.send().await.map_err(|_| "offline".to_string())?;
        let status = res.status().as_u16();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let retry_after = res
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| crate::net::retry_after_secs(v, now));

        if status == 401 && attempt == 0 {
            clear_access_cache();
            if let Ok((fresh, _)) = refresh_access_token(&app).await {
                token = fresh;
                continue;
            }
        }
        let text = res.text().await.unwrap_or_default();
        let parsed = if text.is_empty() {
            serde_json::Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(serde_json::Value::String(text))
        };
        return Ok(serde_json::json!({
            "status": status,
            "body": parsed,
            "retryAfter": retry_after,
        }));
    }

    Ok(serde_json::json!({ "status": 401, "body": { "error": "expired" } }))
}

#[tauri::command]
pub async fn cal_gcal_disconnect(app: tauri::AppHandle) -> Result<(), String> {
    clear_access_cache();
    let app_read = app.clone();
    let existing = tauri::async_runtime::spawn_blocking(move || {
        let dir = cal_dir(&app_read).ok()?;
        store_read_secret(&dir, sealer(&app_read).as_ref()).ok().flatten()
    })
    .await
    .ok()
    .flatten();

    if let Some(sec) = existing {
        if let Ok(client) = gcal_client() {
            let _ = client
                .post(GOOGLE_REVOKE_URL)
                .form(&[("token", sec.refresh_token.as_str())])
                .send()
                .await;
        }
    }

    let app_clear = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let dir = cal_dir(&app_clear)?;
        store_clear_secret(&dir)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(())
}

#[tauri::command]
pub fn cal_session_clear(app: tauri::AppHandle) -> Result<(), String> {
    clear_access_cache();
    store_clear_secret(&cal_dir(&app)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host_sealer() -> Box<dyn Sealer> {
        #[cfg(windows)]
        return Box::new(Dpapi);
        #[cfg(not(windows))]
        return Box::new(Plain);
    }

    struct FakeKeystore;
    impl Sealer for FakeKeystore {
        fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, String> {
            let iv = [7u8; 12];
            let mut ct: Vec<u8> = plain.iter().map(|b| b ^ 0x5a).collect();
            ct.extend_from_slice(&[0u8; 16]);
            aks_pack(&iv, &ct)
        }
        fn open(&self, b: &[u8]) -> Result<Vec<u8>, OpenError> {
            let (_iv, ct) = aks_unpack(b).ok_or(OpenError::Corrupt)?;
            Ok(ct[..ct.len() - 16].iter().map(|b| b ^ 0x5a).collect())
        }
        fn is_sealed(&self, b: &[u8]) -> bool {
            b.starts_with(AKS_MAGIC)
        }
    }

    struct TimeoutKeystore;
    impl Sealer for TimeoutKeystore {
        fn seal(&self, _plain: &[u8]) -> Result<Vec<u8>, String> {
            Err("keystore timeout".into())
        }
        fn open(&self, _b: &[u8]) -> Result<Vec<u8>, OpenError> {
            Err(OpenError::Transient("keystore timeout".into()))
        }
        fn is_sealed(&self, b: &[u8]) -> bool {
            b.starts_with(AKS_MAGIC)
        }
    }

    fn tmp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("atrium-gcal-{}-{}", tag, std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn sealed_google_secret_round_trip_accepts_slashes() {
        let d = tmp_dir("roundtrip");
        let sec = CalendarSecret {
            refresh_token: "1//0eAbCdEf_GhIjKl-MnOpQrStUvWxYz".into(),
            email: "eric@example.com".into(),
            scopes: GCAL_SCOPES.into(),
            client_id: "12345.apps.googleusercontent.com".into(),
            client_secret: Some("GOCSPX-example".into()),
        };
        store_write_secret(&d, &sec, host_sealer().as_ref()).unwrap();
        let raw = std::fs::read(d.join(BIN)).unwrap();
        #[cfg(windows)]
        assert!(
            !raw.windows(10).any(|w| w == b"1//0eAbCdE"),
            "DPAPI output must not contain plaintext refresh token"
        );
        let _ = raw;
        assert_eq!(store_read_secret(&d, host_sealer().as_ref()), Ok(Some(sec)));
        store_clear_secret(&d).unwrap();
        assert_eq!(store_read_secret(&d, host_sealer().as_ref()), Ok(None));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn android_keystore_timeout_is_transient_not_corrupt() {
        let d = tmp_dir("timeout");
        let sec = CalendarSecret {
            refresh_token: "1//0eTestToken".into(),
            email: "eric@example.com".into(),
            scopes: GCAL_SCOPES.into(),
            client_id: "cid".into(),
            client_secret: None,
        };
        store_write_secret(&d, &sec, &FakeKeystore).unwrap();
        assert_eq!(
            store_read_secret(&d, &TimeoutKeystore),
            Err(OpenError::Transient("keystore timeout".into()))
        );
        // File stays intact for next read when keystore recovers:
        assert_eq!(store_read_secret(&d, &FakeKeystore), Ok(Some(sec)));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn pkce_challenge_matches_rfc7636_vector() {
        // RFC 7636 Appendix B test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(pkce_challenge(verifier), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn android_aks_pack_unpack_rejects_junk() {
        let iv = [1u8; 12];
        let ct = [2u8; 40];
        let b = aks_pack(&iv, &ct).unwrap();
        assert!(b.starts_with(AKS_MAGIC));
        assert_eq!(aks_unpack(&b), Some((&iv[..], &ct[..])));
        assert!(aks_unpack(b"plain").is_none());
        assert!(aks_pack(&[], &ct).is_err());
        assert!(aks_pack(&iv, &[0u8; 8]).is_err());
    }
}

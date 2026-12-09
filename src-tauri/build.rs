use std::fs;
use std::path::Path;

/// Forward optional local-only Google Desktop OAuth env vars from `../.env.local`
/// (git-ignored) so Rust (`gcal.rs`) and Vite stay in lockstep on developer/personal builds.
fn forward_local_env() {
    let path = Path::new("../.env.local");
    println!("cargo:rerun-if-changed=../.env.local");
    println!("cargo:rerun-if-env-changed=VITE_GOOGLE_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=ATRIUM_GOOGLE_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=ATRIUM_GOOGLE_CLIENT_SECRET");

    let Ok(text) = fs::read_to_string(path) else {
        return;
    };
    const ALLOWED: &[&str] = &[
        "VITE_GOOGLE_CLIENT_ID",
        "ATRIUM_GOOGLE_CLIENT_ID",
        "ATRIUM_GOOGLE_CLIENT_SECRET",
    ];
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        let key = k.trim();
        if !ALLOWED.contains(&key) || std::env::var(key).is_ok() {
            continue;
        }
        let val = v.trim().trim_matches('"').trim_matches('\'').trim();
        if !val.is_empty() {
            println!("cargo:rustc-env={key}={val}");
        }
    }
}

fn main() {
    forward_local_env();
    tauri_build::build()
}

//! First-party sign-in: the user's Frappe username and password are entered inside the app and exchanged for the
//! standard Frappe session (`sid`). The session id stays in this module (memory + Windows Credential Manager);
//! the web view never sees it. Every request to the server goes through `api_request`, which attaches it.
//! Passwords are used for one request and are neither stored nor logged.

use std::sync::Mutex;
use std::time::Duration;

use reqwest::{header, redirect::Policy, Client, Method, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::{entry, err, CmdError};

struct Active {
    origin: String,
    sid: String,
}

pub(crate) struct Session {
    client: Client,
    active: Mutex<Option<Active>>,
}

impl Default for Session {
    fn default() -> Self {
        Session {
            // no redirects (a session id must never follow a redirect to another host), no cookie jar (we manage `sid` ourselves)
            client: Client::builder().redirect(Policy::none()).timeout(Duration::from_secs(30)).build().expect("http client"),
            active: Mutex::new(None),
        }
    }
}

fn is_loopback(host: &str) -> bool {
    let h = host.trim_start_matches('[').trim_end_matches(']').to_ascii_lowercase();
    h == "localhost" || h.ends_with(".localhost") || h == "::1" || h.starts_with("127.")
}

/// https always; plain http only to this same device (development). Applies to every request, not just sign-in.
fn checked_url(raw: &str) -> Result<Url, CmdError> {
    let url = Url::parse(raw).map_err(|_| err("validation", "The server address is not valid."))?;
    match (url.scheme(), url.host_str()) {
        ("https", Some(_)) => Ok(url),
        ("http", Some(h)) if is_loopback(h) => Ok(url),
        ("http", Some(_)) => Err(err("validation", "Passwords and data are only sent over https (plain http is allowed only on this device).")),
        _ => Err(err("validation", "The server address must start with https://")),
    }
}

fn origin_of(url: &Url) -> String {
    url.origin().ascii_serialization()
}

fn key(origin: &str) -> String {
    format!("sid::{origin}")
}

fn net_err(e: reqwest::Error) -> CmdError {
    if e.is_timeout() {
        err("timeout", "The server took too long to answer.")
    } else {
        err("network", "Cannot reach the server. Check your connection and the server address.")
    }
}

/// Finds `sid` in Set-Cookie headers. Only a plain token is accepted, so a hostile server cannot smuggle header text.
fn sid_from(headers: &header::HeaderMap) -> Option<String> {
    headers.get_all(header::SET_COOKIE).iter().filter_map(|v| v.to_str().ok()).find_map(|c| {
        let value = c.strip_prefix("sid=")?.split(';').next()?;
        (value != "Guest" && value.len() >= 16 && value.bytes().all(|b| b.is_ascii_alphanumeric())).then(|| value.to_string())
    })
}

fn plain_text(s: &str) -> String {
    let mut out = String::new();
    let mut tag = false;
    for c in s.chars() {
        match c {
            '<' => tag = true,
            '>' => tag = false,
            _ if !tag => out.push(c),
            _ => {}
        }
    }
    out.trim().to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoginOutcome {
    status: &'static str,
    tmp_id: Option<String>,
    method: Option<String>,
}

/// Step 1: username + password. Step 2 (only when the server requires two-factor verification): `tmp_id` + `otp`.
#[tauri::command]
pub(crate) async fn session_login(
    session: State<'_, Session>,
    base_url: String,
    username: Option<String>,
    password: Option<String>,
    tmp_id: Option<String>,
    otp: Option<String>,
) -> Result<LoginOutcome, CmdError> {
    let base = checked_url(&base_url)?;
    let origin = origin_of(&base);
    let form: Vec<(&str, String)> = match (tmp_id, otp, username, password) {
        (Some(t), Some(o), _, _) => vec![("tmp_id", t), ("otp", o)],
        (_, _, Some(u), Some(p)) if !u.is_empty() && !p.is_empty() => vec![("usr", u), ("pwd", p)],
        _ => return Err(err("validation", "Enter your username and password.")),
    };
    let resp = session
        .client
        .post(format!("{origin}/api/method/login"))
        .header(header::ACCEPT, "application/json")
        .form(&form)
        .send()
        .await
        .map_err(net_err)?;
    let status = resp.status().as_u16();
    let sid = sid_from(resp.headers());
    let body: Value = serde_json::from_str(&resp.text().await.unwrap_or_default()).unwrap_or(Value::Null);

    if status == 200 {
        if let Some(sid) = sid {
            // a failure to persist only means the user signs in again next start
            let _ = entry(&key(&origin)).and_then(|e| e.set_password(&sid).map_err(|_| err("server", "")));
            *session.active.lock().unwrap() = Some(Active { origin, sid });
            return Ok(LoginOutcome { status: "ok", tmp_id: None, method: None });
        }
        if let Some(t) = body.get("tmp_id").and_then(Value::as_str) {
            let method = body.pointer("/verification/method").and_then(Value::as_str).map(str::to_string);
            return Ok(LoginOutcome { status: "verification", tmp_id: Some(t.to_string()), method });
        }
        return Err(err("server", "The server accepted the sign-in but did not start a session."));
    }
    let server_message = body.get("message").and_then(Value::as_str).map(plain_text).unwrap_or_default();
    match status {
        401 | 403 if server_message.is_empty() || server_message == "Invalid login credentials" => Err(err("unauthenticated", "Incorrect username or password.")),
        401 | 403 => Err(err("unauthenticated", server_message)), // e.g. account locked, wrong verification code
        s if s >= 500 => Err(err("server", "The server had a problem. Try again in a moment.")),
        s => Err(err("server", format!("Sign-in was refused (HTTP {s})."))),
    }
}

/// Loads a stored session for this server into memory. True if there is one (the server still decides if it is valid).
#[tauri::command]
pub(crate) fn session_restore(session: State<'_, Session>, base_url: String) -> Result<bool, CmdError> {
    let origin = origin_of(&checked_url(&base_url)?);
    match entry(&key(&origin))?.get_password() {
        Ok(sid) if !sid.is_empty() => {
            *session.active.lock().unwrap() = Some(Active { origin, sid });
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// Forget the session; with `revoke`, ask the server to delete it first.
#[tauri::command]
pub(crate) async fn session_end(session: State<'_, Session>, base_url: String, revoke: bool) -> Result<(), CmdError> {
    let origin = origin_of(&checked_url(&base_url)?);
    let active = session.active.lock().unwrap().take();
    if let (true, Some(a)) = (revoke, active.as_ref().filter(|a| a.origin == origin)) {
        let _ = session.client.post(format!("{origin}/api/method/logout")).header(header::COOKIE, format!("sid={}", a.sid)).timeout(Duration::from_secs(10)).send().await;
    }
    let _ = entry(&key(&origin)).map(|e| e.delete_credential());
    Ok(())
}

#[derive(Deserialize)]
pub(crate) struct ApiRequest {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct ApiResponse {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

/// The only way the web view talks to the server. The session id is added here for the server it belongs to.
#[tauri::command]
pub(crate) async fn api_request(session: State<'_, Session>, req: ApiRequest) -> Result<ApiResponse, CmdError> {
    let url = checked_url(&req.url)?;
    let method = Method::from_bytes(req.method.to_ascii_uppercase().as_bytes()).map_err(|_| err("validation", "Unsupported request."))?;
    let mut builder = session.client.request(method, url.clone());
    for (k, v) in &req.headers {
        if !matches!(k.to_ascii_lowercase().as_str(), "cookie" | "host" | "content-length" | "connection") {
            builder = builder.header(k.as_str(), v.as_str());
        }
    }
    let cookie = session.active.lock().unwrap().as_ref().filter(|a| a.origin == origin_of(&url)).map(|a| format!("sid={}", a.sid));
    if let Some(c) = cookie {
        builder = builder.header(header::COOKIE, c);
    }
    if let Some(b) = req.body {
        builder = builder.body(b);
    }
    let resp = builder.send().await.map_err(net_err)?;
    let status = resp.status().as_u16();
    let headers = resp
        .headers()
        .iter()
        .filter(|(k, _)| *k != header::SET_COOKIE)
        .filter_map(|(k, v)| v.to_str().ok().map(|v| (k.to_string(), v.to_string())))
        .collect();
    let body = resp.text().await.map_err(net_err)?;
    Ok(ApiResponse { status, headers, body })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passwords_travel_only_over_https_or_this_device() {
        assert!(checked_url("https://erp.example.com").is_ok());
        assert!(checked_url("http://127.0.0.1:8000").is_ok());
        assert!(checked_url("http://localhost:8000").is_ok());
        assert!(checked_url("http://192.168.1.20:8000").is_err());
        assert!(checked_url("http://erp.example.com").is_err());
        assert!(checked_url("ftp://127.0.0.1").is_err());
    }

    #[test]
    fn reads_the_session_id_and_nothing_hostile() {
        let mut h = header::HeaderMap::new();
        h.append(header::SET_COOKIE, "system_user=yes; Path=/".parse().unwrap());
        h.append(header::SET_COOKIE, "sid=0123456789abcdef0123456789abcdef; HttpOnly; Path=/".parse().unwrap());
        assert_eq!(sid_from(&h).as_deref(), Some("0123456789abcdef0123456789abcdef"));
        let mut guest = header::HeaderMap::new();
        guest.append(header::SET_COOKIE, "sid=Guest; Path=/".parse().unwrap());
        assert_eq!(sid_from(&guest), None);
        let mut evil = header::HeaderMap::new();
        evil.append(header::SET_COOKIE, "sid=abcdef0123456789abcdef; x=y".parse().unwrap());
        assert!(sid_from(&evil).is_some());
        let mut bad = header::HeaderMap::new();
        bad.append(header::SET_COOKIE, "sid=abc def0123456789abcdef0123".parse().unwrap());
        assert_eq!(sid_from(&bad), None);
    }

    #[test]
    fn strips_markup_from_server_messages() {
        assert_eq!(plain_text("Account <b>locked</b> for now"), "Account locked for now");
    }

    #[test]
    fn origin_is_scheme_host_port() {
        let u = Url::parse("http://127.0.0.1:8000/api/method/x?y=1").unwrap();
        assert_eq!(origin_of(&u), "http://127.0.0.1:8000");
    }
}

use std::time::Duration;

use serde::Serialize;
use tauri_plugin_http::reqwest::{self, redirect::Policy, Url};

const KEYRING_SERVICE: &str = "com.monikaengineers.platform";

/// Error shape the TypeScript side maps onto its `ApiError` codes.
#[derive(Serialize)]
struct CmdError {
    code: &'static str,
    message: String,
}

fn err(code: &'static str, message: impl Into<String>) -> CmdError {
    CmdError { code, message: message.into() }
}

fn entry(key: &str) -> Result<keyring::Entry, CmdError> {
    keyring::Entry::new(KEYRING_SERVICE, key).map_err(|e| err("server", format!("Secure storage unavailable: {e}")))
}

#[tauri::command]
fn secret_get(key: String) -> Result<Option<String>, CmdError> {
    match entry(&key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(err("server", format!("Could not read secure storage: {e}"))),
    }
}

#[tauri::command]
fn secret_set(key: String, value: String) -> Result<(), CmdError> {
    entry(&key)?.set_password(&value).map_err(|e| err("server", format!("Could not write secure storage: {e}")))
}

#[tauri::command]
fn secret_delete(key: String) -> Result<(), CmdError> {
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(err("server", format!("Could not clear secure storage: {e}"))),
    }
}

#[derive(Serialize)]
struct Granted {
    code: String,
    state: String,
}

fn net_err(e: reqwest::Error) -> CmdError {
    if e.is_timeout() {
        err("timeout", "The server took too long to answer.")
    } else {
        err("network", "Could not reach the server. Check the address and your connection.")
    }
}

/// The platform half of OAuth2 Authorization Code + PKCE: sign in as the user (the password goes to the
/// server only), ask the authorize endpoint for a code, and read the code from the redirect without following it.
/// The PKCE verifier never reaches this function; only the challenge does.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
async fn oauth_authorize(
    base_url: String,
    username: String,
    password: String,
    client_id: String,
    redirect_uri: String,
    scope: String,
    state: String,
    code_challenge: String,
) -> Result<Granted, CmdError> {
    let parsed = Url::parse(&base_url).map_err(|_| err("validation", "The server address is not valid."))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(err("validation", "The server address must start with http:// or https://."));
    }
    let base = base_url.trim_end_matches('/').to_string();
    let http = reqwest::Client::builder()
        .cookie_store(true)
        .redirect(Policy::none())
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| err("server", e.to_string()))?;

    let login = http
        .post(format!("{base}/api/method/login"))
        .form(&[("usr", username.as_str()), ("pwd", password.as_str())])
        .send()
        .await
        .map_err(net_err)?;
    match login.status().as_u16() {
        200 => {}
        401 | 403 => return Err(err("unauthenticated", "Incorrect username or password.")),
        s if s >= 500 => return Err(err("server", "The server had a problem. Try again in a moment.")),
        s => return Err(err("server", format!("Sign-in was refused (HTTP {s})."))),
    }

    let result = http
        .get(format!("{base}/api/method/frappe.integrations.oauth2.authorize"))
        .query(&[
            ("client_id", client_id.as_str()),
            ("response_type", "code"),
            ("scope", scope.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("state", state.as_str()),
            ("code_challenge", code_challenge.as_str()),
            ("code_challenge_method", "S256"),
        ])
        .send()
        .await
        .map_err(net_err);

    // The browser-style session was only needed for the code; end it either way.
    let _ = http.get(format!("{base}/api/method/logout")).send().await;

    let resp = result?;
    let location = resp
        .headers()
        .get(reqwest::header::LOCATION)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| err("server", "The server did not return an authorization code. Check the app's OAuth client setup."))?;
    let target = Url::parse(location)
        .or_else(|_| parsed.join(location))
        .map_err(|_| err("server", "Unreadable redirect from the server."))?;
    if !target.as_str().starts_with(redirect_uri.as_str()) {
        return Err(err("server", "The server redirected somewhere other than the registered address."));
    }
    let mut code = None;
    let mut returned_state = None;
    let mut oauth_error = None;
    for (k, v) in target.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => returned_state = Some(v.into_owned()),
            "error" => oauth_error = Some(v.into_owned()),
            _ => {}
        }
    }
    if let Some(e) = oauth_error {
        return Err(err("forbidden", format!("The server refused the sign-in request ({e}).")));
    }
    match (code, returned_state) {
        (Some(code), Some(state)) => Ok(Granted { code, state }),
        _ => Err(err("server", "The server did not return an authorization code.")),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![secret_get, secret_set, secret_delete, oauth_authorize])
        .run(tauri::generate_context!())
        .expect("error while running Monika Engineers");
}

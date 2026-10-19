use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use serde::Serialize;

mod session;
mod sso;

const KEYRING_SERVICE: &str = "com.monikaengineers.platform";

/// Error shape the TypeScript side maps onto its `ApiError` codes.
#[derive(Serialize)]
pub(crate) struct CmdError {
    code: &'static str,
    message: String,
}

pub(crate) fn err(code: &'static str, message: impl Into<String>) -> CmdError {
    CmdError { code, message: message.into() }
}

pub(crate) fn entry(key: &str) -> Result<keyring::Entry, CmdError> {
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(sso::SignInCancel(Arc::new(AtomicBool::new(false))))
        .manage(session::Session::default())
        .invoke_handler(tauri::generate_handler![
            secret_get,
            secret_set,
            secret_delete,
            session::session_login,
            session::session_restore,
            session::session_end,
            session::api_request,
            sso::oauth_authorize,
            sso::oauth_cancel
        ])
        .run(tauri::generate_context!())
        .expect("error while running Monika Engineers");
}

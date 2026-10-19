//! OAuth 2 + PKCE through the system browser (RFC 8252), kept for a future single-sign-on option.
//! It is not the default sign-in: users sign in inside the app (see `session.rs`).

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::State;
use reqwest::Url;

use crate::{err, CmdError};

#[derive(Serialize)]
pub(crate) struct Granted {
    code: String,
    state: String,
}

/// Set by `oauth_cancel` when the user stops waiting for the browser.
pub(crate) struct SignInCancel(pub(crate) Arc<AtomicBool>);

const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);

fn open_in_browser(url: &str) -> Result<(), CmdError> {
    #[cfg(windows)]
    let mut cmd = {
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", url]); // no shell involved, so nothing in the URL can be interpreted
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(url);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(url);
        c
    };
    cmd.spawn().map(|_| ()).map_err(|_| err("server", "Could not open your web browser."))
}

fn respond(stream: &mut TcpStream, status: &str, message: &str) {
    let body = format!(
        "<!doctype html><meta charset=\"utf-8\"><title>Monika Engineers</title><body style=\"font:16px Segoe UI,sans-serif;margin:15vh auto;max-width:28em;text-align:center\"><h2>Monika Engineers</h2><p>{message}</p>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

/// Handles one request on the loopback port. `Some` ends the wait; `None` means "not the sign-in answer, keep listening".
fn handle_request(mut stream: TcpStream, path: &str, expected_state: &str) -> Option<Result<Granted, CmdError>> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = [0u8; 8192];
    let n = stream.read(&mut buf).unwrap_or(0);
    let head = String::from_utf8_lossy(&buf[..n]);
    let mut first = head.lines().next().unwrap_or("").split_whitespace();
    let (method, target) = (first.next(), first.next());
    let url = match (method, target.and_then(|t| Url::parse(&format!("http://127.0.0.1{t}")).ok())) {
        (Some("GET"), Some(u)) if u.path() == path => u,
        _ => {
            respond(&mut stream, "404 Not Found", "Nothing here.");
            return None;
        }
    };
    let (mut code, mut state, mut error) = (None, None, None);
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            _ => {}
        }
    }
    if state.as_deref() != Some(expected_state) {
        respond(&mut stream, "400 Bad Request", "This sign-in link is not the one the app is waiting for.");
        return None;
    }
    if let Some(e) = error {
        respond(&mut stream, "200 OK", "Sign-in was not completed. You can close this tab and return to the app.");
        return Some(Err(err("forbidden", format!("The server refused the sign-in request ({e})."))));
    }
    match (code, state) {
        (Some(code), Some(state)) => {
            respond(&mut stream, "200 OK", "You are signed in. You can close this tab and return to the app.");
            Some(Ok(Granted { code, state }))
        }
        _ => {
            respond(&mut stream, "400 Bad Request", "The sign-in answer was incomplete.");
            None
        }
    }
}

fn wait_for_callback(listener: TcpListener, path: &str, expected_state: &str, cancel: &AtomicBool) -> Result<Granted, CmdError> {
    listener.set_nonblocking(true).map_err(|e| err("server", e.to_string()))?;
    let deadline = Instant::now() + SIGN_IN_TIMEOUT;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err(err("cancelled", "Sign-in was cancelled."));
        }
        if Instant::now() > deadline {
            return Err(err("timeout", "Sign-in took too long. Please try again."));
        }
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(result) = handle_request(stream, path, expected_state) {
                    return result;
                }
            }
            Err(_) => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

/// The platform half of OAuth2 Authorization Code + PKCE for a native app (RFC 8252): the user signs in on the
/// server's own login page in the system browser, and the server redirects to a one-shot listener on the loopback
/// address with the code. The app never sees the password, and the server's two-factor step works unchanged.
/// The PKCE verifier never reaches this function; only the challenge does.
#[tauri::command]
pub(crate) async fn oauth_authorize(
    cancel: State<'_, SignInCancel>,
    base_url: String,
    client_id: String,
    redirect_uri: String,
    scope: String,
    state: String,
    code_challenge: String,
) -> Result<Granted, CmdError> {
    let server = Url::parse(&base_url).map_err(|_| err("validation", "The server address is not valid."))?;
    if !matches!(server.scheme(), "http" | "https") {
        return Err(err("validation", "The server address must start with http:// or https://."));
    }
    let redirect = Url::parse(&redirect_uri).map_err(|_| err("validation", "The app's sign-in redirect address is not valid."))?;
    let port = redirect.port().ok_or_else(|| err("validation", "The sign-in redirect address needs a port."))?;
    if redirect.scheme() != "http" || !matches!(redirect.host_str(), Some("127.0.0.1" | "localhost")) {
        return Err(err("validation", "The sign-in redirect must be a loopback address (http://127.0.0.1)."));
    }
    let path = redirect.path().to_string();

    cancel.0.store(false, Ordering::SeqCst);
    let listener = TcpListener::bind(("127.0.0.1", port)).map_err(|_| err("server", format!("Port {port} is already in use. Is another sign-in still open?")))?;

    let mut authorize = Url::parse(&format!("{}/api/method/frappe.integrations.oauth2.authorize", base_url.trim_end_matches('/')))
        .map_err(|_| err("validation", "The server address is not valid."))?;
    authorize.query_pairs_mut().extend_pairs([
        ("client_id", client_id.as_str()),
        ("response_type", "code"),
        ("scope", scope.as_str()),
        ("redirect_uri", redirect_uri.as_str()),
        ("state", state.as_str()),
        ("code_challenge", code_challenge.as_str()),
        ("code_challenge_method", "S256"),
    ]);
    open_in_browser(authorize.as_str())?;

    let flag = cancel.0.clone();
    tauri::async_runtime::spawn_blocking(move || wait_for_callback(listener, &path, &state, &flag))
        .await
        .map_err(|_| err("server", "Sign-in was interrupted."))?
}

#[tauri::command]
pub(crate) fn oauth_cancel(cancel: State<'_, SignInCancel>) {
    cancel.0.store(true, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// Plays the browser: one GET to the loopback listener, returning the HTTP status line.
    fn browse(port: u16, target: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(s, "GET {target} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let mut out = String::new();
        s.read_to_string(&mut out).unwrap();
        out.lines().next().unwrap_or("").to_string()
    }

    fn start(state: &'static str) -> (u16, std::thread::JoinHandle<Result<Granted, CmdError>>, Arc<AtomicBool>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let cancel = Arc::new(AtomicBool::new(false));
        let c = cancel.clone();
        (port, std::thread::spawn(move || wait_for_callback(listener, "/callback", state, &c)), cancel)
    }

    #[test]
    fn accepts_only_the_answer_for_this_sign_in() {
        let (port, handle, _) = start("S1");
        assert!(browse(port, "/favicon.ico").contains("404"));
        assert!(browse(port, "/callback?code=EVIL&state=other").contains("400")); // wrong state: ignored, keeps waiting
        assert!(browse(port, "/callback?code=GOOD&state=S1").contains("200"));
        let granted = handle.join().unwrap().ok().unwrap();
        assert_eq!((granted.code.as_str(), granted.state.as_str()), ("GOOD", "S1"));
    }

    #[test]
    fn reports_a_refusal_from_the_server() {
        let (port, handle, _) = start("S2");
        browse(port, "/callback?error=access_denied&state=S2");
        assert_eq!(handle.join().unwrap().err().unwrap().code, "forbidden");
    }

    #[test]
    fn can_be_cancelled() {
        let (_, handle, cancel) = start("S3");
        cancel.store(true, Ordering::SeqCst);
        assert_eq!(handle.join().unwrap().err().unwrap().code, "cancelled");
    }
}

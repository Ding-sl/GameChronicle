//! Calls to the writing server the user chose, anything that speaks OpenAI's API.
//! The only network access of the app's own: the
//! address is the user's, the paths under it are fixed here, and redirects are refused.

use crate::calls::Calls;
use crate::err;
use crate::vault;
use reqwest::header::CONTENT_TYPE;
use reqwest::{Client, RequestBuilder, Url, redirect::Policy};
use serde::{Deserialize, Serialize};
use std::error::Error;
use std::net::Ipv4Addr;
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// For the lists only: a local model may take minutes to write.
const LIST_TIMEOUT: Duration = Duration::from_secs(20);
const MAX_ANSWER_BYTES: usize = 8 * 1024 * 1024;

#[derive(Serialize)]
pub struct ServerAnswer {
    status: u16,
    body: String,
}

/// What can be listed on a server; each one is a fixed path.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ServerList {
    /// The models on offer (every server).
    Models,
    /// The models with the context each was loaded with (LM Studio).
    LmStudio,
    /// The models in memory, with their context (Ollama).
    Ollama,
}

static CALLS: Calls = Calls::new();

/// A server's base address: http or https, with nothing hidden in it.
fn base_url(text: &str) -> Result<Url, String> {
    let url = Url::parse(text.trim()).map_err(err)?;
    let is_plain = url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none();
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() || !is_plain {
        return Err("not a server address".into());
    }
    Ok(url)
}

/// A path under the base address ("…/v1" + "models").
fn under(base: &Url, path: &str) -> Url {
    let mut url = base.clone();
    url.set_path(&format!("{}/{path}", base.path().trim_end_matches('/')));
    url
}

/// A path at the server's root, whatever the base address.
fn at_root(base: &Url, path: &str) -> Url {
    let mut url = base.clone();
    url.set_path(path);
    url
}

/// What a key is kept under: the scheme, host and port it was entered for.
fn origin(base: &Url) -> String {
    base.origin().ascii_serialization()
}

fn is_this_pc(url: &Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    host == "localhost"
        || host == "[::1]"
        || host.parse::<Ipv4Addr>().is_ok_and(|ip| ip.is_loopback())
}

fn client(base: &Url) -> Result<Client, String> {
    let mut builder = Client::builder()
        .redirect(Policy::none())
        .connect_timeout(CONNECT_TIMEOUT);
    if is_this_pc(base) {
        builder = builder.no_proxy();
    }
    builder.build().map_err(describe)
}

/// Adds the key entered for this server, when there is one.
fn with_key(request: RequestBuilder, base: &Url) -> Result<RequestBuilder, String> {
    Ok(match vault::read(&origin(base))? {
        Some(key) => request.bearer_auth(key),
        None => request,
    })
}

/// reqwest's own message only says "error sending request": the reason is underneath.
fn describe(error: reqwest::Error) -> String {
    let error = error.without_url();
    let mut text = error.to_string();
    let mut source = error.source();
    while let Some(cause) = source {
        text = format!("{text}: {cause}");
        source = cause.source();
    }
    text
}

async fn send(request: RequestBuilder) -> Result<ServerAnswer, String> {
    let mut response = request.send().await.map_err(describe)?;
    let status = response.status().as_u16();
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(describe)? {
        if body.len() + chunk.len() > MAX_ANSWER_BYTES {
            return Err("the answer is too long".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(ServerAnswer {
        status,
        body: String::from_utf8_lossy(&body).into_owned(),
    })
}

#[tauri::command]
pub async fn server_list(url: String, list: ServerList) -> Result<ServerAnswer, String> {
    let base = base_url(&url)?;
    let target = match list {
        ServerList::Models => under(&base, "models"),
        ServerList::LmStudio => at_root(&base, "/api/v1/models"),
        ServerList::Ollama => at_root(&base, "/api/ps"),
    };
    let request = client(&base)?.get(target).timeout(LIST_TIMEOUT);
    send(with_key(request, &base)?).await
}

/// Sends one conversation and waits for its answer, however long it takes. `id` names the
/// call, for `cancel_server_chat`.
#[tauri::command]
pub async fn server_chat(id: String, url: String, body: String) -> Result<ServerAnswer, String> {
    let base = base_url(&url)?;
    let request = client(&base)?
        .post(under(&base, "chat/completions"))
        .header(CONTENT_TYPE, "application/json")
        .body(body);
    let task = tauri::async_runtime::spawn(send(with_key(request, &base)?));
    let handle = task.inner().abort_handle();
    CALLS.start(&id, move || handle.abort());
    let answer = task.await;
    CALLS.end(&id);
    answer.map_err(err)?
}

/// Drops one request, or keeps it from being sent: the connection closes, which makes local servers stop writing.
#[tauri::command]
pub fn cancel_server_chat(id: String) {
    CALLS.stop(&id);
}

/// Keeps the key of a server in Windows' credential store, or removes it (no key). The
/// page can never read it back.
#[tauri::command]
pub fn set_server_key(url: String, key: Option<String>) -> Result<(), String> {
    let origin = origin(&base_url(&url)?);
    match key.as_deref().map(str::trim).filter(|k| !k.is_empty()) {
        Some(key) if key.chars().all(|c| c.is_ascii_graphic()) => vault::write(&origin, key),
        Some(_) => Err("a key only holds letters, digits and signs".into()),
        None => vault::remove(&origin),
    }
}

#[tauri::command]
pub fn has_server_key(url: String) -> Result<bool, String> {
    Ok(vault::read(&origin(&base_url(&url)?))?.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_web_addresses_are_accepted() {
        assert!(base_url("http://localhost:1234/v1").is_ok());
        assert!(base_url("https://api.example.com/v1/").is_ok());
        for bad in [
            "file:///C:/x",
            "localhost:1234",
            "https://user:secret@example.com/v1",
            "https://example.com/v1?to=elsewhere",
            "",
        ] {
            assert!(base_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn paths_stay_under_the_address() {
        let base = base_url("https://example.com/api/v1/").unwrap();
        assert_eq!(under(&base, "models").as_str(), "https://example.com/api/v1/models");
        assert_eq!(at_root(&base, "/api/ps").as_str(), "https://example.com/api/ps");
    }

    #[test]
    fn a_key_belongs_to_scheme_host_and_port() {
        let of = |text| origin(&base_url(text).unwrap());
        assert_eq!(of("https://example.com/v1"), of("https://example.com/other"));
        assert_ne!(of("https://example.com/v1"), of("http://example.com/v1"));
        assert_ne!(of("http://localhost:1234"), of("http://localhost:11434"));
    }

    #[test]
    fn only_loopback_is_this_pc() {
        for (text, expected) in [
            ("http://localhost:1234/v1", true),
            ("http://127.0.0.1:1234/v1", true),
            ("http://[::1]:1234/v1", true),
            ("http://192.168.1.20:1234/v1", false),
            ("http://localhost.example.com/v1", false),
        ] {
            assert_eq!(is_this_pc(&base_url(text).unwrap()), expected, "{text}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_key_is_kept_then_removed() {
        let url = "https://test.invalid/v1".to_string();
        assert!(!has_server_key(url.clone()).unwrap());
        set_server_key(url.clone(), Some(" secret ".into())).unwrap();
        assert_eq!(vault::read("https://test.invalid").unwrap().as_deref(), Some("secret"));
        set_server_key(url.clone(), None).unwrap();
        assert!(!has_server_key(url).unwrap());
    }
}

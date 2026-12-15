//! Reading a page whose words only appear once its scripts have run. A page is opened in a window of its
//! own that is never shown and keeps nothing (a private window, no stored sign-in), is given a short
//! while to settle, hands back the page as it then stands, and is closed. The words are cut out of it by
//! the caller, in the same way as for any other page.
//!
//! The page's own scripts run, so this is the one place the app executes code from a website. What
//! limits it: only a public web address is opened (and every address the page moves to is checked
//! again); the window may call exactly one command, `reader_deliver`, which accepts the page once and
//! only with the one-time code made for it; one page is read at a time; and the window is closed after
//! a fixed time whatever the page does.

use crate::error::{Error, Result};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Runtime, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::oneshot;

/// The windows made here are named with this; the capability that lets one deliver a page names it too.
pub const LABEL_PREFIX: &str = "reader-";
/// Everything past this is dropped: a page larger than that is not a page to read here.
const MAX_HTML_BYTES: usize = 2_000_000;
/// The whole time one page may take, from opening the window to the answer.
const TIME_LIMIT: Duration = Duration::from_secs(40);

struct Waiting {
    code: String,
    answer: oneshot::Sender<String>,
}

#[derive(Default)]
pub struct Reader {
    /// One page at a time: a window per page is slow and heavy.
    one_at_a_time: tokio::sync::Mutex<()>,
    waiting: Mutex<HashMap<String, Waiting>>,
}

/// Whether a web address may be opened: http or https, no sign-in in the address, and a host that is on
/// the public internet rather than this computer or its network. (A public name that points to a private
/// number is not caught here.)
pub fn public_address(address: &str) -> Result<Url> {
    let refused = || Error::msg("That address is not one this app opens.");
    let url = Url::parse(address).map_err(|_| refused())?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        return Err(refused());
    }
    let host = url.host_str().ok_or_else(refused)?.to_ascii_lowercase();
    // A number written as an address, or in brackets (IPv6): no.
    if host.starts_with('[') || host.parse::<IpAddr>().is_ok_and(|ip| !public_ip(&ip)) {
        return Err(refused());
    }
    let private_name = host == "localhost"
        || !host.contains('.')
        || [".local", ".localhost", ".internal", ".lan", ".home", ".corp", ".intranet"]
            .iter()
            .any(|suffix| host.ends_with(suffix));
    if private_name {
        return Err(refused());
    }
    // Four numbers separated by dots that are not an address are a way to write one.
    if host.split('.').all(|part| part.chars().all(|c| c.is_ascii_digit())) && host.parse::<Ipv4Addr>().is_err() {
        return Err(refused());
    }
    Ok(url)
}

fn public_ip(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            !(v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || a == 0
                || a >= 224
                || (a == 100 && (64..=127).contains(&b)))
        }
        IpAddr::V6(_) => false,
    }
}

/// What runs in the page: wait until it has loaded and stopped changing, then hand over its HTML.
fn script(code: &str) -> String {
    format!(
        r#"(() => {{
  if (window.top !== window) return;
  const code = "{code}", quiet = 1000, longest = 15000, limit = {MAX_HTML_BYTES};
  let sent = false;
  const send = () => {{
    if (sent) return;
    sent = true;
    try {{
      let html = document.documentElement ? document.documentElement.outerHTML : "";
      if (html.length > limit) html = html.slice(0, limit);
      window.__TAURI_INTERNALS__.invoke("plugin:ngomate|reader_deliver", {{ code, html }});
    }} catch (_) {{}}
  }};
  const settle = () => {{
    let timer = setTimeout(send, quiet);
    new MutationObserver(() => {{ clearTimeout(timer); timer = setTimeout(send, quiet); }})
      .observe(document, {{ subtree: true, childList: true, characterData: true }});
    setTimeout(send, longest);
  }};
  if (document.readyState === "complete") settle();
  else window.addEventListener("load", settle, {{ once: true }});
}})();"#
    )
}

fn random_hex(bytes: usize) -> String {
    use rand::RngCore;
    let mut buffer = vec![0u8; bytes];
    rand::rng().fill_bytes(&mut buffer);
    hex::encode(buffer)
}

/// The page at a public address, as HTML after its scripts have run.
#[tauri::command]
pub async fn browse_page<R: Runtime>(app: AppHandle<R>, reader: State<'_, Reader>, url: String) -> Result<String> {
    let url = public_address(&url)?;
    let _turn = reader.one_at_a_time.lock().await;
    let label = format!("{LABEL_PREFIX}{}", random_hex(6));
    let code = random_hex(16);
    let (answer, answered) = oneshot::channel();
    reader
        .waiting
        .lock()
        .map_err(|_| Error::msg("The page reader is not available."))?
        .insert(label.clone(), Waiting { code: code.clone(), answer });

    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .incognito(true)
        .initialization_script(script(&code))
        // Every address the page goes to is checked as the first one was.
        .on_navigation(|next| public_address(next.as_str()).is_ok())
        .build();
    let window = match window {
        Ok(window) => window,
        Err(error) => {
            forget(&reader, &label);
            return Err(error.into());
        }
    };

    let result = tokio::time::timeout(TIME_LIMIT, answered).await;
    forget(&reader, &label);
    let _ = window.destroy();
    match result {
        Ok(Ok(html)) => Ok(html),
        _ => Err(Error::msg("The page did not finish loading.")),
    }
}

fn forget(reader: &State<'_, Reader>, label: &str) {
    if let Ok(mut waiting) = reader.waiting.lock() {
        waiting.remove(label);
    }
}

/// Called by the page itself, from its reader window. Takes the page once, and only with the code that
/// was made for that window.
#[tauri::command]
pub fn reader_deliver<R: Runtime>(
    window: WebviewWindow<R>,
    reader: State<'_, Reader>,
    code: String,
    html: String,
) -> Result<()> {
    let label = window.label().to_string();
    if !label.starts_with(LABEL_PREFIX) {
        return Err(Error::msg("Not a reader window."));
    }
    let mut waiting = reader.waiting.lock().map_err(|_| Error::msg("The page reader is not available."))?;
    match waiting.get(&label) {
        Some(found) if found.code == code => {
            if let Some(found) = waiting.remove(&label) {
                let _ = found.answer.send(html);
            }
            Ok(())
        }
        _ => Err(Error::msg("Not expected.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_public_web_addresses_only() {
        assert!(public_address("https://example.org/a?b=1").is_ok());
        assert!(public_address("http://news.example.co.uk").is_ok());
        for refused in [
            "ftp://example.org",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "https://user:pass@example.org",
            "http://localhost:3000",
            "http://127.0.0.1",
            "http://10.0.0.5/admin",
            "http://192.168.1.1",
            "http://172.16.0.1",
            "http://169.254.169.254/latest/meta-data",
            "http://100.64.0.1",
            "http://0.0.0.0",
            "http://[::1]/",
            "http://intranet",
            "http://printer.local",
            "http://wiki.internal/page",
            "http://2130706433",
            "not an address",
        ] {
            assert!(public_address(refused).is_err(), "{refused} should be refused");
        }
    }

    #[test]
    fn the_script_carries_the_code_and_the_size_limit() {
        let text = script("abc123");
        assert!(text.contains("\"abc123\""));
        assert!(text.contains(&MAX_HTML_BYTES.to_string()));
        assert!(text.contains("plugin:ngomate|reader_deliver"));
    }
}

//! The pages of the project's GitHub repository the page may ask Windows to open in the
//! browser, and the notification page of Windows' settings. The page names one of them,
//! never an address: only `REPOSITORY` and `WINDOWS_NOTIFICATIONS` can be reached, and
//! what the page adds is encoded as query values.

use crate::{err, shell_execute};
use reqwest::Url;
use serde::Deserialize;
use std::ffi::OsString;
use std::path::PathBuf;
use tauri::AppHandle;

const REPOSITORY: &str = "https://github.com/Ding-sl/GameChronicle";
/// Put next to the executable by the installer (tauri.release.conf.json).
const COMPONENT_LICENSES: &str = "THIRD-PARTY-LICENSES.txt";
/// Windows' settings, at the page where each app's notifications are turned on or off.
const WINDOWS_NOTIFICATIONS: &str = "ms-settings:notifications";
const MAX_NAME_CHARS: usize = 150;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Link {
    Repository,
    Releases,
    Contributing,
    /// The bug form, with the app's version filled in.
    BugReport,
    /// The game request form, with the game and its store filled in.
    GameRequest { game: String, store: Option<Store> },
    /// The issues that mention a game.
    GameSearch { game: String },
    /// Not a page: the licences of the third-party components, a text file of the app.
    ComponentLicenses,
    /// Not a page: Windows' notification settings.
    WindowsNotifications,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Store {
    Steam,
    Epic,
    Gog,
    Xbox,
}

impl Store {
    fn name(&self) -> &'static str {
        match self {
            Store::Steam => "Steam",
            Store::Epic => "Epic Games",
            Store::Gog => "GOG",
            Store::Xbox => "Xbox",
        }
    }
}

/// A game's name on one line, of a reasonable length.
fn clean_name(name: &str) -> String {
    let words: Vec<&str> = name.split_whitespace().collect();
    words.join(" ").chars().filter(|c| !c.is_control()).take(MAX_NAME_CHARS).collect()
}

/// Letters and digits only, so that GitHub's search reads no operator in a name.
fn search_words(name: &str) -> String {
    let spaced: String = name.chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    clean_name(&spaced)
}

/// A page under the repository, with query values.
fn page(path: &str, query: &[(&str, &str)]) -> Result<String, String> {
    let mut url = Url::parse(&format!("{REPOSITORY}{path}")).map_err(err)?;
    if !query.is_empty() {
        url.query_pairs_mut().extend_pairs(query);
    }
    Ok(url.into())
}

fn component_licenses() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(err)?;
    let folder = exe.parent().ok_or("no application folder")?;
    Ok(folder.join(COMPONENT_LICENSES))
}

/// What Windows is asked to open: a page of the repository, the licences file, or its
/// notification settings.
fn target(link: &Link, version: &str) -> Result<OsString, String> {
    let url = match link {
        Link::Repository => page("", &[])?,
        Link::Releases => page("/releases", &[])?,
        Link::Contributing => page("/blob/HEAD/CONTRIBUTING.md", &[])?,
        Link::BugReport => page("/issues/new", &[("template", "bug.yml"), ("version", version)])?,
        Link::GameRequest { game, store } => {
            let game = clean_name(game);
            let title = format!("Game request: {game}");
            let mut query = vec![("template", "game-request.yml"), ("title", &title), ("game", &game)];
            if let Some(store) = store {
                query.push(("store", store.name()));
            }
            page("/issues/new", &query)?
        }
        Link::GameSearch { game } => {
            let search = format!("is:issue {}", search_words(game));
            page("/issues", &[("q", &search)])?
        }
        Link::ComponentLicenses => {
            let file = component_licenses()?;
            if !file.is_file() {
                return Err("the licences file is missing".into());
            }
            return Ok(file.into_os_string());
        }
        Link::WindowsNotifications => WINDOWS_NOTIFICATIONS.to_owned(),
    };
    Ok(url.into())
}

#[tauri::command]
pub async fn open_link(app: AppHandle, link: Link) -> Result<(), String> {
    let target = target(&link, &app.package_info().version.to_string())?;
    tauri::async_runtime::spawn_blocking(move || shell_execute("open", &target))
        .await
        .map_err(err)?
}

/// Whether the licences file is there: only the installer brings it.
#[tauri::command]
pub fn has_component_licenses() -> bool {
    component_licenses().is_ok_and(|file| file.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(link: Link) -> String {
        target(&link, "1.2.3").unwrap().into_string().unwrap()
    }

    fn query(link: Link, key: &str) -> Option<String> {
        let url = Url::parse(&url(link)).unwrap();
        url.query_pairs().find(|(k, _)| k == key).map(|(_, value)| value.into_owned())
    }

    fn request(game: &str, store: Option<Store>) -> Link {
        Link::GameRequest { game: game.into(), store }
    }

    #[test]
    fn fixed_pages() {
        assert_eq!(url(Link::Repository), REPOSITORY);
        assert_eq!(url(Link::Releases), format!("{REPOSITORY}/releases"));
        // The default branch, whatever its name.
        assert_eq!(url(Link::Contributing), format!("{REPOSITORY}/blob/HEAD/CONTRIBUTING.md"));
        assert_eq!(url(Link::BugReport), format!("{REPOSITORY}/issues/new?template=bug.yml&version=1.2.3"));
        assert_eq!(url(Link::WindowsNotifications), "ms-settings:notifications");
    }

    #[test]
    fn a_game_request_fills_in_the_form() {
        let link = || request("Baldur's Gate & Co", Some(Store::Epic));
        assert_eq!(query(link(), "template").as_deref(), Some("game-request.yml"));
        assert_eq!(query(link(), "game").as_deref(), Some("Baldur's Gate & Co"));
        assert_eq!(query(link(), "store").as_deref(), Some("Epic Games"));
        assert_eq!(query(request("Game", None), "store"), None);
    }

    #[test]
    fn a_name_never_leads_anywhere_else() {
        for name in ["/../../other", "x&template=other.yml", "https://example.com/", "a#b?c", "a\r\nb"] {
            let parsed = Url::parse(&url(request(name, None))).unwrap();
            assert_eq!(parsed.origin().ascii_serialization(), "https://github.com");
            assert_eq!(parsed.path(), "/Ding-sl/GameChronicle/issues/new");
            assert_eq!(parsed.fragment(), None);
            assert_eq!(query(request(name, None), "template").as_deref(), Some("game-request.yml"));
        }
        let long = query(request(&"é".repeat(1000), None), "game").unwrap();
        assert_eq!(long.chars().count(), MAX_NAME_CHARS);
    }

    #[test]
    fn a_search_holds_no_operator() {
        let search = query(Link::GameSearch { game: "Foo: Bar® -label:x".into() }, "q");
        assert_eq!(search.as_deref(), Some("is:issue Foo Bar label x"));
    }

    #[test]
    fn the_page_names_links_not_addresses() {
        let parse = |json: &str| serde_json::from_str::<Link>(json);
        assert!(parse(r#""bugReport""#).is_ok());
        assert!(parse(r#""windowsNotifications""#).is_ok());
        assert!(parse(r#""ms-settings:notifications""#).is_err());
        assert!(parse(r#"{"gameRequest":{"game":"X","store":"steam"}}"#).is_ok());
        assert!(parse(r#"{"gameRequest":{"game":"X","store":null}}"#).is_ok());
        assert!(parse(r#"{"gameRequest":{"game":"X","store":"elsewhere"}}"#).is_err());
        assert!(parse(r#""https://example.com""#).is_err());
    }
}

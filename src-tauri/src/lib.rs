//! Thin file-system and process layer; all game logic lives in TypeScript (src/core).

mod calls;
mod claude;
mod copies;
mod links;
mod notifications;
mod server;
mod tray;
mod vault;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf, Prefix};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirEntry {
    name: String,
    is_dir: bool,
    size: u64,
    mtime_ms: f64,
}

/// What `list_dir` said of a file.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SeenFile {
    size: u64,
    mtime_ms: f64,
}

impl SeenFile {
    /// A file that is gone is no longer as it was seen.
    fn is_still(&self, file: &Path) -> std::io::Result<bool> {
        match fs::metadata(file) {
            Ok(meta) => Ok(meta.len() == self.size && mtime_ms(&meta) == self.mtime_ms),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
            Err(e) => Err(e),
        }
    }
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn mtime_ms(meta: &fs::Metadata) -> f64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0.0, |d| d.as_millis() as f64)
}

#[tauri::command]
fn list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let mut entries = Vec::new();
    for entry in fs::read_dir(&path).map_err(err)? {
        let entry = entry.map_err(err)?;
        let meta = entry.metadata().map_err(err)?;
        entries.push(DirEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            is_dir: meta.is_dir(),
            size: meta.len(),
            mtime_ms: mtime_ms(&meta),
        });
    }
    Ok(entries)
}

/// Returns raw bytes (an ArrayBuffer on the JS side), from `offset` (default 0), optionally
/// only `max_bytes` of them.
#[tauri::command]
fn read_bytes(
    path: String,
    max_bytes: Option<u64>,
    offset: Option<u64>,
) -> Result<tauri::ipc::Response, String> {
    let mut file = fs::File::open(&path).map_err(err)?;
    if let Some(start) = offset {
        file.seek(SeekFrom::Start(start)).map_err(err)?;
    }
    let mut buffer = Vec::new();
    match max_bytes {
        Some(max) => file.take(max).read_to_end(&mut buffer),
        None => (&file).read_to_end(&mut buffer),
    }
    .map_err(err)?;
    Ok(tauri::ipc::Response::new(buffer))
}

/// Writes inside the app's data folder or a backup folder only (`check_writable`).
#[tauri::command]
fn write_text(app: tauri::AppHandle, path: String, text: String) -> Result<(), String> {
    let target = Path::new(&path);
    let tmp = PathBuf::from(format!("{path}.tmp"));
    let app_data = app_data_dir(&app)?;
    check_writable(target, &app_data)?;
    check_writable(&tmp, &app_data)?; // a link there would be followed
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(err)?;
    }
    fs::write(&tmp, text).map_err(err)?;
    fs::rename(&tmp, target).map_err(err)
}

/// Copies to the same places `write_text` writes to. False when the source is in use or no
/// longer as `seen`: nothing is written then.
#[tauri::command]
fn copy_file(app: tauri::AppHandle, src: String, dst: String, seen: SeenFile) -> Result<bool, String> {
    let target = Path::new(&dst);
    let tmp = staging_file(target);
    let app_data = app_data_dir(&app)?;
    check_writable(target, &app_data)?;
    check_writable(&tmp, &app_data)?;
    copy_as_seen(Path::new(&src), target, &tmp, &seen).map_err(err)
}

/// A name of its own for each copy: the command line may be copying the same save.
fn staging_file(target: &Path) -> PathBuf {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let mut name = target.as_os_str().to_owned();
    name.push(format!(".{}-{nanos}.tmp", std::process::id()));
    PathBuf::from(name)
}

/// Through `tmp`, so that a copy cut short never takes the place of `target`.
fn copy_as_seen(src: &Path, target: &Path, tmp: &Path, seen: &SeenFile) -> std::io::Result<bool> {
    if !seen.is_still(src)? {
        return Ok(false);
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::File::create_new(tmp)?; // fails rather than take over the file of another copy
    let copied = copy_unchanged(src, tmp, seen)
        .and_then(|is_whole| if is_whole { fs::rename(tmp, target).map(|_| true) } else { Ok(false) });
    if !matches!(copied, Ok(true)) {
        let _ = fs::remove_file(tmp); // no save is read under that name
    }
    copied
}

/// Whether `tmp` now holds the file as it was `seen`: a game may replace it meanwhile.
fn copy_unchanged(src: &Path, tmp: &Path, seen: &SeenFile) -> std::io::Result<bool> {
    match fs::copy(src, tmp) {
        Ok(copied) => Ok(copied == seen.size && seen.is_still(src)?),
        Err(e) if is_in_use(&e) || !seen.is_still(src)? => Ok(false),
        Err(e) => Err(e),
    }
}

/// Windows' sharing and lock violations: another program, the game maybe, holds the file.
fn is_in_use(e: &std::io::Error) -> bool {
    cfg!(windows) && matches!(e.raw_os_error(), Some(32 | 33))
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

/// Keeps only the file name part of a suggested name: the user picks the folder.
fn file_name_only(name: &str) -> String {
    let name: String = name
        .chars()
        .map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c })
        .collect();
    let name = name.trim().trim_matches('.');
    if name.is_empty() { "chronicle.md".into() } else { name.into() }
}

/// Shows Windows' "Save as" dialog for one file type, then writes `text` where the user
/// chose. Returns the path, or None when the dialog is cancelled. Nothing is written
/// without the user picking the place.
async fn save_with_dialog(
    window: &tauri::Window,
    suggested_name: &str,
    filter: (&str, &str),
    text: String,
) -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_parent(window)
        .set_file_name(file_name_only(suggested_name))
        .add_filter(filter.0, &[filter.1])
        .save_file()
        .await;
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file.path().to_path_buf();
    fs::write(&path, text).map_err(err)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// "Save as" for the Markdown export of a chronicle.
#[tauri::command]
async fn save_markdown_as(
    window: tauri::Window,
    suggested_name: String,
    text: String,
) -> Result<Option<String>, String> {
    save_with_dialog(&window, &suggested_name, ("Markdown", "md"), text).await
}

/// "Save as" for the export of a game's app data (chronicles, notes, tasks).
#[tauri::command]
async fn save_json_as(
    window: tauri::Window,
    suggested_name: String,
    text: String,
) -> Result<Option<String>, String> {
    save_with_dialog(&window, &suggested_name, ("JSON", "json"), text).await
}

/// An export file is a few megabytes at most; anything far larger is not one.
const MAX_IMPORT_BYTES: u64 = 64 * 1024 * 1024;

/// Shows Windows' "Open" dialog for a JSON file and returns its text, or None when the
/// dialog is cancelled. Only the file the user picked is read.
#[tauri::command]
async fn open_json_file(window: tauri::Window) -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .add_filter("JSON", &["json"])
        .pick_file()
        .await;
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file.path();
    if fs::metadata(path).map_err(err)?.len() > MAX_IMPORT_BYTES {
        return Err("the file is too large to be an export".into());
    }
    fs::read_to_string(path).map(Some).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RegistryGame {
    name: String,
    path: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct GameRegistry {
    /// Steam's install folder, wherever it is.
    steam_path: Option<String>,
    /// %ProgramData%, where the Epic Games launcher keeps its manifests.
    program_data: Option<String>,
    gog_games: Vec<RegistryGame>,
    /// Executables Windows recognized as games when they ran (Game Bar); may be stale.
    recognized_exes: Vec<String>,
    /// Programs in Windows' uninstall list that name their install folder (games and
    /// everything else: the core keeps only folders that look like a game).
    installed_programs: Vec<RegistryGame>,
}

/// Shows Windows' folder picker and returns the chosen folder, or None when cancelled.
/// Nothing is read or written: the path is only handed to the core.
#[tauri::command]
async fn pick_folder(window: tauri::Window) -> Option<String> {
    let picked = rfd::AsyncFileDialog::new().set_parent(&window).pick_folder().await?;
    Some(picked.path().to_string_lossy().into_owned())
}

#[cfg(windows)]
mod registry {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        HKEY, KEY_READ, RRF_RT_REG_SZ, RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW,
    };
    pub use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// String value `name` of `root\subkey`; None when missing.
    pub fn string(root: HKEY, subkey: &str, name: &str) -> Option<String> {
        let (subkey, name) = (wide(subkey), wide(name));
        let mut size: u32 = 0;
        // SAFETY: the first call only reports the size in bytes; the second writes at most
        // that many bytes into a buffer of at least that size.
        unsafe {
            let (flags, no_type) = (RRF_RT_REG_SZ, std::ptr::null_mut());
            let no_data = std::ptr::null_mut();
            if RegGetValueW(root, subkey.as_ptr(), name.as_ptr(), flags, no_type, no_data, &mut size) != ERROR_SUCCESS {
                return None;
            }
            let mut buffer = vec![0u16; (size as usize).div_ceil(2)];
            let data = buffer.as_mut_ptr().cast();
            if RegGetValueW(root, subkey.as_ptr(), name.as_ptr(), flags, no_type, data, &mut size) != ERROR_SUCCESS {
                return None;
            }
            let len = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
            Some(String::from_utf16_lossy(&buffer[..len]))
        }
    }

    /// Names of the subkeys of `root\path`; empty when the key is missing.
    pub fn subkeys(root: HKEY, path: &str) -> Vec<String> {
        let path = wide(path);
        let mut names = Vec::new();
        // SAFETY: the key handle is checked and closed; each name is written into a buffer
        // whose length in characters is passed along (key names are at most 255).
        unsafe {
            let mut key: HKEY = std::ptr::null_mut();
            if RegOpenKeyExW(root, path.as_ptr(), 0, KEY_READ, &mut key) != ERROR_SUCCESS {
                return names;
            }
            let mut buffer = [0u16; 256];
            use std::ptr::{null, null_mut};
            for index in 0.. {
                let mut len = buffer.len() as u32;
                let name = buffer.as_mut_ptr();
                let status = RegEnumKeyExW(key, index, name, &mut len, null(), null_mut(), null_mut(), null_mut());
                if status != ERROR_SUCCESS {
                    break;
                }
                names.push(String::from_utf16_lossy(&buffer[..len as usize]));
            }
            RegCloseKey(key);
        }
        names
    }
}

/// Where Windows and the launchers record installed games. Reads fixed registry keys only
/// (Steam's path, GOG's games, Windows' recognized games, Windows' uninstall list) and never
/// writes; takes no input.
#[tauri::command]
fn read_game_registry() -> GameRegistry {
    let mut found = GameRegistry {
        program_data: std::env::var("ProgramData").ok(),
        ..Default::default()
    };
    #[cfg(windows)]
    {
        use registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, string, subkeys};
        found.steam_path = string(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath");
        const GOG: &str = r"SOFTWARE\WOW6432Node\GOG.com\Games";
        for id in subkeys(HKEY_LOCAL_MACHINE, GOG) {
            let key = format!(r"{GOG}\{id}");
            let name = string(HKEY_LOCAL_MACHINE, &key, "gameName");
            let path = string(HKEY_LOCAL_MACHINE, &key, "path");
            if let (Some(name), Some(path)) = (name, path) {
                found.gog_games.push(RegistryGame { name, path });
            }
        }
        const RECOGNIZED: &str = r"System\GameConfigStore\Children";
        for id in subkeys(HKEY_CURRENT_USER, RECOGNIZED) {
            let key = format!(r"{RECOGNIZED}\{id}");
            if let Some(exe) = string(HKEY_CURRENT_USER, &key, "MatchedExeFullPath") {
                found.recognized_exes.push(exe);
            }
        }
        let uninstall = [
            (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        ];
        for (root, list) in uninstall {
            for id in subkeys(root, list) {
                let key = format!(r"{list}\{id}");
                let name = string(root, &key, "DisplayName");
                let path = string(root, &key, "InstallLocation").filter(|p| !p.trim().is_empty());
                if let (Some(name), Some(path)) = (name, path) {
                    found.installed_programs.push(RegistryGame { name, path });
                }
            }
        }
    }
    found
}

/// Whether a process with one of these executable names ("SkyrimSE.exe") is running.
/// Only reads the process list; names are compared without case.
#[tauri::command]
fn is_process_running(names: Vec<String>) -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
        };
        // SAFETY: the snapshot handle is checked, the entry is sized as the API requires and
        // the handle is closed before returning.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                return false;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut found = false;
            let mut more = Process32FirstW(snapshot, &mut entry) != 0;
            while more && !found {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let exe = String::from_utf16_lossy(&entry.szExeFile[..len]);
                found = names.iter().any(|name| name.eq_ignore_ascii_case(&exe));
                more = Process32NextW(snapshot, &mut entry) != 0;
            }
            CloseHandle(snapshot);
            found
        }
    }
    #[cfg(not(windows))]
    {
        let _ = names;
        false
    }
}

fn app_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path().app_data_dir().map_err(err)
}

/// Whether a path names another machine (or a device). Told from its text alone: merely
/// looking at such a path makes Windows connect and send the user's credentials.
fn is_network_path(path: &Path) -> bool {
    matches!(path.components().next(), Some(Component::Prefix(prefix))
        if !matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
}

/// Whether a link's target is a share of another machine. A volume without a letter, which
/// `is_network_path` would refuse too, is on this one.
fn is_on_a_share(target: &Path) -> bool {
    matches!(target.components().next(), Some(Component::Prefix(prefix))
        if matches!(prefix.kind(), Prefix::UNC(..) | Prefix::VerbatimUNC(..)))
}

/// As many links as Windows follows in one path.
const MAX_LINKS: usize = 63;

/// A path without its `.` and `..`, taken from its text alone, as Windows does before it opens one.
fn without_dots(path: &Path) -> PathBuf {
    path.components().fold(PathBuf::new(), |mut plain, part| {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                plain.pop();
            }
            _ => plain.push(part),
        }
        plain
    })
}

/// Whether following `path` leads to a share: each link, from the drive on, is read before it is
/// followed, as `is_network_path` explains. `read_link`: the target of a link, none for the rest.
fn leads_to_a_share(path: &Path, read_link: impl Fn(&Path) -> Option<PathBuf>) -> bool {
    let mut path = without_dots(path);
    for _ in 0..MAX_LINKS {
        if is_on_a_share(&path) {
            return true;
        }
        let mut from_drive: Vec<&Path> = path.ancestors().collect();
        from_drive.reverse();
        let Some((link, target)) = from_drive.into_iter().find_map(|part| Some((part, read_link(part)?))) else {
            return false;
        };
        let rest = path.strip_prefix(link).unwrap_or(Path::new(""));
        path = without_dots(&link.parent().unwrap_or(link).join(target).join(rest));
    }
    false // a loop: Windows fails to follow it
}

fn is_share_behind_links(path: &Path) -> bool {
    leads_to_a_share(path, |part| fs::read_link(part).ok())
}

/// A canonical path without the `\\?\` prefix the shell does not take; none on another machine.
fn without_prefix(canonical: PathBuf) -> Option<PathBuf> {
    let text = canonical.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if rest.starts_with(r"UNC\") => None,
        Some(rest) => Some(PathBuf::from(rest)),
        None => Some(canonical),
    }
}

/// Canonical form of an existing path, as `without_prefix` gives it.
fn plain_canonical(path: &Path) -> Result<PathBuf, String> {
    let refused = || "network paths are refused".to_string();
    if is_network_path(path) || is_share_behind_links(path) {
        return Err(refused());
    }
    without_prefix(fs::canonicalize(path).map_err(err)?).ok_or_else(refused)
}

/// Where a path that may not exist yet really is: the canonical form of its closest
/// existing folder, links followed, then the rest.
fn real_location(path: &Path) -> Result<PathBuf, String> {
    for ancestor in path.ancestors() {
        let base = match fs::canonicalize(ancestor) {
            Ok(base) => base,
            // A link to nowhere is not found either, yet writing there would follow it.
            Err(e) if e.kind() == ErrorKind::NotFound && fs::symlink_metadata(ancestor).is_err() => continue,
            Err(e) => return Err(err(e)),
        };
        let rest = path.strip_prefix(ancestor).map_err(err)?;
        if rest.components().any(|part| !matches!(part, Component::Normal(_))) {
            break;
        }
        return Ok(base.join(rest));
    }
    Err(format!("no such place: {}", path.display()))
}

/// Refuses to write anywhere but inside the app's data folder or a backup folder the user
/// set in config.json. Compared as given first, so that a path from elsewhere, on another
/// machine maybe, is not even looked at; then as they really are, against `..` and links.
/// A backup folder that is a whole drive is ignored: games would be in it.
fn check_writable(path: &Path, app_data: &Path) -> Result<(), String> {
    let mut roots: Vec<PathBuf> = backup_roots(app_data).into_iter().map(|(_, root)| root).collect();
    roots.push(app_data.to_path_buf());
    let is_inside = |root: &PathBuf| {
        path.is_absolute()
            && path.starts_with(root)
            && real_location(root).is_ok_and(|real_root| {
                real_root.parent().is_some()
                    && real_location(path).is_ok_and(|real| real != real_root && real.starts_with(&real_root))
            })
    };
    if roots.iter().any(is_inside) {
        return Ok(());
    }
    Err(format!(
        "refused to write outside the app's data and backup folders: {}",
        path.display()
    ))
}

/// Setting of every game for the folder of its save copies; its others name folders of the game.
const BACKUP_SETTING: &str = "backupRoot";

/// The games' settings the user filled in, from config.json: game's id, key, value.
fn game_settings(app_data: &Path) -> Vec<(String, String, String)> {
    let Ok(text) = fs::read_to_string(app_data.join("config.json")) else {
        return Vec::new();
    };
    let Ok(config) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    let Some(games) = config.get("gameSettings").and_then(|g| g.as_object()) else {
        return Vec::new();
    };
    games
        .iter()
        .filter_map(|(game, settings)| Some((game, settings.as_object()?)))
        .flat_map(|(game, settings)| {
            settings.iter().filter_map(move |(key, value)| Some((game.clone(), key.clone(), value.as_str()?.trim().to_string())))
        })
        .filter(|(_, _, value)| !value.is_empty())
        .collect()
}

/// The backup folders the user set in config.json, each with its game's id.
fn backup_roots(app_data: &Path) -> Vec<(String, PathBuf)> {
    game_settings(app_data)
        .into_iter()
        .filter(|(_, key, _)| key == BACKUP_SETTING)
        .map(|(game, _, root)| (game, PathBuf::from(root)))
        .collect()
}

/// Settings of the games' install folders. They may hold hundreds of thousands of files, and none
/// of the saves: links are not looked for in them. Those of a setting unknown here are.
const INSTALL_SETTINGS: [&str; 2] = ["gameDir", "gameDataDir"];

/// Where the games' own files really are, links followed: the folders of config.json and
/// `resolved`, which the page gives for the default ones, by setting; then all that a link inside
/// them leads to, as a profile's or an account's folder may be one. What is not there, or on another
/// machine, holds none of this PC's files; fails when it cannot be told where something is.
fn game_folders(app_data: &Path, resolved: &HashMap<String, String>) -> Result<Vec<PathBuf>, String> {
    let set = game_settings(app_data).into_iter().map(|(_, key, folder)| (key, folder));
    let mut places = Vec::new();
    for (key, folder) in set.chain(resolved.clone()) {
        let folder = PathBuf::from(folder);
        if key == BACKUP_SETTING || !folder.is_absolute() || is_network_path(&folder) {
            continue;
        }
        let Some(real) = place_of(&folder)? else {
            continue;
        };
        if !INSTALL_SETTINGS.contains(&key.as_str()) {
            add_linked_places(&real, &mut places)?;
        }
        places.push(real);
    }
    Ok(places)
}

fn not_located(e: std::io::Error) -> String {
    format!("a folder of the game cannot be located: {e}")
}

/// Where a folder or file of a game really is; none when it is not there, or on another machine.
fn place_of(path: &Path) -> Result<Option<PathBuf>, String> {
    if is_share_behind_links(path) {
        return Ok(None);
    }
    match fs::canonicalize(path) {
        Ok(canonical) => Ok(without_prefix(canonical)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(not_located(e)),
    }
}

/// Adds what the links at any depth of `folder` lead to, and those found there in turn.
fn add_linked_places(folder: &Path, places: &mut Vec<PathBuf>) -> Result<(), String> {
    let mut pending = vec![folder.to_path_buf()];
    while let Some(dir) = pending.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            // Gone since it was listed, or the target of a link to a file.
            Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => continue,
            Err(e) => return Err(not_located(e)),
        };
        for entry in entries {
            let entry = entry.map_err(not_located)?;
            let kind = entry.file_type().map_err(not_located)?;
            // Junctions included.
            if kind.is_symlink() {
                if let Some(real) = place_of(&entry.path())?.filter(|real| !places.contains(real)) {
                    pending.push(real.clone());
                    places.push(real);
                }
            } else if kind.is_dir() {
                pending.push(entry.path());
            }
        }
    }
    Ok(())
}

/// A copy of a save of `game` below its backup folder `root`, or what is left of one cut short.
fn is_copy_of(path: &Path, game: &str, root: &Path) -> bool {
    let Ok(below) = path.strip_prefix(root) else {
        return false;
    };
    let Some(parts) = below.iter().map(|part| part.to_str()).collect::<Option<Vec<_>>>() else {
        return false;
    };
    copies::may_go(game, &parts.join("/")) && path.is_file()
}

/// The default backup folders are inside it, each named after its game's id (`<app data>/backups/<id>`).
const DEFAULT_BACKUPS: &str = "backups";

/// What the recycle bin's guard compares a path with. All of it is canonical, but for `as_named`.
struct Places {
    /// The app's data folder and the backup folders: as the page names them, then canonical.
    as_named: Vec<(PathBuf, PathBuf)>,
    app_data: PathBuf,
    /// Those the user set, each with its game's id.
    backup_roots: Vec<(String, PathBuf)>,
    /// Where the games keep their own files: folders, or files a link leads to.
    game_folders: Vec<PathBuf>,
}

impl Places {
    fn read(app: &tauri::AppHandle, resolved: &HashMap<String, String>) -> Result<Self, String> {
        Self::below(app_data_dir(app)?, resolved)
    }

    /// `named`: the app's data folder, as the page names it.
    fn below(named: PathBuf, resolved: &HashMap<String, String>) -> Result<Self, String> {
        let app_data = plain_canonical(&named)?;
        let mut as_named = vec![(named, app_data.clone())];
        let mut roots = Vec::new();
        for (game, named) in backup_roots(&app_data) {
            let Ok(root) = plain_canonical(&named) else {
                continue;
            };
            as_named.push((named, root.clone()));
            roots.push((game, root));
        }
        let game_folders = game_folders(&app_data, resolved)?;
        Ok(Places { as_named, app_data, backup_roots: roots, game_folders })
    }

    /// The canonical form of a path in one of these folders. Fails when a link inside them leads to
    /// it: what would go is the file or folder at its end, which nobody asked about.
    fn locate(&self, path: &Path) -> Result<PathBuf, String> {
        let target = plain_canonical(path)?;
        let is_itself = self.as_named.iter().any(|(named, real)| {
            matches!((path.strip_prefix(named), target.strip_prefix(real)), (Ok(asked), Ok(found)) if asked == found)
        });
        is_itself.then_some(target).ok_or_else(|| "not in the app's folders, or reached through a link".into())
    }

    /// A backup folder that is a drive root or holds the app's data folder is ignored.
    fn usable_roots(&self) -> impl Iterator<Item = &(String, PathBuf)> {
        self.backup_roots.iter().filter(|(_, root)| root.parent().is_some() && !self.app_data.starts_with(root))
    }

    /// In a folder of a game, or holding one: a backup folder may overlap them, and the game's own
    /// saves then have the names of copies.
    fn is_of_a_game(&self, path: &Path) -> bool {
        self.game_folders.iter().any(|folder| path.starts_with(folder) || folder.starts_with(path))
    }

    /// The copy of a save, in the backup folder of its game.
    fn is_save_copy(&self, path: &Path) -> bool {
        let defaults = self.app_data.join(DEFAULT_BACKUPS);
        let default_game = path.strip_prefix(&defaults).ok().and_then(|below| below.iter().next()?.to_str());
        let is_copy = default_game.is_some_and(|game| is_copy_of(path, game, &defaults.join(game)))
            || self.usable_roots().any(|(game, root)| is_copy_of(path, game, root));
        is_copy && !self.is_of_a_game(path)
    }

    /// What may go to the recycle bin: the copy of a save; a folder of the app's data or directly
    /// inside a backup folder; a file in a subfolder of the app's data (never config.json and its
    /// neighbours), but for its default backup folders, where only copies may.
    fn may_trash(&self, path: &Path) -> bool {
        if !path.is_dir() {
            let is_app_file = path.starts_with(&self.app_data)
                && path.parent() != Some(&self.app_data)
                && !path.starts_with(self.app_data.join(DEFAULT_BACKUPS));
            return (is_app_file && !self.is_of_a_game(path)) || self.is_save_copy(path);
        }
        let is_app_folder = path.starts_with(&self.app_data) && path != self.app_data;
        let is_backup_folder = self.usable_roots().any(|(_, root)| path.parent() == Some(root));
        (is_app_folder || is_backup_folder) && !self.is_of_a_game(path)
    }
}

#[cfg(test)]
mod trash_tests {
    use super::*;

    /// A fresh folder tree in the temp folder: app data, a backup root, and an outsider.
    fn tree(name: &str) -> (PathBuf, PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("gamechronicle-trash-test-{name}"));
        let _ = fs::remove_dir_all(&base);
        for dir in ["app/skyrim-se/C", "app/cache", "backups/Brynja_0A1B2C3D", "elsewhere"] {
            fs::create_dir_all(base.join(dir)).unwrap();
        }
        fs::write(base.join("app/config.json"), "{}").unwrap();
        fs::write(base.join("app/cache/skyrim-se-names.json"), "{}").unwrap();
        let canonical = |p: &str| plain_canonical(&base.join(p)).unwrap();
        (canonical("app"), canonical("backups"), canonical(""))
    }

    #[test]
    fn allows_only_app_data_and_backup_subfolders() {
        let (app, backups, base) = tree("allow");
        let places = places(&app, "skyrim-se", &backups);
        let ok = |p: &Path| places.may_trash(&plain_canonical(p).unwrap());
        assert!(ok(&app.join("skyrim-se")));
        assert!(ok(&app.join("cache").join("skyrim-se-names.json")));
        assert!(ok(&backups.join("Brynja_0A1B2C3D")));
        assert!(!ok(&app));
        assert!(!ok(&app.join("config.json")));
        assert!(!ok(&backups));
        assert!(!ok(&base.join("elsewhere")));
        assert!(!ok(&app.join("skyrim-se").join("..").join("..").join("elsewhere")));
    }

    const COPY: &str = "shade/1790000000-GriffinRun.0.6.sav";
    const RACER: &str = "star-wars-galactic-racer";

    fn places(app: &Path, game: &str, root: &Path) -> Places {
        let as_named = [app, root].map(|folder| (folder.to_path_buf(), folder.to_path_buf())).into();
        Places { as_named, app_data: app.to_path_buf(), backup_roots: vec![(game.into(), root.to_path_buf())], game_folders: vec![] }
    }

    fn by_setting(folders: &[(&str, &str)]) -> HashMap<String, String> {
        folders.iter().map(|(key, folder)| (key.to_string(), folder.to_string())).collect()
    }

    /// A file at that place, with the folders it needs; its canonical path.
    fn write(path: PathBuf) -> PathBuf {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "save").unwrap();
        plain_canonical(&path).unwrap()
    }

    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
        // Symbolic links need a privilege. A slash would pass for an option of the command.
        let paths = [link, target].map(|path| path.to_string_lossy().replace('/', "\\"));
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).args(paths).output().unwrap();
        assert!(made.status.success());
    }

    /// The names are tested in `copies.rs`.
    #[test]
    fn allows_the_copy_of_a_save_in_its_games_backup_folder() {
        let (app, backups, base) = tree("copies");
        let copy = write(backups.join(COPY));
        assert!(places(&app, RACER, &backups).may_trash(&copy));
        assert!(!places(&app, "skyrim-se", &backups).may_trash(&copy));
        assert!(!places(&app, RACER, &base).may_trash(&copy)); // the folder holds the app's data
        assert!(!places(&app, RACER, &backups).may_trash(&write(base.join("elsewhere").join(COPY))));
        assert!(!places(&app, RACER, &backups).may_trash(&write(backups.join("unrelated/report_1790000000.save"))));
    }

    #[test]
    fn allows_only_copies_in_the_default_backup_folders() {
        let (app, _, _) = tree("defaults");
        let places = Places { backup_roots: vec![], ..places(&app, RACER, &app) };
        let folder = app.join("backups").join(RACER);
        assert!(places.may_trash(&write(folder.join(COPY))));
        assert!(!places.may_trash(&write(folder.join("shade/report.txt.1234-1790000000000000000.tmp"))));
        assert!(!places.may_trash(&write(app.join("backups/skyrim-se").join(COPY))));
        assert!(places.may_trash(&folder.join("shade"))); // a deleted game's
    }

    /// A live folder of the game inside a backup folder, or around it: its saves are named like copies.
    #[test]
    fn refuses_the_games_own_saves_whatever_their_names() {
        let (app, backups, base) = tree("live");
        let save = |id: &str| format!("Brynja_{id}/Saves/Save1_{id}_0_4272796E6A61_Inn_Cell_000101_20261201100000_3_1.ess");
        let (live, copy) = (write(backups.join(save("0A1B2C3D"))), write(backups.join(save("0A1B2C3E"))));
        // The app's data comes with the default folders, canonical or not.
        let with = |config: serde_json::Value, resolved: &[(&str, &str)]| {
            fs::write(app.join("config.json"), serde_json::json!({ "gameSettings": { "skyrim-se": config } }).to_string()).unwrap();
            Places { game_folders: game_folders(&app, &by_setting(resolved)).unwrap(), ..places(&app, "skyrim-se", &backups) }
        };
        let documents = backups.join("Brynja_0A1B2C3D").to_string_lossy().into_owned();
        let no_folder = with(serde_json::json!({ "backupRoot": "unused" }), &[]);
        assert!(no_folder.may_trash(&live)); // by its name alone
        for inside in [
            with(serde_json::json!({ "documentsDir": documents }), &[]),
            with(serde_json::json!({ "anyKey": documents.replace('\\', "/").to_uppercase() }), &[]),
            with(serde_json::json!({}), &[("documentsDir", &documents)]),
            with(serde_json::json!({}), &[("gameDir", &documents)]),
        ] {
            assert!(!inside.may_trash(&live));
            assert!(!inside.may_trash(live.parent().unwrap().parent().unwrap())); // the whole folder, with a deleted game
            assert!(inside.may_trash(&copy));
        }
        for around in [&base, &backups] {
            let around = with(serde_json::json!({ "documentsDir": around.to_string_lossy() }), &[]);
            assert!(!around.may_trash(&live) && !around.may_trash(&copy));
            assert!(!around.may_trash(&backups.join("Brynja_0A1B2C3E")));
        }
        // Not there, on another machine, or not a folder: nothing of this PC is in it.
        let elsewhere = with(serde_json::json!({ "documentsDir": base.join("gone").to_string_lossy(), "gameDir": r"\\server\share", "option": "yes" }), &[]);
        assert!(elsewhere.may_trash(&copy));
    }

    #[cfg(windows)]
    #[test]
    fn sees_a_share_behind_links_without_looking_at_it() {
        let links = HashMap::from([
            (r"C:\Games\far", r"\\server\share"),
            (r"C:\Games\verbatim", r"\\?\UNC\server\share"),
            (r"C:\Games\chain", r"D:\near"),
            (r"D:\near", r"..\Games\far"),
            (r"D:\Games", r"C:\Games"),
            (r"C:\Games\local", r"D:\Saves"),
            (r"C:\Games\volume", r"\\?\Volume{0a1b2c3d-0000-0000-0000-000000000000}\"),
            (r"C:\Games\loop", r"C:\Games\loop"),
        ]);
        let leads = |path: &str| {
            leads_to_a_share(Path::new(path), |part| {
                assert!(!is_on_a_share(part), "looked at {}", part.display());
                let is_past_a_share = part.parent().is_some_and(|dir| dir.ancestors().any(|dir| dir.ends_with("far") || dir.ends_with("verbatim")));
                assert!(!is_past_a_share, "followed {}", part.display());
                links.get(part.to_str().unwrap()).map(PathBuf::from)
            })
        };
        for path in [r"C:\Games\far", r"C:\Games\far\Saves\slot1", r"C:\Games\verbatim\Saves", r"C:\Games\chain\Saves", r"D:\Games\far", r"\\server\share\Saves"] {
            assert!(leads(path), "{path}");
        }
        for path in [r"C:\Games", r"C:\Games\local\slot1", r"C:\Games\volume\Saves", r"C:\Games\loop\Saves", r"C:\Games\far\..\Saves", r"C:\"] {
            assert!(!leads(path), "{path}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn finds_the_games_folders_through_links() {
        let (app, backups, base) = tree("live-link");
        let copy = write(backups.join(COPY));
        let link = base.join("documents");
        junction(&link, &backups);
        let folders = game_folders(&app, &by_setting(&[("saveDir", &link.join("shade").to_string_lossy())])).unwrap();
        assert!(!Places { game_folders: folders, ..places(&app, RACER, &backups) }.may_trash(&copy));
    }

    /// The folder of the setting is an ordinary one; that of the saves, a profile or an account is not.
    #[cfg(windows)]
    #[test]
    fn finds_the_saves_through_links_inside_the_games_folders() {
        for (i, (place, target)) in [
            ("Saves", "Brynja_0A1B2C3D/saves"),       // the live saves are the copies
            ("Saves/Profile", "Brynja_0A1B2C3D/saves"),
            ("account/slot0", "Brynja_0A1B2C3D"),     // around the copies
            ("account", ""),                          // around every copy
            ("Saves/linked", "../elsewhere/middle"),  // a link that leads to another one
        ].into_iter().enumerate() {
            let (app, backups, base) = tree(&format!("live-inside-{i}"));
            let copy = |id: &str| write(backups.join(format!("Brynja_{id}/saves/Save1_{id}_0_4272796E6A61_Inn_000101_20261201100000_3_1.ess")));
            let (live, other) = (copy("0A1B2C3D"), copy("0A1B2C3E"));
            let documents = base.join("documents");
            fs::create_dir_all(base.join("elsewhere/middle")).unwrap();
            junction(&base.join("elsewhere/middle/again"), &backups.join("Brynja_0A1B2C3D"));
            let link = documents.join(place);
            fs::create_dir_all(link.parent().unwrap()).unwrap();
            junction(&link, &plain_canonical(&backups.join(target)).unwrap());
            let folder = documents.to_string_lossy();
            for (config, resolved) in [
                (serde_json::json!({ "documentsDir": folder }), vec![]),
                (serde_json::json!({}), vec![("saveDir", &*folder)]),
            ] {
                fs::write(app.join("config.json"), serde_json::json!({ "gameSettings": { "skyrim-se": config } }).to_string()).unwrap();
                let game_folders = game_folders(&app, &by_setting(&resolved)).unwrap();
                let places = Places { game_folders, ..places(&app, "skyrim-se", &backups) };
                assert!(!places.may_trash(&live), "{place}");
                assert!(!places.may_trash(&backups.join("Brynja_0A1B2C3D")), "{place}"); // with a deleted game
                assert_eq!(places.may_trash(&other), !target.is_empty(), "{place}");
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn refuses_everything_when_a_folder_of_the_saves_cannot_be_located() {
        let (app, _, base) = tree("live-lost");
        let documents = base.join("documents");
        let folders = || game_folders(&app, &by_setting(&[("documentsDir", &documents.to_string_lossy())]));
        fs::create_dir_all(documents.join("Saves")).unwrap();
        // To nowhere: no save is there. Round and round: where it leads cannot be told.
        junction(&documents.join("Saves/gone"), &base.join("gone"));
        assert_eq!(folders().unwrap(), vec![plain_canonical(&documents).unwrap()]);
        for (link, target) in [("documents/Saves/round", "one"), ("one", "two"), ("two", "one")] {
            junction(&base.join(link), &base.join(target));
        }
        assert!(folders().is_err());
        fs::remove_dir(documents.join("Saves/round")).unwrap();
        assert!(folders().is_ok());

        // A folder this user may not look into.
        let closed = documents.join("Saves/closed");
        fs::create_dir(&closed).unwrap();
        let rights = |change: &[&str]| {
            assert!(std::process::Command::new("icacls").arg(&closed).args(change).output().unwrap().status.success());
        };
        rights(&["/deny", "*S-1-1-0:(RD)"]);
        let refused = folders();
        rights(&["/reset"]);
        assert!(refused.is_err());
    }

    #[cfg(windows)]
    #[test]
    fn a_share_is_known_from_a_links_target() {
        for (target, expected) in [(r"\\server\share\Saves", true), (r"\\?\UNC\server\share", true), (r"D:\Saves", false), (r"..\Saves", false), (r"\\?\Volume{0a1b2c3d}\Saves", false)] {
            assert_eq!(is_on_a_share(Path::new(target)), expected, "{target}");
        }
    }

    #[test]
    fn refuses_a_folder_named_like_a_copy() {
        let (app, backups, _) = tree("folder");
        let folder = backups.join(COPY);
        fs::create_dir_all(&folder).unwrap();
        assert!(!places(&app, RACER, &backups).may_trash(&plain_canonical(&folder).unwrap()));
    }

    #[cfg(windows)]
    #[test]
    fn refuses_a_copy_reached_through_a_link() {
        let (app, backups, base) = tree("link");
        let own = base.join("elsewhere");
        let name = COPY.strip_prefix("shade/").unwrap();
        fs::write(own.join(name), "save").unwrap();
        let link = backups.join("shade");
        junction(&link, &own);
        let target = plain_canonical(&link.join(name)).unwrap();
        assert!(!places(&app, RACER, &backups).may_trash(&target));
    }

    /// A copy that is really there goes by its own name only: the check of the story was made with it.
    #[cfg(windows)]
    #[test]
    fn refuses_what_a_link_inside_its_folders_leads_to() {
        let (app, backups, base) = tree("alias");
        let copy = write(backups.join(COPY));
        let named = base.join("my backups");
        junction(&named, &backups);
        junction(&backups.join("alias"), &backups.join("shade"));
        junction(&backups.join("round"), &backups);
        junction(&app.join("other-game"), &app.join("skyrim-se"));
        let config = serde_json::json!({ "gameSettings": { RACER: { "backupRoot": named.to_string_lossy() } } });
        fs::write(app.join("config.json"), config.to_string()).unwrap();
        let places = Places::below(app.clone(), &HashMap::new()).unwrap();
        // The backup folder itself may be a link: the user named it.
        assert_eq!(places.locate(&named.join(COPY)).unwrap(), copy);
        assert!(places.is_save_copy(&copy));
        assert_eq!(places.locate(&app.join("skyrim-se")).unwrap(), app.join("skyrim-se"));
        for alias in [named.join("alias/1790000000-GriffinRun.0.6.sav"), named.join("round").join(COPY), named.join("alias"), app.join("other-game")] {
            assert!(alias.exists());
            assert!(places.locate(&alias).is_err(), "{}", alias.display());
        }
        assert!(places.locate(&named.join("shade/../alias")).is_err());
        assert!(places.locate(&base.join("elsewhere")).is_err());
    }

    #[test]
    fn ignores_backup_roots_that_hold_the_app_data() {
        let (app, _, base) = tree("roots");
        assert!(!places(&app, RACER, &base).may_trash(&base.join("elsewhere")));
    }
}

#[cfg(test)]
mod write_tests {
    use super::*;

    /// The app's data folder with a config.json naming the backup folder, in the temp folder.
    fn app_data(name: &str, backup_root: impl Fn(&Path) -> PathBuf) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("gamechronicle-write-test-{name}"));
        let _ = fs::remove_dir_all(&base);
        for dir in ["app", "game"] {
            fs::create_dir_all(base.join(dir)).unwrap();
        }
        let config = serde_json::json!({ "gameSettings": { "some-game": { "backupRoot": backup_root(&base) } } });
        fs::write(base.join("app").join("config.json"), config.to_string()).unwrap();
        (base.join("app"), base)
    }

    #[test]
    fn allows_only_app_data_and_backup_folders() {
        let (app, base) = app_data("allow", |base| base.join("backups"));
        let ok = |path: PathBuf| check_writable(&path, &app).is_ok();
        assert!(ok(app.join("config.json")));
        assert!(ok(app.join("skyrim-se").join("0A1B2C3D").join("notes.json")));
        // The backup folder does not exist before the first backup.
        assert!(ok(base.join("backups").join("Brynja_0A1B2C3D").join("Save1.ess")));
        assert!(!ok(base.join("backups")));
        assert!(!ok(base.join("game").join("Save1.ess")));
        assert!(!ok(base.join("backups-elsewhere").join("Save1.ess")));
        assert!(!ok(app.join("..").join("game").join("Save1.ess")));
        assert!(!ok(app.join("new").join("..").join("..").join("game").join("Save1.ess")));
        assert!(!ok(PathBuf::from("config.json")));
        assert!(!ok(PathBuf::from(r"\\server\share\Save1.ess")));
    }

    #[cfg(windows)]
    #[test]
    fn refuses_links_that_lead_elsewhere() {
        let (app, base) = app_data("links", |base| base.join("backups"));
        let game = base.join("game");
        let out = app.join("out");
        // A junction, as symbolic links need a privilege.
        let status = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([&out, &game])
            .output()
            .unwrap()
            .status;
        assert!(status.success());
        assert!(check_writable(&out.join("Save1.ess"), &app).is_err());
        // The same link, now to nowhere.
        fs::remove_dir(&game).unwrap();
        assert!(check_writable(&out, &app).is_err());
        assert!(check_writable(&out.join("Save1.ess"), &app).is_err());
    }

    /// As the app sees it: Windows keeps what a folder's list says apart from the file.
    fn seen(path: &Path) -> SeenFile {
        let name = path.file_name().unwrap().to_string_lossy();
        let list = list_dir(path.parent().unwrap().to_string_lossy().into_owned()).unwrap();
        let entry = list.into_iter().find(|e| e.name == name).unwrap();
        SeenFile { size: entry.size, mtime_ms: entry.mtime_ms }
    }

    #[test]
    fn copies_a_save_whole_or_not_at_all() {
        let (_, base) = app_data("copy", |base| base.join("backups"));
        let src = base.join("game").join("Save1.ess");
        let copy = base.join("backups").join("Brynja_0A1B2C3D").join("Save1.ess");
        let tmp = staging_file(&copy);
        fs::write(&src, "first save").unwrap();
        let first = seen(&src);
        assert!(copy_as_seen(&src, &copy, &tmp, &first).unwrap());
        assert_eq!(fs::read_to_string(&copy).unwrap(), "first save");

        // The game has replaced the save since it was listed: the copy made stays.
        fs::write(&src, "the save that follows").unwrap();
        assert!(!copy_as_seen(&src, &copy, &tmp, &first).unwrap());
        assert_eq!(fs::read_to_string(&copy).unwrap(), "first save");
        // The same, found once the copy is made.
        assert!(!copy_unchanged(&src, &tmp, &first).unwrap());

        // The file of another copy under way is left to it.
        assert!(copy_as_seen(&src, &copy, &tmp, &seen(&src)).is_err());
        assert!(tmp.exists());
        fs::remove_file(&tmp).unwrap();

        // One cut short is replaced.
        fs::write(&copy, "the sa").unwrap();
        assert!(copy_as_seen(&src, &copy, &tmp, &seen(&src)).unwrap());
        assert_eq!(fs::read_to_string(&copy).unwrap(), "the save that follows");
        assert!(!tmp.exists());

        // Of the same size, but written at another time.
        let mut older = seen(&src);
        older.mtime_ms -= 1.0;
        assert!(!copy_as_seen(&src, &copy, &tmp, &older).unwrap());

        // Gone before the copy, then as it is made.
        let last = seen(&src);
        fs::remove_file(&src).unwrap();
        assert!(!copy_as_seen(&src, &copy, &tmp, &last).unwrap());
        assert!(!copy_unchanged(&src, &tmp, &last).unwrap());
        assert!(copy.exists() && !tmp.exists());
    }

    #[test]
    fn a_copy_that_cannot_be_written_is_an_error() {
        let (_, base) = app_data("unwritable", |base| base.join("backups"));
        let src = base.join("game").join("Save1.ess");
        fs::write(&src, "a save").unwrap();
        // A file where the folder should be, then no folder at all.
        fs::write(base.join("backups"), "").unwrap();
        let copy = base.join("backups").join("Save1.ess");
        assert!(copy_as_seen(&src, &copy, &staging_file(&copy), &seen(&src)).is_err());
        assert!(copy_unchanged(&src, &base.join("nowhere").join("Save1.ess"), &seen(&src)).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn a_save_the_game_holds_waits_for_the_next_backup() {
        use std::os::windows::fs::OpenOptionsExt;
        let (_, base) = app_data("held", |base| base.join("backups"));
        let src = base.join("game").join("Save1.ess");
        let copy = base.join("backups").join("Save1.ess");
        let tmp = staging_file(&copy);
        fs::write(&src, "a save").unwrap();
        let listed = seen(&src);
        let held = fs::OpenOptions::new().read(true).share_mode(0).open(&src).unwrap();
        assert!(!copy_as_seen(&src, &copy, &tmp, &listed).unwrap());
        assert!(!copy.exists() && !tmp.exists());
        drop(held);
        assert!(copy_as_seen(&src, &copy, &tmp, &listed).unwrap());
    }

    #[test]
    fn ignores_a_backup_folder_that_is_a_whole_drive() {
        let (app, base) = app_data("drive", |base| base.ancestors().last().unwrap().to_path_buf());
        assert!(check_writable(&base.join("game").join("Save1.ess"), &app).is_err());
        assert!(check_writable(&app.join("config.json"), &app).is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn network_paths_are_known_from_their_text() {
        for path in [r"\\server\share\Game", "//server/share/Game", r"\\?\UNC\server\share\Game", r"\\.\COM1"] {
            assert!(is_network_path(Path::new(path)), "{path}");
        }
        for path in [r"C:\Games", r"\\?\C:\Games", "Games"] {
            assert!(!is_network_path(Path::new(path)), "{path}");
        }
    }
}

#[cfg(windows)]
fn send_to_recycle_bin(paths: &[PathBuf]) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FOF_WANTNUKEWARNING,
        SHFILEOPSTRUCTW, SHFileOperationW,
    };
    // A list of paths, each ending with a null, and one more null at the end.
    let mut from: Vec<u16> = Vec::new();
    for path in paths {
        from.extend(path.as_os_str().encode_wide());
        from.push(0);
    }
    from.push(0);
    // SAFETY: the structure is zeroed then filled as the API requires; `from` outlives the call.
    unsafe {
        let mut operation: SHFILEOPSTRUCTW = std::mem::zeroed();
        operation.wFunc = FO_DELETE;
        operation.pFrom = from.as_ptr();
        // Asks before deleting for good anything the recycle bin cannot take.
        operation.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT | FOF_WANTNUKEWARNING) as _;
        let status = SHFileOperationW(&mut operation);
        if status != 0 || operation.fAnyOperationsAborted != 0 {
            return Err(format!("could not move to the recycle bin (code {status})"));
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn send_to_recycle_bin(_paths: &[PathBuf]) -> Result<(), String> {
    Err("the recycle bin is only supported on Windows".into())
}

/// Which of `paths` are save copies `move_to_trash` would take. Only looks. `game_folders`: see
/// `move_to_trash`.
#[tauri::command]
async fn removable_copies(
    app: tauri::AppHandle,
    paths: Vec<String>,
    game_folders: HashMap<String, String>,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let places = Places::read(&app, &game_folders)?;
        let is_removable = |path: &String| places.locate(Path::new(path)).is_ok_and(|target| places.is_save_copy(&target));
        Ok(paths.into_iter().filter(is_removable).collect())
    })
    .await
    .map_err(err)?
}

/// Moves a deleted game's files, or save copies, to the recycle bin. Refuses the whole list if one
/// path is missing, reached through a link or outside what `Places::may_trash` allows, so nothing arbitrary can be deleted.
/// `game_folders`: the game's own, by setting, as the page found them, on top of those of
/// config.json, which lacks the default ones. They only add to what is refused.
#[tauri::command]
async fn move_to_trash(app: tauri::AppHandle, paths: Vec<String>, game_folders: HashMap<String, String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let places = Places::read(&app, &game_folders)?;
        let mut targets = Vec::new();
        for path in &paths {
            let target = places.locate(Path::new(path)).map_err(|e| format!("refused to delete {path}: {e}"))?;
            if !places.may_trash(&target) {
                return Err(format!("refused to delete {path}"));
            }
            targets.push(target);
        }
        if targets.is_empty() {
            return Ok(());
        }
        send_to_recycle_bin(&targets)
    })
    .await
    .map_err(err)?
}

/// Size asked of the shell for a game's icon; smaller icons come scaled up.
const ICON_SIZE: u32 = 256;

/// An icon may only come from an existing `.exe` on a local drive: the path is never run,
/// and a network path would make Windows connect to another machine.
fn icon_source(path: &str) -> Result<PathBuf, String> {
    let target = plain_canonical(Path::new(path))?;
    let is_exe = target.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("exe"));
    if !is_exe || !target.is_file() {
        return Err(format!("not an executable: {path}"));
    }
    Ok(target)
}

#[cfg(test)]
mod icon_tests {
    use super::*;

    #[test]
    fn accepts_only_existing_executables() {
        let base = std::env::temp_dir().join("gamechronicle-icon-test");
        fs::create_dir_all(base.join("Game.exe.d")).unwrap();
        fs::write(base.join("Game.exe"), "").unwrap();
        fs::write(base.join("notes.txt"), "").unwrap();
        let path = |name: &str| base.join(name).to_string_lossy().into_owned();
        assert!(icon_source(&path("Game.exe")).is_ok());
        assert!(icon_source(&path("notes.txt")).is_err());
        assert!(icon_source(&path("Missing.exe")).is_err());
        assert!(icon_source(&path("Game.exe.d")).is_err());
        assert!(icon_source(r"\\server\share\Game.exe").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn reads_the_icon_of_a_windows_program() {
        let root = std::env::var("SystemRoot").unwrap();
        let (width, height, pixels) = read_exe_icon(&icon_source(&format!(r"{root}\explorer.exe")).unwrap()).unwrap();
        assert!(width > 0 && height > 0);
        assert_eq!(pixels.len(), (width * height * 4) as usize);
        assert!(pixels.chunks_exact(4).any(|p| p[3] == 255));
    }
}

/// Pixels of an executable's main icon: width, height, then RGBA rows from the top.
#[cfg(windows)]
fn read_exe_icon(path: &Path) -> Result<(u32, u32, Vec<u8>), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, DeleteObject, GetDC, GetDIBits, GetObjectW,
        HBITMAP, HDC, ReleaseDC,
    };
    use windows_sys::Win32::UI::Shell::SHDefExtractIconW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO};

    /// 32-bit BGRA rows of a bitmap, top row first.
    unsafe fn bits(dc: HDC, bitmap: HBITMAP, width: i32, height: i32) -> Option<Vec<u8>> {
        let mut info: BITMAPINFO = unsafe { std::mem::zeroed() };
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..unsafe { std::mem::zeroed() }
        };
        let mut pixels = vec![0u8; (width * height * 4) as usize];
        let lines = unsafe {
            GetDIBits(dc, bitmap, 0, height as u32, pixels.as_mut_ptr().cast(), &mut info, DIB_RGB_COLORS)
        };
        (lines == height).then_some(pixels)
    }

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    // SAFETY: every handle is checked before use and released before returning; buffers
    // are sized from the bitmap's own dimensions.
    unsafe {
        let mut icon = std::ptr::null_mut();
        let status = SHDefExtractIconW(wide.as_ptr(), 0, 0, &mut icon, std::ptr::null_mut(), ICON_SIZE);
        if status != 0 || icon.is_null() {
            return Err("no icon in this executable".into());
        }
        let mut info: ICONINFO = std::mem::zeroed();
        let has_info = GetIconInfo(icon, &mut info) != 0;
        DestroyIcon(icon);
        if !has_info {
            return Err("unreadable icon".into());
        }
        let result = (|| {
            if info.hbmColor.is_null() {
                return Err("monochrome icon".to_string());
            }
            let mut bitmap: BITMAP = std::mem::zeroed();
            let size = std::mem::size_of::<BITMAP>() as i32;
            if GetObjectW(info.hbmColor, size, (&mut bitmap as *mut BITMAP).cast()) == 0 {
                return Err("unreadable icon bitmap".to_string());
            }
            let (width, height) = (bitmap.bmWidth, bitmap.bmHeight);
            if width <= 0 || height <= 0 || width > 1024 || height > 1024 {
                return Err("unexpected icon size".to_string());
            }
            let dc = GetDC(std::ptr::null_mut());
            let color = bits(dc, info.hbmColor, width, height);
            let mask = bits(dc, info.hbmMask, width, height);
            ReleaseDC(std::ptr::null_mut(), dc);
            let mut pixels = color.ok_or("unreadable icon pixels")?;
            // Old icons have no alpha: their mask says which pixels are transparent.
            let has_alpha = pixels.chunks_exact(4).any(|p| p[3] != 0);
            for (i, pixel) in pixels.chunks_exact_mut(4).enumerate() {
                pixel.swap(0, 2); // BGRA -> RGBA
                if !has_alpha {
                    let is_transparent = mask.as_ref().is_some_and(|m| m[i * 4] != 0);
                    pixel[3] = if is_transparent { 0 } else { 255 };
                }
            }
            Ok((width as u32, height as u32, pixels))
        })();
        DeleteObject(info.hbmColor);
        DeleteObject(info.hbmMask);
        result
    }
}

#[cfg(not(windows))]
fn read_exe_icon(_path: &Path) -> Result<(u32, u32, Vec<u8>), String> {
    Err("executable icons are only read on Windows".into())
}

/// The main icon of a game's executable, for its tile when no launcher has an image:
/// width and height (u32, little-endian), then RGBA pixels. The file is read by the
/// shell as a resource, never started.
#[tauri::command]
async fn exe_icon(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (width, height, pixels) = read_exe_icon(&icon_source(&path)?)?;
        let mut bytes = Vec::with_capacity(8 + pixels.len());
        bytes.extend_from_slice(&width.to_le_bytes());
        bytes.extend_from_slice(&height.to_le_bytes());
        bytes.extend_from_slice(&pixels);
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(err)?
}

/// Limits on what `oodle_decompress` accepts: a game archive block is 64 KiB to 256 KiB.
const OODLE_MAX_BLOCKS: usize = 1 << 16;
const OODLE_MAX_BLOCK_SIZE: usize = 4 << 20;
const OODLE_MAX_TOTAL_SIZE: usize = 256 << 20;

fn read_u32(bytes: &[u8], at: usize) -> Result<usize, String> {
    let field = bytes
        .get(at..at + 4)
        .ok_or("Oodle request truncated")?;
    Ok(u32::from_le_bytes([field[0], field[1], field[2], field[3]]) as usize)
}

/// Decompresses the blocks of an `oodle_decompress` request (see there for the layout).
fn oodle_blocks(body: &[u8]) -> Result<Vec<u8>, String> {
    let count = read_u32(body, 0)?;
    if count > OODLE_MAX_BLOCKS {
        return Err("too many Oodle blocks".into());
    }
    let mut sizes = Vec::with_capacity(count);
    let mut total = 0usize;
    for i in 0..count {
        let compressed = read_u32(body, 4 + i * 8)?;
        let size = read_u32(body, 8 + i * 8)?;
        if size > OODLE_MAX_BLOCK_SIZE {
            return Err("Oodle block too large".into());
        }
        total += size;
        sizes.push((compressed, size));
    }
    if total > OODLE_MAX_TOTAL_SIZE {
        return Err("Oodle data too large".into());
    }
    let mut output = vec![0u8; total];
    let mut at = 4 + count * 8;
    let mut written = 0usize;
    for (i, (compressed, size)) in sizes.into_iter().enumerate() {
        let input = body
            .get(at..at + compressed)
            .ok_or("Oodle request truncated")?;
        let target = &mut output[written..written + size];
        let got = oozextract::Extractor::new()
            .read_from_slice(input, target)
            .map_err(|e| format!("Oodle block {i}: {e:?}"))?;
        if got != size {
            return Err(format!("Oodle block {i}: {got} bytes instead of {size}"));
        }
        at += compressed;
        written += size;
    }
    if at != body.len() {
        return Err("Oodle request has trailing bytes".into());
    }
    Ok(output)
}

/// Decompresses Oodle blocks taken from a game's archive (Star Wars Galactic Racer's
/// texts). The raw request body is a u32 block count, then per block its compressed and
/// decompressed sizes (u32 each), then the compressed blocks one after the other; the
/// answer is the decompressed blocks, concatenated. Memory only: no path, no file, nothing
/// run.
#[tauri::command]
async fn oodle_decompress(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("oodle_decompress expects raw bytes".into());
    };
    let body = body.clone();
    tauri::async_runtime::spawn_blocking(move || oodle_blocks(&body).map(tauri::ipc::Response::new))
        .await
        .map_err(err)?
}

#[cfg(test)]
mod oodle_tests {
    use super::*;

    /// A request holding the given blocks: (compressed bytes, decompressed size).
    fn request(blocks: &[(&[u8], usize)]) -> Vec<u8> {
        let mut body = (blocks.len() as u32).to_le_bytes().to_vec();
        for (data, size) in blocks {
            body.extend_from_slice(&(data.len() as u32).to_le_bytes());
            body.extend_from_slice(&(*size as u32).to_le_bytes());
        }
        for (data, _) in blocks {
            body.extend_from_slice(data);
        }
        body
    }

    /// A Kraken block stored without compression (header 0x4C 0x06, then the bytes).
    fn stored(bytes: &[u8]) -> Vec<u8> {
        let mut block = vec![0x4C, 0x06];
        block.extend_from_slice(bytes);
        block
    }

    #[test]
    fn concatenates_the_decompressed_blocks() {
        let (a, b) = (stored(b"Brynja "), stored(b"rides"));
        assert_eq!(oodle_blocks(&request(&[(&a, 7), (&b, 5)])).unwrap(), b"Brynja rides");
    }

    #[test]
    fn rejects_malformed_requests() {
        let a = stored(b"Brynja");
        assert!(oodle_blocks(&[1, 0]).is_err());
        let mut truncated = request(&[(&a, 6)]);
        truncated.pop();
        assert!(oodle_blocks(&truncated).is_err());
        let mut trailing = request(&[(&a, 6)]);
        trailing.push(0);
        assert!(oodle_blocks(&trailing).is_err());
        assert!(oodle_blocks(&request(&[(&a, OODLE_MAX_BLOCK_SIZE + 1)])).is_err());
        assert!(oodle_blocks(&request(&[(&[0xFF, 0xFF, 0xFF], 6)])).is_err());
    }
}

/// A folder shown in the explorer must be an existing folder on a local drive: a file
/// could be a program, and a network path would make Windows connect to another machine.
fn folder_target(path: &str) -> Result<PathBuf, String> {
    let target = plain_canonical(Path::new(path))?;
    if !target.is_dir() {
        return Err(format!("not a folder: {path}"));
    }
    Ok(target)
}

#[cfg(test)]
mod folder_tests {
    use super::*;

    #[test]
    fn accepts_only_existing_folders() {
        let base = std::env::temp_dir().join("gamechronicle-folder-test");
        fs::create_dir_all(base.join("Game")).unwrap();
        fs::write(base.join("Game.exe"), "").unwrap();
        let path = |name: &str| base.join(name).to_string_lossy().into_owned();
        assert!(folder_target(&path("Game")).is_ok());
        assert!(folder_target(&path("Game.exe")).is_err());
        assert!(folder_target(&path("Missing")).is_err());
        assert!(folder_target(r"\\server\share\Game").is_err());
    }
}

/// Asks the Windows shell to act on a target. Callers check the target: a program passed
/// here would run.
#[cfg(windows)]
pub(crate) fn shell_execute(verb: &str, target: &std::ffi::OsStr) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let wide = |text: &std::ffi::OsStr| text.encode_wide().chain([0]).collect::<Vec<u16>>();
    let verb = wide(verb.as_ref());
    let target = wide(target);
    // SAFETY: both strings are null-terminated and outlive the call; COM is set up for
    // this thread as the shell asks, and released after.
    let code = unsafe {
        let com = CoInitializeEx(std::ptr::null(), (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as _);
        let result = ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        );
        if com >= 0 {
            CoUninitialize();
        }
        result as isize
    };
    // ShellExecute reports success with a value above 32.
    if code <= 32 {
        return Err(format!("Windows could not open it (code {code})"));
    }
    Ok(())
}

#[cfg(not(windows))]
pub(crate) fn shell_execute(_verb: &str, _target: &std::ffi::OsStr) -> Result<(), String> {
    Err("only Windows can open this".into())
}

/// Shows a game's install folder in the Windows explorer. Only an existing local folder
/// is accepted (`folder_target`), so no file can be opened or started this way.
#[tauri::command]
async fn open_folder(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || shell_execute("explore", folder_target(&path)?.as_os_str()))
        .await
        .map_err(err)?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Size, position and maximized state come back at the next launch (window-state
    // plugin, Rust side only: no permission for the page). Its file lives in the app
    // data folder; a position on a monitor that is gone falls back to the main one.
    use tauri_plugin_window_state::StateFlags;
    let window_state = tauri_plugin_window_state::Builder::default()
        .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
        .build();
    tauri::Builder::default()
        // First: a second launch only brings this window back (its arguments are ignored).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_main(app)))
        .plugin(window_state)
        .manage(tray::Tray::default())
        // With the notification area icon, the close button hides the window: the app
        // keeps watching the games, and the icon brings it back or quits.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if tray::hides_on_close(tauri::Manager::app_handle(window)) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_dir,
            read_bytes,
            write_text,
            copy_file,
            path_exists,
            claude::run_claude,
            claude::claude_version,
            claude::cancel_claude,
            save_markdown_as,
            save_json_as,
            open_json_file,
            pick_folder,
            read_game_registry,
            removable_copies,
            move_to_trash,
            is_process_running,
            exe_icon,
            open_folder,
            links::open_link,
            links::has_component_licenses,
            oodle_decompress,
            server::server_list,
            server::server_chat,
            server::cancel_server_chat,
            server::set_server_key,
            server::has_server_key,
            tray::set_tray,
            tray::set_tray_tooltip,
            tray::show_window,
            tray::quit_app,
            notifications::show_notification,
            notifications::update_notification,
            notifications::hide_notification,
            notifications::notification_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

//! The icon in Windows' notification area, there while the user wants the window's close
//! button to hide the app rather than quit it. Its texts come from the page, in the
//! interface's language; its menu only shows the window or tells the page what was
//! picked ("tray" event), which decides the rest.

use serde::Deserialize;
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};

const TRAY_ID: &str = "main";
const OPEN: &str = "open";
const UPDATE: &str = "update";
const QUIT: &str = "quit";
/// Windows keeps 127 UTF-16 units of a notification icon's tooltip, plus its end.
const MAX_TOOLTIP_UNITS: usize = 127;
/// Menu entries are short words; anything longer did not come from the interface texts.
const MAX_LABEL_CHARS: usize = 64;

/// The icon while it is shown; the close button hides the window only then.
#[derive(Default)]
pub struct Tray(Mutex<Option<TrayIcon>>);

impl Tray {
    fn lock(&self) -> MutexGuard<'_, Option<TrayIcon>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Texts of the icon, in the interface's language.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayTexts {
    tooltip: String,
    open: String,
    update: String,
    quit: String,
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// A menu entry: one line, no control characters, bounded.
fn label(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(MAX_LABEL_CHARS).collect()
}

/// A tooltip: line breaks kept, other control characters dropped, cut to what Windows keeps.
fn tooltip(text: &str) -> String {
    let mut units = 0;
    text.chars()
        .filter(|c| *c == '\n' || !c.is_control())
        .take_while(|c| {
            units += c.len_utf16();
            units <= MAX_TOOLTIP_UNITS
        })
        .collect()
}

/// Brings the window back, restored and in front.
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Whether the close button hides the window: the icon is there to bring it back.
pub fn hides_on_close(app: &AppHandle) -> bool {
    app.state::<Tray>().lock().is_some()
}

fn menu(app: &AppHandle, texts: &TrayTexts) -> tauri::Result<Menu<tauri::Wry>> {
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, OPEN, label(&texts.open), true, None::<&str>)?,
            &MenuItem::with_id(app, UPDATE, label(&texts.update), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, QUIT, label(&texts.quit), true, None::<&str>)?,
        ],
    )
}

/// Shows the icon with these texts, or removes it (`None`): the close button then quits again.
#[tauri::command]
pub fn set_tray(app: AppHandle, tray: State<'_, Tray>, texts: Option<TrayTexts>) -> Result<(), String> {
    let mut icon = tray.lock();
    let Some(texts) = texts else {
        if icon.take().is_some() {
            app.remove_tray_by_id(TRAY_ID);
        }
        return Ok(());
    };
    let menu = menu(&app, &texts).map_err(err)?;
    if let Some(existing) = icon.as_ref() {
        existing.set_menu(Some(menu)).map_err(err)?;
        return existing.set_tooltip(Some(tooltip(&texts.tooltip))).map_err(err);
    }
    let image = app.default_window_icon().cloned().ok_or("the app has no icon")?;
    let built = TrayIconBuilder::with_id(TRAY_ID)
        .icon(image)
        .tooltip(tooltip(&texts.tooltip))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => show_main(app),
            UPDATE => {
                let _ = app.emit("tray", UPDATE);
            }
            QUIT => {
                let _ = app.emit("tray", QUIT);
            }
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(icon.app_handle());
            }
        })
        .build(&app)
        .map_err(err)?;
    *icon = Some(built);
    Ok(())
}

/// What the icon's tooltip says (the app's name, then what it is doing).
#[tauri::command]
pub fn set_tray_tooltip(tray: State<'_, Tray>, text: String) -> Result<(), String> {
    match tray.lock().as_ref() {
        Some(icon) => icon.set_tooltip(Some(tooltip(&text))).map_err(err),
        None => Ok(()),
    }
}

/// Brings the window back from the notification area, for the page to ask something.
#[tauri::command]
pub fn show_window(app: AppHandle) {
    show_main(&app);
}

/// Quits the app; the page asks first when an update is under way.
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tooltip_keeps_lines_and_stops_where_windows_does() {
        assert_eq!(tooltip("Game Chronicle\nà jour\u{7}"), "Game Chronicle\nà jour");
        assert_eq!(tooltip(&"é".repeat(200)).chars().count(), MAX_TOOLTIP_UNITS);
        // A character outside the BMP takes two units and is never cut in half.
        assert_eq!(tooltip(&"😀".repeat(100)).chars().count(), MAX_TOOLTIP_UNITS / 2);
    }

    #[test]
    fn label_is_one_bounded_line() {
        assert_eq!(label("Ouvrir\n"), "Ouvrir");
        assert_eq!(label(&"x".repeat(100)).len(), MAX_LABEL_CHARS);
    }
}

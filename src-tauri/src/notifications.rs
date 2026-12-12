//! Windows notifications about the chronicles' updates. The page gives their texts, in the
//! interface's language, and a tag; the notification is built here, as text only (no image,
//! no address, no button), so the page cannot make Windows open or fetch anything through
//! it. A click shows the window and tells the page which notification it was ("notification"
//! event, with its tag).
//!
//! Windows shows the notifications of an app only through a shortcut that carries its
//! AppUserModelID: the installer's Start menu shortcut has the app's identifier. Started
//! any other way, the app's notifications are not shown.

use serde::{Deserialize, Serialize};

/// Every notification of the app is in this group; a tag names one in it.
#[cfg_attr(not(windows), allow(dead_code))]
const GROUP: &str = "updates";
/// Windows keeps tags of up to 64 characters.
const MAX_TAG_CHARS: usize = 64;
/// Titles and lines are short sentences; anything longer did not come from the interface.
const MAX_TEXT_CHARS: usize = 300;

/// A notification: a title, a line, and a progress bar while an update runs.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    tag: String,
    title: String,
    body: String,
    progress: Option<NoticeProgress>,
}

/// A progress bar: its value between 0 and 1 (none: under way, without a measure) and the
/// line under it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoticeProgress {
    value: Option<f64>,
    status: String,
}

/// Whether Windows shows the app's notifications.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum NoticeState {
    Enabled,
    /// Turned off for the app in Windows' settings.
    DisabledForApp,
    /// Turned off for every app.
    DisabledForUser,
    /// Turned off by the administrator.
    DisabledByPolicy,
    /// Windows does not know the app: it was not started from its installed shortcut.
    Unavailable,
}

/// A tag: letters, digits and dashes, bounded; anything else did not come from the page's own code.
fn checked_tag(tag: &str) -> Result<String, String> {
    let is_valid = !tag.is_empty()
        && tag.chars().count() <= MAX_TAG_CHARS
        && tag.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if is_valid { Ok(tag.to_owned()) } else { Err("invalid notification tag".into()) }
}

/// A text of the notification: one line, no control characters, bounded.
fn text(value: &str) -> String {
    value.chars().filter(|c| !c.is_control()).take(MAX_TEXT_CHARS).collect()
}

/// What the progress bar shows: a value clamped between 0 and 1, or "indeterminate".
fn progress_value(value: Option<f64>) -> String {
    match value {
        Some(v) if v.is_finite() => format!("{:.3}", v.clamp(0.0, 1.0)),
        _ => "indeterminate".into(),
    }
}

#[cfg(windows)]
mod toast {
    use super::{GROUP, Notice, NoticeProgress, NoticeState, progress_value, text};
    use std::sync::atomic::{AtomicU32, Ordering};
    use tauri::{AppHandle, Emitter};
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::Collections::StringMap;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{
        NotificationData, NotificationSetting, ToastNotification, ToastNotificationManager, ToastNotifier,
    };
    use windows::core::{HSTRING, IInspectable, Ref, h};

    /// Orders the progress updates: Windows ignores one older than what it shows.
    static SEQUENCE: AtomicU32 = AtomicU32::new(1);

    fn app_id(app: &AppHandle) -> HSTRING {
        HSTRING::from(&app.config().identifier)
    }

    fn notifier(app: &AppHandle) -> windows::core::Result<ToastNotifier> {
        ToastNotificationManager::CreateToastNotifierWithId(&app_id(app))
    }

    /// The progress values, bound to the bar of the notification's XML.
    fn progress_data(progress: &NoticeProgress) -> windows::core::Result<NotificationData> {
        let values = StringMap::new()?;
        values.Insert(h!("progressValue"), &HSTRING::from(progress_value(progress.value)))?;
        values.Insert(h!("progressStatus"), &HSTRING::from(text(&progress.status)))?;
        NotificationData::CreateNotificationDataWithValuesAndSequenceNumber(
            &values,
            SEQUENCE.fetch_add(1, Ordering::Relaxed),
        )
    }

    /// The notification's XML; texts go in as element text, which the DOM escapes.
    fn document(notice: &Notice) -> windows::core::Result<XmlDocument> {
        let doc = XmlDocument::new()?;
        let toast = doc.CreateElement(h!("toast"))?;
        let visual = doc.CreateElement(h!("visual"))?;
        let binding = doc.CreateElement(h!("binding"))?;
        binding.SetAttribute(h!("template"), h!("ToastGeneric"))?;
        for line in [&notice.title, &notice.body] {
            let element = doc.CreateElement(h!("text"))?;
            element.SetInnerText(&HSTRING::from(text(line)))?;
            binding.AppendChild(&element)?;
        }
        if notice.progress.is_some() {
            let bar = doc.CreateElement(h!("progress"))?;
            bar.SetAttribute(h!("value"), h!("{progressValue}"))?;
            bar.SetAttribute(h!("status"), h!("{progressStatus}"))?;
            binding.AppendChild(&bar)?;
        }
        visual.AppendChild(&binding)?;
        toast.AppendChild(&visual)?;
        doc.AppendChild(&toast)?;
        Ok(doc)
    }

    /// Shows the notification; one already shown with the same tag is replaced.
    pub fn show(app: &AppHandle, tag: String, notice: &Notice) -> windows::core::Result<()> {
        let toast = ToastNotification::CreateToastNotification(&document(notice)?)?;
        toast.SetTag(&HSTRING::from(&tag))?;
        toast.SetGroup(&HSTRING::from(GROUP))?;
        if let Some(progress) = &notice.progress {
            toast.SetData(&progress_data(progress)?)?;
        }
        let handle = app.clone();
        toast.Activated(&TypedEventHandler::new(
            move |_: Ref<ToastNotification>, _: Ref<IInspectable>| {
                crate::tray::show_main(&handle);
                let _ = handle.emit("notification", tag.clone());
                Ok(())
            },
        ))?;
        notifier(app)?.Show(&toast)
    }

    /// Moves the progress bar of a notification still shown; one gone is left gone.
    pub fn update(app: &AppHandle, tag: &str, progress: &NoticeProgress) -> windows::core::Result<()> {
        notifier(app)?.UpdateWithTagAndGroup(&progress_data(progress)?, &HSTRING::from(tag), &HSTRING::from(GROUP))?;
        Ok(())
    }

    /// Takes a notification away, from the screen and from Windows' notification centre.
    pub fn hide(app: &AppHandle, tag: &str) -> windows::core::Result<()> {
        ToastNotificationManager::History()?.RemoveGroupedTagWithId(&HSTRING::from(tag), &HSTRING::from(GROUP), &app_id(app))
    }

    pub fn state(app: &AppHandle) -> NoticeState {
        let Ok(setting) = notifier(app).and_then(|n| n.Setting()) else {
            return NoticeState::Unavailable;
        };
        match setting {
            NotificationSetting::Enabled => NoticeState::Enabled,
            NotificationSetting::DisabledForApplication => NoticeState::DisabledForApp,
            NotificationSetting::DisabledForUser => NoticeState::DisabledForUser,
            NotificationSetting::DisabledByGroupPolicy => NoticeState::DisabledByPolicy,
            _ => NoticeState::Unavailable,
        }
    }
}

#[cfg(windows)]
fn win_err(e: windows::core::Error) -> String {
    e.message()
}

/// Shows a notification; one already shown with the same tag is replaced by it.
#[tauri::command]
pub fn show_notification(app: tauri::AppHandle, notice: Notice) -> Result<(), String> {
    let tag = checked_tag(&notice.tag)?;
    #[cfg(windows)]
    return toast::show(&app, tag, &notice).map_err(win_err);
    #[cfg(not(windows))]
    {
        let _ = (app, tag);
        Err("notifications need Windows".into())
    }
}

/// Moves the progress bar of a notification shown with a bar.
#[tauri::command]
pub fn update_notification(app: tauri::AppHandle, tag: String, progress: NoticeProgress) -> Result<(), String> {
    let tag = checked_tag(&tag)?;
    #[cfg(windows)]
    return toast::update(&app, &tag, &progress).map_err(win_err);
    #[cfg(not(windows))]
    {
        let _ = (app, tag, progress);
        Ok(())
    }
}

/// Takes a notification away.
#[tauri::command]
pub fn hide_notification(app: tauri::AppHandle, tag: String) -> Result<(), String> {
    let tag = checked_tag(&tag)?;
    #[cfg(windows)]
    return toast::hide(&app, &tag).map_err(win_err);
    #[cfg(not(windows))]
    {
        let _ = (app, tag);
        Ok(())
    }
}

/// Whether Windows shows the app's notifications, for the settings to say why none came.
#[tauri::command]
pub fn notification_state(app: tauri::AppHandle) -> NoticeState {
    #[cfg(windows)]
    return toast::state(&app);
    #[cfg(not(windows))]
    {
        let _ = app;
        NoticeState::Unavailable
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tags_are_short_plain_words() {
        assert_eq!(checked_tag("update-12"), Ok("update-12".into()));
        assert!(checked_tag("").is_err());
        assert!(checked_tag("a b").is_err());
        assert!(checked_tag("<x>").is_err());
        assert!(checked_tag(&"a".repeat(MAX_TAG_CHARS + 1)).is_err());
    }

    #[test]
    fn texts_are_one_bounded_line() {
        assert_eq!(text("Skyrim — Brynja\n\u{7}"), "Skyrim — Brynja");
        assert_eq!(text(&"é".repeat(400)).chars().count(), MAX_TEXT_CHARS);
    }

    #[test]
    fn progress_stays_between_zero_and_one() {
        assert_eq!(progress_value(Some(0.5)), "0.500");
        assert_eq!(progress_value(Some(3.0)), "1.000");
        assert_eq!(progress_value(Some(-1.0)), "0.000");
        assert_eq!(progress_value(Some(f64::NAN)), "indeterminate");
        assert_eq!(progress_value(None), "indeterminate");
    }
}

import { ExternalLink } from "lucide-react";
import { useState } from "react";
import type { Io } from "../core/io";
import { NOTICE_KINDS, type NoticeSettings } from "../core/notices";
import { noticeState, windowsNotices } from "../io/notifications";
import { useI18n } from "./i18n/context";

interface Props {
  /** The section's id: the settings' quick access focuses it. */
  id: string;
  io: Io;
  value: NoticeSettings;
  onChange: (value: NoticeSettings) => void;
}

/** "Notifications Windows", in the settings: which ones, a test, and Windows' own settings. */
export function NotificationSettings({ id, io, value, onChange }: Props) {
  const { t } = useI18n();
  const [result, setResult] = useState("");
  const [isTesting, setIsTesting] = useState(false);
  const [hasLinkFailed, setHasLinkFailed] = useState(false);

  /** Shown whatever the window: the user is looking at it and asked for one. */
  const test = async () => {
    if (isTesting) return;
    setIsTesting(true);
    setResult("");
    let isSent = true;
    try {
      await windowsNotices.show({ tag: "test", title: "Game Chronicle", body: t.notices.testBody });
    } catch (e) {
      console.warn("Test notification not shown", e);
      isSent = false;
    }
    const state = await noticeState().catch((e: unknown) => {
      console.warn("Notification state not read", e);
      return "unavailable" as const;
    });
    // Windows' setting says why none can show; it says nothing of a send that failed.
    if (state !== "enabled") setResult(t.settings.noticeStates[state]);
    else setResult(isSent ? t.settings.noticeSent : t.settings.noticeNotSent);
    setIsTesting(false);
  };

  const openWindowsSettings = () => {
    setHasLinkFailed(false);
    io.openLink?.("windowsNotifications").catch((e: unknown) => {
      console.warn("Windows notification settings not opened", e);
      setHasLinkFailed(true);
    });
  };

  return (
    <fieldset className="card" id={id} tabIndex={-1} aria-describedby="notifications-help">
      <legend>{t.settings.notifications}</legend>
      <p className="muted" id="notifications-help">{t.settings.notificationsHelp}</p>
      {NOTICE_KINDS.map((kind) => (
        <label key={kind} className="choice">
          <input
            type="checkbox"
            checked={value[kind]}
            onChange={(e) => onChange({ ...value, [kind]: e.target.checked })}
          />
          <span>{t.settings.noticeKinds[kind]}</span>
        </label>
      ))}
      <div className="actions">
        {/* aria-disabled rather than disabled: the button keeps the focus while it works. */}
        <button className="ghost" onClick={test} aria-disabled={isTesting}>{t.settings.noticeTest}</button>
        {io.openLink && (
          <button className="link" onClick={openWindowsSettings}>
            {t.settings.windowsNotifications}
            <ExternalLink aria-hidden="true" focusable="false" size="1em" />
          </button>
        )}
      </div>
      {/* Always mounted so screen readers announce the result. */}
      <p className={result ? "status" : "sr-only"} role="status">{result}</p>
      {hasLinkFailed && <p className="error" role="alert">{t.about.openFailed}</p>}
    </fieldset>
  );
}

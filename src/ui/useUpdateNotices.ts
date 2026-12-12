import { useCallback, useEffect, useRef } from "react";
import type { NoticeSettings } from "../core/notices";
import { onNoticeClick, windowsNotices } from "../io/notifications";
import type { Messages } from "./i18n";
import { createUpdateNotice, type NoticeTarget, type UpdateNotice } from "./updateNotice";

/** Parties of the latest notifications, for a click on one still in Windows' notification centre. */
const MAX_TARGETS = 20;

/** The user sees the window: not hidden, not minimized, not behind another window. */
const isInView = () => document.visibilityState === "visible" && document.hasFocus();

/**
 * Starts the Windows notification of each update (see updateNotice.ts) and hears their
 * clicks: Windows has already brought the window back, `onOpen` then shows the party's
 * chronicle.
 */
export function useUpdateNotices(
  settings: NoticeSettings,
  t: Messages,
  onOpen: (target: NoticeTarget) => void,
): (target: NoticeTarget) => UpdateNotice {
  const latest = useRef({ settings, t, onOpen });
  useEffect(() => {
    latest.current = { settings, t, onOpen };
  });
  const targets = useRef(new Map<string, NoticeTarget>());
  const count = useRef(0);

  useEffect(() => {
    let isListening = true;
    let unlisten: (() => void) | undefined;
    onNoticeClick((tag) => {
      const target = targets.current.get(tag);
      if (target) latest.current.onOpen(target);
    }).then(
      (stop) => (isListening ? (unlisten = stop) : stop()),
      (e: unknown) => console.warn("Notification clicks not heard", e),
    );
    return () => {
      isListening = false;
      unlisten?.();
    };
  }, []);

  return useCallback((target: NoticeTarget) => {
    count.current += 1;
    const tag = `update-${count.current}`;
    const known = targets.current;
    known.set(tag, target);
    for (const old of known.keys()) {
      if (known.size <= MAX_TARGETS) break;
      known.delete(old);
    }
    const { settings, t } = latest.current;
    return createUpdateNotice({ io: windowsNotices, settings, t, tag, target, isInView });
  }, []);
}

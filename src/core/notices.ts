/**
 * Windows notifications about the chronicles' updates: which ones the user wants. They are
 * shown only while the window is not in view (see src/ui/updateNotice.ts).
 */
import type { AppConfig } from "./store";

/** An update starting (with its progress), done, or failed. */
export const NOTICE_KINDS = ["started", "done", "failed"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export type NoticeSettings = Record<NoticeKind, boolean>;

/** The user's choice for each kind; every kind is on until turned off. */
export function noticeSettings(config: Pick<AppConfig, "notifications">): NoticeSettings {
  const chosen = config.notifications ?? {};
  return { started: chosen.started ?? true, done: chosen.done ?? true, failed: chosen.failed ?? true };
}

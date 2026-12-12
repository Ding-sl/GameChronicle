/**
 * Windows notifications (src-tauri/src/notifications.rs). Only the app has them; the page
 * gives their texts and hears which one was clicked.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** A progress bar: `value` between 0 and 1, or null while there is no measure. */
export interface NoticeProgress {
  value: number | null;
  status: string;
}

/** `tag`: letters, digits and dashes; a notification with the same tag replaces it. */
export interface Notice {
  tag: string;
  title: string;
  body: string;
  progress?: NoticeProgress;
}

/** Whether Windows shows the app's notifications; `unavailable`: the app was not installed. */
export type NoticeState = "enabled" | "disabledForApp" | "disabledForUser" | "disabledByPolicy" | "unavailable";

/** What the update notices need of Windows; replaced in the tests. */
export interface NoticeIo {
  show(notice: Notice): Promise<void>;
  update(tag: string, progress: NoticeProgress): Promise<void>;
  hide(tag: string): Promise<void>;
}

export const windowsNotices: NoticeIo = {
  show: (notice) => invoke("show_notification", { notice }),
  update: (tag, progress) => invoke("update_notification", { tag, progress }),
  hide: (tag) => invoke("hide_notification", { tag }),
};

export const noticeState = () => invoke<NoticeState>("notification_state");

/** A notification was clicked: the window is already shown again; `tag` names it. */
export function onNoticeClick(handle: (tag: string) => void): Promise<UnlistenFn> {
  return listen<unknown>("notification", (event) => {
    if (typeof event.payload === "string") handle(event.payload);
  });
}

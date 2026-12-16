/**
 * The notification area icon (src-tauri/src/tray.rs). Only the app has it; the page gives
 * its texts and hears which menu entry was picked.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface TrayTexts {
  tooltip: string;
  open: string;
  update: string;
  quit: string;
}

/** What the icon's menu asks of the page; "Open" is handled by the Rust side alone. */
export type TrayAction = "update" | "quit";

const isTrayAction = (value: unknown): value is TrayAction => value === "update" || value === "quit";

/** Shows the icon, with the close button then hiding the window; null removes both. */
export const setTray = (texts: TrayTexts | null) => invoke("set_tray", { texts });

export const setTrayTooltip = (text: string) => invoke("set_tray_tooltip", { text });

/** Brings the window back from the notification area. */
export const showWindow = () => invoke("show_window");

export const quitApp = () => invoke("quit_app");

export function onTrayAction(handle: (action: TrayAction) => void): Promise<UnlistenFn> {
  return listen<unknown>("tray", (event) => {
    if (isTrayAction(event.payload)) handle(event.payload);
  });
}

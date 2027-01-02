import { X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { useI18n } from "./i18n/context";
import { IconButton } from "./IconButton";
import { backgroundStatusText, type BackgroundStatus } from "./useBackgroundUpdates";

/** What holds the app's data, and cannot stop halfway: an import, or copies going to the recycle bin. */
export type HeldBy = "import" | "cleanUp";

interface Props {
  status: BackgroundStatus | null;
  /** Quitting waits for the update to stop, or for what `held` says to end. */
  isQuitting: boolean;
  held: HeldBy | null;
  isRunning: boolean;
  isStopping: boolean;
  onStop: () => void;
  onDismiss: () => void;
}

/** The title of the screen on show; the one left under it is hidden. */
const SCREEN_TITLE = "main h1[tabindex]:not([hidden] *)";

/**
 * What an update the app runs on its own (a game closed, the notification area icon) is
 * doing, above every screen: navigation waits for it, and this says why.
 */
export function BackgroundBar({ status, isQuitting, held, isRunning, isStopping, onStop, onDismiss }: Props) {
  const { t } = useI18n();
  const quitTexts = { import: t.quit.afterImport, cleanUp: t.quit.afterCleanUp };
  const quitText = held ? quitTexts[held] : t.quit.stopping;
  const text = isQuitting ? quitText : status ? backgroundStatusText(status, t) : "";

  // "Close" takes the place of "Stop" as an update ends, and "Stop" the place of "Close" as another
  // starts: the one that comes takes the focus the other had.
  const shownButton = useRef<HTMLButtonElement>(null);
  const wasFocused = useRef(false);
  const button = useCallback((element: HTMLButtonElement) => {
    shownButton.current = element;
    return () => {
      // Looked at as the button is removed, and not followed by its events: they say it lost the focus when the window did.
      wasFocused.current = document.activeElement === element;
    };
  }, []);
  useEffect(() => {
    if (wasFocused.current) shownButton.current?.focus();
    wasFocused.current = false;
  }, [isRunning]);

  const dismiss = () => {
    // The bar goes away with its button: the focus goes to what comes next.
    document.querySelector<HTMLElement>(SCREEN_TITLE)?.focus();
    onDismiss();
  };

  return (
    <div className={text ? "background-bar" : undefined}>
      {/* Always mounted so screen readers announce every change. */}
      <p className={text ? "status" : "sr-only"} role="status">{text}</p>
      {isRunning && !isQuitting && text && (
        // aria-disabled rather than disabled: the button just pressed keeps the focus.
        <button ref={button} className="danger" aria-disabled={isStopping} onClick={isStopping ? undefined : onStop}>
          {isStopping ? t.chronicle.stoppingShort : t.chronicle.stop}
        </button>
      )}
      {!isRunning && !isQuitting && text && <IconButton ref={button} icon={X} label={t.common.close} onClick={dismiss} />}
    </div>
  );
}

import { X } from "lucide-react";
import { useI18n } from "./i18n/context";
import { IconButton } from "./IconButton";
import { backgroundStatusText, type BackgroundStatus } from "./useBackgroundUpdates";

interface Props {
  status: BackgroundStatus | null;
  /** Quitting waits for the update to stop, or for the import to end. */
  isQuitting: boolean;
  isImporting: boolean;
  isRunning: boolean;
  isStopping: boolean;
  onStop: () => void;
  onDismiss: () => void;
}

/**
 * What an update the app runs on its own (a game closed, the notification area icon) is
 * doing, above every screen: navigation waits for it, and this says why.
 */
export function BackgroundBar({ status, isQuitting, isImporting, isRunning, isStopping, onStop, onDismiss }: Props) {
  const { t } = useI18n();
  const quitText = isImporting ? t.quit.afterImport : t.quit.stopping;
  const text = isQuitting ? quitText : status ? backgroundStatusText(status, t) : "";
  return (
    <div className={text ? "background-bar" : undefined}>
      {/* Always mounted so screen readers announce every change. */}
      <p className={text ? "status" : "sr-only"} role="status">{text}</p>
      {isRunning && !isQuitting && text && (
        <button className="danger" onClick={onStop} disabled={isStopping}>
          {isStopping ? t.chronicle.stoppingShort : t.chronicle.stop}
        </button>
      )}
      {!isRunning && !isQuitting && text && <IconButton icon={X} label={t.common.close} onClick={onDismiss} />}
    </div>
  );
}

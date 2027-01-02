import { useI18n } from "./i18n/context";
import { useHeightVariable } from "./useHeightVariable";

interface Props {
  /** Why the last save failed, or which field to correct. */
  error: string | null;
  isSaving: boolean;
  /** Why the settings can be neither saved nor left for now. */
  lockedReason?: string | null;
  /** Why they cannot be saved for now, though they can be left. */
  saveLockedReason?: string | null;
  onSave: () => void;
  onCancel: () => void;
}

/**
 * Save and Cancel of a settings screen, kept in view above the bottom menu. Comes last in the
 * screen: it sticks to the bottom of the window as long as the screen goes on below.
 */
export function SettingsActions({ error, isSaving, lockedReason = null, saveLockedReason = null, onSave, onCancel }: Props) {
  const { t } = useI18n();
  // Its height grows with an error message: the scroll padding follows it (styles.css).
  const bar = useHeightVariable<HTMLDivElement>("--settings-actions-height");

  const shownReason = lockedReason ?? saveLockedReason;
  // aria-disabled rather than disabled: the button keeps the focus, and still tells the reason.
  const action = (onClick: () => void, reason: string | null) => {
    const isLocked = isSaving || reason !== null;
    return {
      "aria-disabled": isLocked,
      "aria-describedby": reason ? "settings-locked" : undefined,
      onClick: isLocked ? undefined : onClick,
    };
  };

  return (
    <div ref={bar} className="settings-actions">
      {/* Read with each button; what runs is announced where it was started. */}
      {shownReason && <p id="settings-locked" className="muted">{shownReason}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button {...action(onSave, shownReason)}>{t.common.save}</button>
        <button className="ghost" {...action(onCancel, lockedReason)}>{t.common.cancel}</button>
      </div>
    </div>
  );
}

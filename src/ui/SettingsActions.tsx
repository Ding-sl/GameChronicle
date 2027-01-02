import { useI18n } from "./i18n/context";
import { useHeightVariable } from "./useHeightVariable";

interface Props {
  /** Why the last save failed, or which field to correct. */
  error: string | null;
  isSaving: boolean;
  /** Why the settings can be neither saved nor left for now. */
  lockedReason?: string | null;
  onSave: () => void;
  onCancel: () => void;
}

/**
 * Save and Cancel of a settings screen, kept in view above the bottom menu. Comes last in the
 * screen: it sticks to the bottom of the window as long as the screen goes on below.
 */
export function SettingsActions({ error, isSaving, lockedReason = null, onSave, onCancel }: Props) {
  const { t } = useI18n();
  // Its height grows with an error message: the scroll padding follows it (styles.css).
  const bar = useHeightVariable<HTMLDivElement>("--settings-actions-height");

  const isLocked = isSaving || lockedReason !== null;
  // aria-disabled rather than disabled: the button keeps the focus, and still tells the reason.
  const action = (onClick: () => void) => ({
    "aria-disabled": isLocked,
    "aria-describedby": lockedReason ? "settings-locked" : undefined,
    onClick: isLocked ? undefined : onClick,
  });

  return (
    <div ref={bar} className="settings-actions">
      {/* Read with each button; what runs is announced where it was started. */}
      {lockedReason && <p id="settings-locked" className="muted">{lockedReason}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button {...action(onSave)}>{t.common.save}</button>
        <button className="ghost" {...action(onCancel)}>{t.common.cancel}</button>
      </div>
    </div>
  );
}

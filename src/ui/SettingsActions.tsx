import { useI18n } from "./i18n/context";
import { useHeightVariable } from "./useHeightVariable";

interface Props {
  /** Why the last save failed, or which field to correct. */
  error: string | null;
  isSaving: boolean;
  onSave: () => void;
  onCancel: () => void;
}

/**
 * Save and Cancel of a settings screen, kept in view above the bottom menu. Comes last in the
 * screen: it sticks to the bottom of the window as long as the screen goes on below.
 */
export function SettingsActions({ error, isSaving, onSave, onCancel }: Props) {
  const { t } = useI18n();
  // Its height grows with an error message: the scroll padding follows it (styles.css).
  const bar = useHeightVariable<HTMLDivElement>("--settings-actions-height");

  return (
    <div ref={bar} className="settings-actions">
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button onClick={onSave} disabled={isSaving}>{t.common.save}</button>
        <button className="ghost" onClick={onCancel} disabled={isSaving}>{t.common.cancel}</button>
      </div>
    </div>
  );
}

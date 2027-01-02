import { useId, type RefObject } from "react";
import { useI18n } from "./i18n/context";

interface Props {
  label: string;
  isDanger?: boolean;
  /** Why it cannot be done for now: what runs may have started while the dialog was open. */
  busyReason: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** The safe choice, for a dialog that opens on it. */
  cancel?: RefObject<HTMLButtonElement | null>;
}

/** The two choices of a dialog about the app's data, which an update under way holds. */
export function ConfirmActions({ label, isDanger = false, busyReason, onConfirm, onCancel, cancel }: Props) {
  const { t } = useI18n();
  const reasonId = useId();
  const isLocked = busyReason !== null;

  return (
    <>
      {/* In the dialog: what is behind it is out of reach while it is open. */}
      <p id={reasonId} role="status" className="status">{busyReason}</p>
      <div className="actions">
        {/* aria-disabled rather than disabled: the button keeps the focus, and tells the reason. */}
        <button
          className={isDanger ? "danger" : undefined}
          aria-disabled={isLocked}
          aria-describedby={isLocked ? reasonId : undefined}
          onClick={isLocked ? undefined : onConfirm}
        >
          {label}
        </button>
        <button ref={cancel} className="ghost" onClick={onCancel}>{t.common.cancel}</button>
      </div>
    </>
  );
}

import { useEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from "react";

interface Props {
  isOpen: boolean;
  /** Called once the dialog has closed (Escape, backdrop click or `isOpen` turning false). */
  onClose: () => void;
  /** Id of the element naming the dialog, usually its heading. */
  titleId: string;
  /** Id of the text read after the name, for a confirmation; several ids with spaces. */
  descriptionId?: string;
  /** Receives focus when the dialog opens. */
  initialFocus: RefObject<HTMLElement | null>;
  /** A confirmation is an alert dialog: screen readers read its description at once. */
  isAlert?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Native modal `<dialog>`: the rest of the page is inert, Escape closes it, and the browser
 * gives focus back to the element that had it before opening. A click on the backdrop
 * closes it too.
 */
export function Modal({ isOpen, onClose, titleId, descriptionId, initialFocus, isAlert, className, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (isOpen && !el.open) {
      el.showModal();
      initialFocus.current?.focus();
    } else if (!isOpen && el.open) {
      el.close();
    }
  }, [isOpen, initialFocus]);

  // A click outside the dialog's content lands on the dialog itself (its backdrop).
  const closeOnBackdrop = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) dialog.current?.close();
  };

  return (
    <dialog
      ref={dialog}
      className={["modal", className].filter(Boolean).join(" ")}
      role={isAlert ? "alertdialog" : undefined}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onClose}
      onClick={closeOnBackdrop}
    >
      {isOpen && <div className="modal-body">{children}</div>}
    </dialog>
  );
}

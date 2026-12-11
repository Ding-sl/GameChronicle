import { useEffect, useRef, useState } from "react";
import type { Io, ProjectLink } from "../core/io";
import { requestLink } from "../core/games/installed";
import type { Entry } from "./hubEntries";
import { useI18n } from "./i18n/context";
import { Modal } from "./Modal";

interface Props {
  io: Io;
  /** The unsupported game asked for; null when the dialog is closed. */
  entry: Entry | null;
  onClose: () => void;
}

/**
 * "Demander la prise en charge": says what GitHub will receive before the browser opens,
 * and offers to look for an existing request first; that one keeps the dialog open, to
 * come back to the form.
 */
export function RequestGameDialog({ io, entry, onClose }: Props) {
  const { t } = useI18n();
  const cancel = useRef<HTMLButtonElement>(null);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => setHasFailed(false), [entry]);

  const open = async (link: ProjectLink): Promise<boolean> => {
    setHasFailed(false);
    try {
      await io.openLink?.(link);
      return true;
    } catch (e) {
      console.warn("Link not opened", e);
      setHasFailed(true);
      return false;
    }
  };

  return (
    <Modal
      isOpen={entry !== null}
      onClose={onClose}
      titleId="request-title"
      descriptionId="request-text"
      initialFocus={cancel}
      isAlert
    >
      {entry && (
        <>
          <h2 id="request-title">{t.requestGame.title(entry.name)}</h2>
          <div id="request-text">
            <p>{t.requestGame.text}</p>
            <p>{t.requestGame.searchFirst}</p>
          </div>
          {hasFailed && <p className="error" role="alert">{t.about.openFailed}</p>}
          <div className="actions">
            <button ref={cancel} className="ghost" onClick={onClose}>{t.common.cancel}</button>
            <button className="ghost" onClick={() => void open({ gameSearch: { game: entry.name } })}>
              {t.requestGame.search}
            </button>
            <button
              onClick={async () => {
                if (await open(requestLink(entry.name, entry.install))) onClose();
              }}
            >
              {t.requestGame.openForm}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

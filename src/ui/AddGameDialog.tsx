import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { folderName, type ManualGame } from "../core/games/installed";
import { errorText } from "./i18n";
import { useI18n } from "./i18n/context";
import { Modal } from "./Modal";

interface Props {
  /** The folder picked; null when the dialog is closed. */
  folder: string | null;
  onCancel: () => void;
  /** Records the game; the dialog stays open, with the error, if it fails. */
  onConfirm: (game: ManualGame) => Promise<void>;
}

/**
 * Second step of "Ajouter un jeu", once the folder is picked: the game's name, proposed
 * from the folder and editable. Focus starts in the name, selected.
 */
export function AddGameDialog({ folder, onCancel, onConfirm }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Modal
      isOpen={folder !== null}
      onClose={onCancel}
      titleId="add-game-title"
      descriptionId="add-game-folder"
      initialFocus={input}
    >
      {folder && <AddGameForm key={folder} folder={folder} input={input} onCancel={onCancel} onConfirm={onConfirm} />}
    </Modal>
  );
}

interface FormProps extends Omit<Props, "folder"> {
  folder: string;
  input: RefObject<HTMLInputElement | null>;
}

function AddGameForm({ folder, input, onCancel, onConfirm }: FormProps) {
  const { t } = useI18n();
  const [name, setName] = useState(() => folderName(folder));
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const wasFocused = useRef(false);
  const nameId = useId();
  const errorId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (isWorking) return;
    if (name.trim() === "") {
      setError(t.games.addNameMissing);
      input.current?.focus();
      return;
    }
    setIsWorking(true);
    setError(null);
    try {
      await onConfirm({ name: name.trim(), path: folder });
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <h2 id="add-game-title">{t.games.addGame}</h2>
      <p id="add-game-folder" className="muted">{t.games.addFolder(folder)}</p>
      <div className="field">
        <label htmlFor={nameId}>{t.games.addName}</label>
        <input
          ref={input}
          id={nameId}
          className="text-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          // The proposed name is selected the first time: typing replaces it.
          onFocus={(e) => {
            if (!wasFocused.current) e.currentTarget.select();
            wasFocused.current = true;
          }}
          autoComplete="off"
          aria-invalid={error === t.games.addNameMissing}
          aria-describedby={error ? errorId : undefined}
        />
      </div>
      {error && <p id={errorId} className="error" role="alert">{error}</p>}
      <div className="actions">
        {/* aria-disabled rather than disabled: the button just pressed keeps the focus while it works. */}
        <button type="submit" aria-disabled={isWorking}>{t.games.addConfirm}</button>
        <button type="button" className="ghost" aria-disabled={isWorking} onClick={isWorking ? undefined : onCancel}>
          {t.common.cancel}
        </button>
      </div>
    </form>
  );
}

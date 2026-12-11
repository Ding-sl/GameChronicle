import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { useI18n } from "./i18n/context";
import type { EpisodeChoice } from "./useTodos";

interface Props {
  /** Visible label of the text field. */
  label: string;
  submitLabel: string;
  /** Accessible name of the submit button when the visible one is ambiguous. */
  submitAriaLabel?: string;
  /** Shows an episode picker when given; otherwise the episode is `initialEpisodeId`. */
  episodes?: EpisodeChoice[];
  initialText?: string;
  initialEpisodeId?: string;
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onSubmit: (text: string, episodeId: string | undefined) => void;
  /** Shows a cancel button (also bound to Escape) when given; the form then closes on submit. */
  onCancel?: () => void;
  cancelAriaLabel?: string;
}

export function TodoForm({
  label,
  submitLabel,
  submitAriaLabel,
  episodes,
  initialText = "",
  initialEpisodeId,
  autoFocus = false,
  inputRef,
  onSubmit,
  onCancel,
  cancelAriaLabel,
}: Props) {
  const { t } = useI18n();
  const [text, setText] = useState(initialText);
  const [episodeId, setEpisodeId] = useState(initialEpisodeId ?? "");
  const ownRef = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownRef;
  const textId = useId();
  const episodeFieldId = useId();

  // The default episode follows the latest one when an update adds an episode.
  useEffect(() => setEpisodeId(initialEpisodeId ?? ""), [initialEpisodeId]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() === "") {
      setText("");
      input.current?.focus();
      return;
    }
    onSubmit(text, episodeId || undefined);
    if (!onCancel) {
      setText("");
      input.current?.focus();
    }
  };

  return (
    <form
      className="todo-form"
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && onCancel) {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <div className="field">
        <label htmlFor={textId}>{label}</label>
        <input
          ref={input}
          id={textId}
          className="text-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          autoComplete="off"
          autoFocus={autoFocus}
        />
      </div>
      {episodes && episodes.length > 0 && (
        <div className="field">
          <label htmlFor={episodeFieldId}>{t.todos.linkedEpisode}</label>
          <select
            id={episodeFieldId}
            className="text-input"
            value={episodeId}
            onChange={(e) => setEpisodeId(e.target.value)}
          >
            <option value="">{t.todos.noEpisode}</option>
            {[...episodes].reverse().map((ep) => (
              <option key={ep.id} value={ep.id}>
                {t.todos.episodeOption(ep.number, ep.title)}
              </option>
            ))}
            {episodeId && !episodes.some((ep) => ep.id === episodeId) && (
              <option value={episodeId}>{t.todos.episodeMissing}</option>
            )}
          </select>
        </div>
      )}
      <div className="actions">
        <button type="submit" aria-label={submitAriaLabel}>{submitLabel}</button>
        {onCancel && (
          <button type="button" className="ghost" onClick={onCancel} aria-label={cancelAriaLabel}>
            {t.common.cancel}
          </button>
        )}
      </div>
    </form>
  );
}

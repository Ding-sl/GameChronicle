import { useId, useRef, type FormEvent } from "react";
import type { Language } from "../core/language";
import type { CorrectionDraft } from "../core/history";
import { useI18n } from "./i18n/context";

interface Props {
  episodeNumber: number;
  draft: CorrectionDraft;
  /** Language the episode is written in, which may not be the interface's. */
  textLanguage: Language;
  /** While an update runs, nothing can be saved; the fields stay usable. */
  isLocked: boolean;
  /** Only when the user just opened the form, not when the page comes back with it. */
  autoFocus: boolean;
  onChange: (draft: CorrectionDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}

/** The title and the story of an episode, for the player to correct. */
export function EpisodeEditor({ episodeNumber, draft, textLanguage, isLocked, autoFocus, onChange, onSave, onCancel }: Props) {
  const { t } = useI18n();
  const id = useId();
  const title = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLTextAreaElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isLocked) return;
    // `required` lets spaces alone through.
    if (draft.title.trim() === "") return title.current?.focus();
    if (draft.summary.trim() === "") return summary.current?.focus();
    onSave();
  };

  return (
    <form className="episode-editor" onSubmit={submit}>
      <div className="field">
        <label htmlFor={`${id}-title`}>{t.episode.editTitle(episodeNumber)}</label>
        <input
          ref={title}
          id={`${id}-title`}
          className="text-input"
          lang={textLanguage}
          value={draft.title}
          onChange={(e) => onChange({ ...draft, title: e.target.value })}
          required
          autoComplete="off"
          autoFocus={autoFocus}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-text`}>{t.episode.editText(episodeNumber)}</label>
        <textarea
          ref={summary}
          id={`${id}-text`}
          lang={textLanguage}
          value={draft.summary}
          onChange={(e) => onChange({ ...draft, summary: e.target.value })}
          rows={8}
          required
          aria-describedby={`${id}-help`}
        />
        <p className="muted" id={`${id}-help`}>{t.episode.editHelp}</p>
      </div>
      <div className="actions">
        {/* aria-disabled rather than disabled: the focused button must not lose focus. */}
        <button type="submit" aria-disabled={isLocked} aria-label={t.episode.editSaveAria(episodeNumber)}>
          {t.common.save}
        </button>
        <button type="button" className="ghost" onClick={onCancel} aria-label={t.episode.editCancelAria(episodeNumber)}>
          {t.common.cancel}
        </button>
      </div>
    </form>
  );
}

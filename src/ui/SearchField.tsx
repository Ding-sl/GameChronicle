import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n/context";

/** Pause in typing before the number of results is read out. */
const ANNOUNCE_DELAY_MS = 700;

interface Props {
  /** Id of the input; the label and help text derive theirs from it. */
  id: string;
  label: string;
  /** What is searched, and the shortcut. */
  help: string;
  query: string;
  onChange: (query: string) => void;
  /** "3 résultats", "Aucun résultat…"; empty outside a search. */
  resultText: string;
}

/**
 * Search on the current screen; results show as you type. Escape or "Effacer" clears it,
 * Ctrl+F goes to it rather than to the browser's search while it is on screen. The number
 * of results is announced once typing pauses, not at every key.
 */
export function SearchField({ id, label, help, query, onChange, resultText }: Props) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [announced, setAnnounced] = useState("");
  const helpId = `${id}-help`;

  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(resultText), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [resultText]);

  // Screens kept mounted under another one are hidden: only the visible field answers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return;
      const field = input.current;
      if (!field || field.closest("[hidden]")) return;
      e.preventDefault();
      field.focus();
      field.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="card search" role="search">
      <label htmlFor={id}>{label}</label>
      <div className="search-row">
        <input
          ref={input}
          id={id}
          type="search"
          className="text-input"
          value={query}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query !== "") {
              e.preventDefault();
              onChange("");
            }
          }}
          aria-describedby={helpId}
          aria-keyshortcuts="Control+F"
        />
        {query !== "" && (
          <button
            className="ghost"
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
          >
            {t.search.clear}
          </button>
        )}
      </div>
      <p className="muted" id={helpId}>{help}</p>
      <p className="sr-only" role="status" aria-live="polite">{announced}</p>
    </div>
  );
}

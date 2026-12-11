import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n/context";

/** Pause in typing before the number of results is read out. */
const ANNOUNCE_DELAY_MS = 700;

interface Props {
  query: string;
  onChange: (query: string) => void;
  /** "3 résultats", "Aucun résultat…"; empty outside a search. */
  resultText: string;
}

/**
 * Search in the chronicle; results show as you type. Escape or "Effacer" clears it. The
 * number of results is announced once typing pauses, not at every key.
 */
export function SearchField({ query, onChange, resultText }: Props) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [announced, setAnnounced] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(resultText), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [resultText]);

  return (
    <div className="card search" role="search">
      <label htmlFor="chronicle-search">{t.search.label}</label>
      <div className="search-row">
        <input
          ref={input}
          id="chronicle-search"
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
          aria-describedby="chronicle-search-help"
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
      <p className="muted" id="chronicle-search-help">{t.search.help}</p>
      <p className="sr-only" role="status" aria-live="polite">{announced}</p>
    </div>
  );
}

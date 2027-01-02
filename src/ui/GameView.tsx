import { ChevronDown, ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { matchesAll, queryWords } from "../core/search";
import type { Io } from "../core/io";
import { GameArt } from "./GameArt";
import { entryDomId, type Entry } from "./hubEntries";
import { useI18n } from "./i18n/context";

/** Below this width (in rem, so it follows the text size), the sidebar folds into a list button. */
const NARROW_REM = 48;
/** Pause in typing before the number of games is read out. */
const ANNOUNCE_DELAY_MS = 700;

interface Props {
  io: Io;
  /** The screen the games come from, as its tab says it ("Activés (2)"). */
  tabLabel: string;
  entries: Entry[];
  selected: Entry;
  /** Locked while a chronicle is being written. */
  isLocked: boolean;
  /** True while a chronicle shows in the panel: Ctrl+F is then its own. */
  hasChronicle: boolean;
  onSelect: (entry: Entry) => void;
  onAllGames: () => void;
  children: ReactNode;
}

/**
 * A game opened from the games screen: the games of its screen in a sidebar (filtered by
 * name), and its page or one of its chronicles on the right. In a narrow window
 * the sidebar folds into a button that unfolds the list above the panel.
 */
export function GameView({ io, tabLabel, entries, selected, isLocked, hasChronicle, onSelect, onAllGames, children }: Props) {
  const { t } = useI18n();
  const g = t.games;
  const root = useRef<HTMLDivElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [isNarrow, setIsNarrow] = useState(false);
  const [isListOpen, setIsListOpen] = useState(false);
  const [announced, setAnnounced] = useState("");

  const words = queryWords(query);
  const shown = words.length > 0 ? entries.filter((e) => matchesAll([e.name], words)) : entries;
  const resultText = words.length > 0 ? g.filterCount(shown.length) : "";

  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(resultText), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [resultText]);

  // The width that matters is the view's, in rem of the current text size.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setIsNarrow(element.clientWidth < NARROW_REM * rem);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Ctrl+F goes to the filter, unless a chronicle has its own search.
  useEffect(() => {
    if (hasChronicle) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f") return;
      // Under another screen (settings, diagnostics), the hub is hidden: that screen answers.
      if (!root.current || root.current.closest("[hidden]")) return;
      e.preventDefault();
      setIsListOpen(true);
      // Unfolded first in a narrow window: the field exists on the next frame.
      requestAnimationFrame(() => filterInput.current?.focus());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [hasChronicle]);

  /** Up and Down, Home and End move between the games of the list. */
  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button.game-nav-item")];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const moves: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1 };
    const next = moves[e.key];
    if (next === undefined || buttons.length === 0) return;
    e.preventDefault();
    buttons[Math.max(0, Math.min(buttons.length - 1, next))].focus();
  };

  const isListShown = !isNarrow || isListOpen;
  const pick = (entry: Entry) => {
    if (isNarrow) setIsListOpen(false);
    onSelect(entry);
  };

  return (
    <div className={`game-view${isNarrow ? " is-narrow" : ""}`} ref={root}>
      <nav className="game-nav" aria-label={g.sidebarLabel}>
        {/* aria-disabled rather than disabled, here and in the list: an update may start by itself while one has the focus. */}
        <button className="link game-nav-back" aria-disabled={isLocked} onClick={isLocked ? undefined : onAllGames}>
          <ChevronLeft aria-hidden="true" size={18} />
          {g.allGames}
        </button>
        {isNarrow ? (
          <button
            className="ghost game-nav-toggle"
            aria-expanded={isListOpen}
            aria-controls="game-nav-list"
            onClick={() => setIsListOpen(!isListOpen)}
          >
            {tabLabel}
            <ChevronDown aria-hidden="true" size={18} />
          </button>
        ) : (
          <p className="game-nav-tab">{tabLabel}</p>
        )}
        {isListShown && (
          <div id="game-nav-list">
            <label className="game-nav-filter">
              <span>{g.filterLabel}</span>
              <input
                ref={filterInput}
                type="search"
                className="text-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && query !== "") {
                    e.preventDefault();
                    setQuery("");
                  }
                }}
                aria-keyshortcuts={hasChronicle ? undefined : "Control+F"}
              />
            </label>
            <p className="sr-only" role="status" aria-live="polite">{announced}</p>
            {shown.length === 0 ? (
              <p className="muted">{g.noMatch}</p>
            ) : (
              <ul className="game-nav-list" onKeyDown={onListKey}>
                {shown.map((entry) => (
                  <li key={entry.key}>
                    <button
                      className="game-nav-item"
                      id={`nav-${entryDomId(entry)}`}
                      aria-current={entry.key === selected.key ? "page" : undefined}
                      aria-disabled={isLocked}
                      onClick={isLocked ? undefined : () => pick(entry)}
                    >
                      <GameArt io={io} game={entry.art} name={entry.name} kind="icon" install={entry.install} />
                      <span>{entry.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </nav>
      <div className="game-panel">{children}</div>
    </div>
  );
}

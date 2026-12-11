import { useState } from "react";
import type { CharacterSummary } from "../core/types";
import { formatDateTime } from "./i18n";
import { useI18n } from "./i18n/context";

interface Props {
  characters: CharacterSummary[];
  defaultId?: string;
  onPick: (characterId: string) => void;
}

/** A game's parties: one per character (Skyrim) or per save slot (CONTROL). */
export function PartiesList({ characters, defaultId, onPick }: Props) {
  const { language, t } = useI18n();
  const [showProvisional, setShowProvisional] = useState(false);

  const named = characters.filter((c) => !c.isProvisional);
  const provisional = characters.filter((c) => c.isProvisional);
  // Named by the character alone; the other lines are read after it as a description.
  const row = (c: CharacterSummary) => {
    const id = `character-${c.id}`;
    return (
      <button
        key={c.id}
        className={`character${c.id === defaultId ? " is-default" : ""}`}
        onClick={() => onPick(c.id)}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-level ${id}-played`}
      >
        <span id={`${id}-name`} className="character-name">{c.name}</span>
        <span id={`${id}-level`}>{t.characters.levelAndPlace(c.level, c.location)}</span>
        <span id={`${id}-played`} className="muted">
          {t.characters.lastPlayed(formatDateTime(c.lastPlayedMs, language), c.saveCount)}
          {c.id === defaultId && ` · ${t.characters.isDefault}`}
        </span>
      </button>
    );
  };

  return (
    <>
      <div className="characters">{named.map(row)}</div>
      {provisional.length > 0 && (
        <>
          <button className="link" onClick={() => setShowProvisional(!showProvisional)} aria-expanded={showProvisional}>
            {showProvisional
              ? t.characters.hideProvisional(provisional.length)
              : t.characters.showProvisional(provisional.length)}
          </button>
          {showProvisional && <div className="characters">{provisional.map(row)}</div>}
        </>
      )}
    </>
  );
}

import { useEffect, useRef, useState } from "react";
import type { Io } from "../core/io";
import { loadChronicle } from "../core/store";
import type { CharacterSummary } from "../core/types";
import { EntryActions } from "./EntryActions";
import { GameArt } from "./GameArt";
import { GameCoverage } from "./GameCoverage";
import type { Entry } from "./hubEntries";
import { errorText, formatDateTime } from "./i18n";
import { useI18n } from "./i18n/context";
import { Loading } from "./Loading";
import { PartiesList } from "./PartiesList";

interface Props {
  io: Io;
  entry: Entry;
  /** The partie opened last for this game. */
  defaultId?: string;
  /** Set when the page should take the focus (opened from the grid, after an action). */
  shouldFocusHeading: boolean;
  onHeadingFocused: () => void;
  onOpenChronicle: (characterId: string) => void;
}

/** What the page of an enabled game reads: its parties and how many episodes they have. */
interface Parties {
  characters: CharacterSummary[];
  episodes: number;
}

/** The partie marked as the default one: the last one opened, else the last played. */
function defaultPartie(characters: CharacterSummary[], defaultId?: string): CharacterSummary | undefined {
  const named = characters.filter((c) => !c.isProvisional);
  return (
    named.find((c) => c.id === defaultId) ??
    [...(named.length > 0 ? named : characters)].sort((a, b) => b.lastPlayedMs - a.lastPlayedMs)[0]
  );
}

/**
 * A game's page, right of the games sidebar: its image, name and actions, then for an
 * enabled game its parties, one of which opens its chronicle, what a supported game's story
 * tells, and a few details.
 */
export function GameDetail({ io, entry, defaultId, shouldFocusHeading, onHeadingFocused, onOpenChronicle }: Props) {
  const { language, t } = useI18n();
  const g = t.games;
  const heading = useRef<HTMLHeadingElement>(null);
  const game = entry.tab === "enabled" ? entry.module : undefined;
  const [parties, setParties] = useState<Parties | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setParties(null);
    setError(null);
    if (!game) return;
    let isCurrent = true;
    (async () => {
      const characters = await game.listCharacters(io);
      const chronicles = await Promise.all(
        characters.map((c) => loadChronicle(io, game.id, c.id).catch(() => ({ episodes: {} }))),
      );
      const episodes = chronicles.reduce((sum, c) => sum + Object.keys(c.episodes).length, 0);
      if (isCurrent) setParties({ characters, episodes });
    })().catch((e: unknown) => {
      if (isCurrent) setError(e);
    });
    return () => {
      isCurrent = false;
    };
  }, [io, game]);

  useEffect(() => {
    if (!shouldFocusHeading) return;
    heading.current?.focus();
    onHeadingFocused();
  }, [shouldFocusHeading, entry.key, onHeadingFocused]);

  const lastPlayed = parties?.characters.length ? Math.max(...parties.characters.map((c) => c.lastPlayedMs)) : null;
  const details: [string, string][] = [
    ...(entry.install ? [[g.detailLauncher, g.sources[entry.install.source]] as [string, string]] : []),
    ...(entry.folder ? [[g.detailFolder, entry.folder] as [string, string]] : []),
    ...(parties
      ? ([
          [g.detailParties, String(parties.characters.length)],
          [g.detailEpisodes, String(parties.episodes)],
          ...(lastPlayed !== null ? [[g.detailLastSession, formatDateTime(lastPlayed, language)]] : []),
        ] as [string, string][])
      : []),
  ];

  return (
    <article className="game-detail" aria-labelledby="game-detail-title">
      <GameArt io={io} game={entry.art} name={entry.name} kind="detail" install={entry.install} />
      <div className="game-detail-head">
        <GameArt io={io} game={entry.art} name={entry.name} kind="icon" install={entry.install} />
        <div className="game-detail-title">
          <h1 id="game-detail-title" ref={heading} tabIndex={-1}>{entry.name}</h1>
          {(entry.isNew || entry.note) && (
            <p className="muted meta">
              {entry.isNew && <span className="badge">{g.isNew}</span>}
              {entry.isNew && entry.note && " "}
              {entry.note}
            </p>
          )}
        </div>
        <div className="row-actions">
          <EntryActions entry={entry} />
        </div>
      </div>

      {game && (
        <>
          {error !== null && <p className="error" role="alert">{errorText(t, error)}</p>}
          {error === null && !parties && <Loading text={t.common.readingSaves} />}
          {parties && (
            <section aria-labelledby="game-detail-parties">
              <h2 id="game-detail-parties">{g.parties}</h2>
              {parties.characters.length === 0 ? (
                <p className="muted">{t.characters.noSaves}</p>
              ) : (
                <PartiesList characters={parties.characters} defaultId={defaultPartie(parties.characters, defaultId)?.id} onPick={onOpenChronicle} />
              )}
            </section>
          )}
        </>
      )}

      {/* One per game: closed again when another one is chosen in the sidebar. */}
      {entry.module?.coverage && <GameCoverage key={entry.key} coverage={entry.module.coverage} />}

      {details.length > 0 && (
        <section aria-labelledby="game-detail-details">
          <h2 id="game-detail-details">{g.details}</h2>
          <dl className="game-facts">
            {details.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}

import { useRef, useState } from "react";
import type { ActiveQuest } from "../core/journal";
import { CollapsibleHeading } from "./CollapsibleHeading";
import { useI18n } from "./i18n/context";
import { Modal } from "./Modal";
import type { EpisodeChoice } from "./useTodos";

interface Props {
  /** Active quests of the latest journal, most recently advanced first. */
  quests: ActiveQuest[];
  episodes: EpisodeChoice[];
  onGoToEpisode: (number: number) => void;
}

/**
 * Side panel listing the active quests, collapsed by default; a quest opens its details in
 * a modal dialog (focus kept inside, Escape closes, focus back to the quest).
 */
export function QuestPanel({ quests, episodes, onGoToEpisode }: Props) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dialogHeading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  /**
   * Episode to show once the dialog is closed. The browser gives focus back to the quest
   * when the dialog closes, which would scroll away from an episode focused earlier, so
   * the episode is focused from the close event instead.
   */
  const episodeAfterClose = useRef<number | null>(null);
  // A quest that left the journal after an update closes its dialog.
  const selected = quests.find((q) => q.quest.id === selectedId);

  const handleClose = () => {
    setSelectedId(null);
    const episode = episodeAfterClose.current;
    episodeAfterClose.current = null;
    if (episode !== null) onGoToEpisode(episode);
    else if (opener.current?.isConnected) opener.current.focus();
  };

  const goToEpisode = (number: number) => {
    episodeAfterClose.current = number;
    setSelectedId(null);
  };

  const episodeLink = (number: number) => {
    const title = episodes.find((ep) => ep.number === number)?.title ?? t.chronicle.untitledInline;
    return (
      <button className="link" onClick={() => goToEpisode(number)}>
        {t.todos.episodeOption(number, title)}
      </button>
    );
  };

  return (
    <aside className="card quest-panel" aria-labelledby="quests-title">
      {/* The count stays in the title so the collapsed panel still says how many there are. */}
      <CollapsibleHeading
        level={2}
        id="quests-title"
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        panelId="quests-content"
      >
        {quests.length > 0 ? t.quests.titleCount(quests.length) : t.quests.title}
      </CollapsibleHeading>
      <div id="quests-content" hidden={!isOpen}>
        {quests.length === 0 ? (
          <p className="muted">{t.quests.none}</p>
        ) : (
          <ul className="quest-list">
            {quests.map(({ quest }) => (
              <li key={quest.id}>
                <button
                  className="link"
                  aria-haspopup="dialog"
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    setSelectedId(quest.id);
                  }}
                >
                  <span lang={quest.language}>{quest.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal
        isOpen={selected !== undefined}
        onClose={handleClose}
        titleId="quest-dialog-title"
        initialFocus={dialogHeading}
        className="quest-dialog"
      >
        {selected && (
          <>
            <h2 id="quest-dialog-title" ref={dialogHeading} tabIndex={-1} lang={selected.quest.language}>{selected.quest.name}</h2>
            <h3>{t.quests.objectives}</h3>
            {selected.quest.objectives.length > 0 ? (
              <ul>
                {selected.quest.objectives.map((objective) => <li key={objective} lang={selected.quest.language}>{objective}</li>)}
              </ul>
            ) : (
              <p className="muted">{t.quests.noObjective}</p>
            )}
            <dl className="quest-facts">
              <dt>{t.quests.since}</dt>
              <dd>{episodeLink(selected.sinceEpisode)}</dd>
              {selected.lastChangeEpisode !== undefined && selected.lastChangeEpisode !== selected.sinceEpisode && (
                <>
                  <dt>{t.quests.lastChange}</dt>
                  <dd>{episodeLink(selected.lastChangeEpisode)}</dd>
                </>
              )}
            </dl>
            <div className="actions">
              <button onClick={() => setSelectedId(null)}>{t.common.close}</button>
            </div>
          </>
        )}
      </Modal>
    </aside>
  );
}

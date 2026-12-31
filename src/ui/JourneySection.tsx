import { useMemo, useState, type ReactNode } from "react";
import type { EpisodeView } from "../core/chronicle";
import { journeyOf } from "../core/journey";
import { episodePlaytimeSec } from "../core/timeline";
import { CollapsibleHeading } from "./CollapsibleHeading";
import { EpisodeTitle } from "./EpisodeTitle";
import { formatDay, formatDuration } from "./i18n";
import { useI18n } from "./i18n/context";
import type { EpisodeChoice } from "./useTodos";

interface Props {
  /** Oldest first; `hasJourney` says whether they have one. */
  episodes: EpisodeView[];
  /** Their titles. */
  choices: EpisodeChoice[];
  onGoToEpisode: (number: number) => void;
}

/**
 * "Parcours": the playthrough in short, a table with one row per episode, then the places of
 * the saves. Collapsed by default, and only worked out once open.
 */
export function JourneySection(props: Props) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <section className="card journey" aria-labelledby="journey-heading">
      <CollapsibleHeading level={2} id="journey-heading" isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)} panelId="journey-content">
        {t.journey.title}
      </CollapsibleHeading>
      <div id="journey-content" hidden={!isOpen}>
        {isOpen && <JourneyContent {...props} />}
      </div>
    </section>
  );
}

/** A column no episode fills is left out. */
function JourneyContent({ episodes, choices, onGoToEpisode }: Props) {
  const { language, t } = useI18n();
  const journey = useMemo(() => journeyOf(episodes), [episodes]);
  const { playtimeSec, unknownPlaytimeCount, hasLevels, level, places } = journey;
  const start = formatDay(journey.startMs, language);
  const end = formatDay(journey.endMs, language);

  const episodeLink = (number: number, label: ReactNode) => (
    <button className="link" onClick={() => onGoToEpisode(number)}>{label}</button>
  );
  /** `label` names the value once the rows are stacked, the column headings being out of sight. */
  const cell = (label: string, value: ReactNode) => (
    <td data-label={label}>
      {value ?? (
        <>
          <span aria-hidden="true">—</span>
          <span className="sr-only">{t.journey.unknown}</span>
        </>
      )}
    </td>
  );
  const levels = ({ levelStart, levelEnd }: EpisodeView) => {
    if (levelStart === undefined || levelEnd === undefined || levelStart === levelEnd) return levelEnd;
    return (
      <>
        <span aria-hidden="true">{levelStart} → {levelEnd}</span>
        <span className="sr-only">{t.journey.levelRange(levelStart, levelEnd)}</span>
      </>
    );
  };
  const duration = (ep: EpisodeView) => {
    const sec = episodePlaytimeSec(ep);
    return sec === undefined ? undefined : formatDuration(sec, t);
  };

  return (
    <>
      <dl className="game-facts">
        <div>
          <dt>{t.journey.period}</dt>
          <dd>{start === end ? start : t.journey.dates(start, end)}</dd>
        </div>
        <div>
          <dt>{t.chronicle.episodes}</dt>
          <dd>{episodes.length}</dd>
        </div>
        {playtimeSec !== undefined && (
          <div>
            <dt>{t.journey.playtime}</dt>
            <dd>
              {t.journey.byCounter(formatDuration(playtimeSec, t))}
              {unknownPlaytimeCount > 0 && ` ${t.journey.withoutUnknown(unknownPlaytimeCount)}`}
            </dd>
          </div>
        )}
        {level !== undefined && (
          <div>
            <dt>{t.journey.level}</dt>
            <dd>{level}</dd>
          </div>
        )}
        {places.length > 0 && (
          <div>
            <dt>{t.journey.savePlaces}</dt>
            <dd>{places.length}</dd>
          </div>
        )}
      </dl>

      <table>
        <caption>{t.journey.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t.journey.columns.episode}</th>
            <th scope="col">{t.journey.columns.date}</th>
            {playtimeSec !== undefined && <th scope="col">{t.journey.columns.duration}</th>}
            {hasLevels && <th scope="col">{t.journey.columns.level}</th>}
            {places.length > 0 && <th scope="col">{t.journey.savePlaces}</th>}
          </tr>
        </thead>
        <tbody>
          {episodes.map((ep, i) => (
            <tr key={ep.id}>
              <th scope="row">{episodeLink(ep.number, <EpisodeTitle number={ep.number} episode={choices[i]} />)}</th>
              {cell(t.journey.columns.date, formatDay(ep.endRealMs, language))}
              {playtimeSec !== undefined && cell(t.journey.columns.duration, duration(ep))}
              {hasLevels && cell(t.journey.columns.level, levels(ep))}
              {places.length > 0 && cell(t.journey.savePlaces, ep.locations.length > 0 ? ep.locations.join("; ") : undefined)}
            </tr>
          ))}
        </tbody>
      </table>

      {places.length > 0 && (
        <>
          <h3>{t.journey.placesTitle}</h3>
          <p className="muted">{t.journey.placesHelp}</p>
          <ul className="journey-places">
            {places.map((place) => (
              <li key={place.name}>
                <span>{place.name}</span>
                <ul>
                  {place.episodes.map((number) => <li key={number}>{episodeLink(number, t.episode.number(number))}</li>)}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

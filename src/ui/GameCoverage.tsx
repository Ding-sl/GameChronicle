import { useState } from "react";
import type { Coverage } from "../core/coverage";
import { CollapsibleHeading } from "./CollapsibleHeading";
import { useI18n } from "./i18n/context";

/** On a game's page: what its story tells and what it leaves out, closed until asked for. */
export function GameCoverage({ coverage }: { coverage: Coverage }) {
  const { language, t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const c = t.games.coverage;
  const lists = (["told", "notInSaves", "notRead", "goodToKnow"] as const).filter((list) => coverage[list].length > 0);

  return (
    <section className="game-coverage" aria-labelledby="game-coverage-title">
      <CollapsibleHeading
        level={2}
        id="game-coverage-title"
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        panelId="game-coverage-panel"
      >
        {c.title}
      </CollapsibleHeading>
      <div id="game-coverage-panel" hidden={!isOpen}>
        {lists.map((list) => (
          <section key={list} aria-labelledby={`game-coverage-${list}`}>
            <h3 id={`game-coverage-${list}`}>{c[list]}</h3>
            <ul>
              {coverage[list].map((item) => (
                <li key={item.en}>{item[language]}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

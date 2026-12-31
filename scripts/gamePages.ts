/**
 * Writes docs/games/: a page per supported game, in English and in French, and the table
 * that compares them, from what each module says of itself (`GameModule.coverage`).
 *
 *   npm run game-pages
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { COVERAGE_TOPICS, type Coverage, type CoverageState, type CoverageTopic } from "../src/core/coverage";
import { createGames } from "../src/core/games";
import type { Io } from "../src/core/io";
import type { GameModule } from "../src/core/types";
import { en } from "../src/ui/i18n/en";
import { fr } from "../src/ui/i18n/fr";

export const PAGES_DIR = "docs/games";
const NOTICE = "<!-- Written by `npm run game-pages` from the games' modules: change coverage.ts there, not this file. -->";

type PageLanguage = "en" | "fr";

interface PageTexts {
  lists: typeof en.games.coverage;
  otherLanguage: string;
  allGames: string;
  title: string;
  intro: string;
  game: string;
  topics: Record<CoverageTopic, string>;
  states: Record<CoverageState, string>;
  legend: string[];
}

const TEXTS: Record<PageLanguage, PageTexts> = {
  en: {
    lists: en.games.coverage,
    otherLanguage: "Français",
    allGames: "All the games",
    title: "Supported games",
    intro:
      "Game Chronicle tells what a game's saves record, so not every story has the same matter. This table compares the games; each game's page says what its story tells, what is missing and why. The app shows the same thing on the game's page.",
    game: "Game",
    topics: { dialogue: "Dialogue", quests: "Quests", places: "Places", deaths: "Deaths", level: "Level", playtime: "Playtime" },
    states: { yes: "yes", partly: "partly", no: "no" },
    legend: [
      "**Dialogue**: the lines heard in the game",
      "**Quests**: quests, missions or steps of the story",
      "**Places**: where each episode happens, or the places reached",
      "**Deaths**: characters who died, opponents defeated, or the player's own deaths",
      "**Partly**: only some of them; the game's page says which",
    ],
  },
  fr: {
    lists: fr.games.coverage,
    otherLanguage: "English",
    allGames: "Tous les jeux",
    title: "Jeux pris en charge",
    intro:
      "Game Chronicle raconte ce que les sauvegardes d'un jeu enregistrent : tous les récits n'ont donc pas la même matière. Ce tableau compare les jeux ; la page de chacun dit ce que son récit raconte, ce qui manque et pourquoi. L'application affiche la même chose sur la page du jeu.",
    game: "Jeu",
    topics: { dialogue: "Dialogues", quests: "Quêtes", places: "Lieux", deaths: "Morts", level: "Niveau", playtime: "Temps de jeu" },
    states: { yes: "oui", partly: "en partie", no: "non" },
    legend: [
      "**Dialogues** : les répliques entendues dans le jeu",
      "**Quêtes** : les quêtes, les missions ou les étapes de l'histoire",
      "**Lieux** : l'endroit où se passe chaque épisode, ou les lieux atteints",
      "**Morts** : les personnages morts, les adversaires vaincus ou les morts du joueur",
      "**En partie** : une partie seulement ; la page du jeu dit laquelle",
    ],
  },
};

const pageName = (name: string, language: PageLanguage) => `${name}${language === "en" ? "" : `.${language}`}.md`;
const other = (language: PageLanguage): PageLanguage => (language === "en" ? "fr" : "en");
const page = (blocks: string[]) => `${blocks.join("\n\n")}\n`;

function gamePage(id: string, name: string, coverage: Coverage, language: PageLanguage): string {
  const { lists, otherLanguage, allGames } = TEXTS[language];
  const sections = (["told", "notInSaves", "notRead", "goodToKnow"] as const)
    .filter((list) => coverage[list].length > 0)
    .flatMap((list) => [`## ${lists[list]}`, coverage[list].map((item) => `- ${item[language]}`).join("\n")]);
  const links = `[${allGames}](${pageName("README", language)}) · [${otherLanguage}](${pageName(id, other(language))})`;
  return page([`# ${name}`, NOTICE, links, ...sections]);
}

function comparison(games: (GameModule & { coverage: Coverage })[], language: PageLanguage): string {
  const { title, intro, otherLanguage, game, topics, states, legend } = TEXTS[language];
  const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const table = [
    row([game, ...COVERAGE_TOPICS.map((topic) => topics[topic])]),
    row(["---", ...COVERAGE_TOPICS.map(() => "---")]),
    ...games.map(({ id, name, coverage }) =>
      row([`[${name}](${pageName(id, language)})`, ...COVERAGE_TOPICS.map((topic) => states[coverage.topics[topic]])]),
    ),
  ].join("\n");
  const link = `[${otherLanguage}](${pageName("README", other(language))})`;
  return page([`# ${title}`, NOTICE, link, intro, table, legend.map((line) => `- ${line}`).join("\n")]);
}

/** Every page, by its name in `PAGES_DIR`. Throws for a game that does not say what it tells. */
export function gamePages(games: GameModule[]): Map<string, string> {
  const covered = games
    .map((game) => {
      if (!game.coverage) throw new Error(`${game.name} does not say what its story tells (coverage)`);
      return { ...game, coverage: game.coverage };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  const pages = new Map<string, string>();
  for (const language of ["en", "fr"] as const) {
    pages.set(pageName("README", language), comparison(covered, language));
    for (const { id, name, coverage } of covered) pages.set(pageName(id, language), gamePage(id, name, coverage, language));
  }
  return pages;
}

/** The registered games, which need no real folder to describe themselves. */
export const registeredGames = () =>
  createGames({ dataDir: "", homeDir: "" } as Io, { lastCharacter: {}, model: "", gameSettings: {} });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL(`../${PAGES_DIR}/`, import.meta.url));
  for (const [name, content] of gamePages(registeredGames())) {
    mkdirSync(dirname(root + name), { recursive: true });
    writeFileSync(root + name, content);
  }
  console.log(`game-pages: written in ${PAGES_DIR}.`);
}

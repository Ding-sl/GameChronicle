import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gamePages, PAGES_DIR, registeredGames } from "../scripts/gamePages";
import { LANGUAGES } from "../src/core/language";

const games = registeredGames();

describe("what each game's story tells", () => {
  it.each(games.map((g) => [g.name, g] as const))("%s says it, in every language", (_, { coverage }) => {
    expect(coverage).toBeDefined();
    const { told, notInSaves, notRead, goodToKnow } = coverage!;
    expect(told.length).toBeGreaterThan(0);
    for (const item of [...told, ...notInSaves, ...notRead, ...goodToKnow]) {
      for (const language of LANGUAGES) {
        expect(item[language]?.trim(), `${language}: ${item.en}`).toBeTruthy();
        expect(item[language], `${language}: no final period`).not.toMatch(/[.。]$/);
      }
    }
  });

  it("is what the pages of docs/games say: run `npm run game-pages` after a change", () => {
    const pages = gamePages(games);
    expect(readdirSync(PAGES_DIR).sort()).toEqual([...pages.keys()].sort());
    for (const [name, content] of pages) {
      expect(readFileSync(`${PAGES_DIR}/${name}`, "utf8").replace(/\r\n/g, "\n"), name).toBe(content);
    }
  });

  it("is asked of every game", () => {
    expect(() => gamePages([{ ...games[0], coverage: undefined }])).toThrow(/does not say what its story tells/);
  });
});

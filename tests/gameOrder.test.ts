import { describe, expect, it } from "vitest";
import { folderModifiedMs, sortGames } from "../src/core/gameOrder";
import { filesIo } from "./skyrimFixtures";

const games = [
  { key: "b", name: "Élan" },
  { key: "a", name: "arena 10" },
  { key: "c", name: "Arena 2" },
  { key: "d", name: "Zeta" },
];
const names = (list: { name: string }[]) => list.map((g) => g.name);

describe("sortGames", () => {
  it("sorts by name as the language does, either way", () => {
    expect(names(sortGames(games, "name", "fr"))).toEqual(["Arena 2", "arena 10", "Élan", "Zeta"]);
    expect(names(sortGames(games, "name-desc", "fr"))).toEqual(["Zeta", "Élan", "arena 10", "Arena 2"]);
  });

  it("puts the last played first, then the games without a date by name", () => {
    const dates = new Map([
      ["d", 100],
      ["b", 300],
    ]);
    expect(names(sortGames(games, "recent", "fr", dates))).toEqual(["Élan", "Zeta", "Arena 2", "arena 10"]);
  });

  it("leaves the list it was given unchanged", () => {
    sortGames(games, "name-desc", "fr");
    expect(games[0].name).toBe("Élan");
  });
});

describe("folderModifiedMs", () => {
  it("reads the folder's date from its parent's listing", async () => {
    const io = filesIo({ "M:\\Games\\Portal\\hl2.exe": "" });
    const listDir = io.listDir.bind(io);
    io.listDir = async (dir) => (await listDir(dir)).map((e) => ({ ...e, mtimeMs: e.name === "Portal" ? 42 : 0 }));
    expect(await folderModifiedMs(io, "M:\\Games\\Portal")).toBe(42);
    expect(await folderModifiedMs(io, "M:\\Games\\portal\\")).toBe(42);
    expect(await folderModifiedMs(io, "M:\\Games\\Gone")).toBeNull();
  });
});

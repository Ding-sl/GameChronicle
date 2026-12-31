import { describe, expect, it } from "vitest";
import { loadView } from "../src/core/chronicle";
import { createExampleModule } from "../src/core/games/example";
import { readSave, type ExampleSave } from "../src/core/games/example/saveFile";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";

const SAVES = "H:\\Documents\\Example Game";
const BACKUPS = "A:\\backups\\example-game\\slot1";
const DAY_MS = 24 * 60 * 60 * 1000;
const START_MS = Date.UTC(2026, 0, 1, 20);

/** Made-up saves only: never a file of yours, nor one taken from the game. */
function save(fields: Partial<ExampleSave> = {}): string {
  return JSON.stringify({
    hero: "Brynja",
    savedAtMs: START_MS,
    playtimeSec: 3600,
    level: 2,
    place: "Oakford",
    quests: [{ id: "mill", name: "The Silent Mill", summary: "The miller is back.", isDone: false }],
    ...fields,
  });
}

const FIRST = save();
const SECOND = save({
  savedAtMs: START_MS + DAY_MS,
  playtimeSec: 7200,
  quests: [{ id: "mill", name: "The Silent Mill", summary: "The miller is back.", isDone: true }],
});

/** The first session's copy, then the save the game has written over it. */
const played = () => filesIo({ [`${BACKUPS}\\${START_MS}.json`]: FIRST, [`${SAVES}\\slot1.json`]: SECOND });

describe("example game", () => {
  it("refuses a file that is not a save", () => {
    expect(() => readSave(new TextEncoder().encode("{}"))).toThrow();
  });

  it("lists one partie per slot, from the copies and the live save", async () => {
    const io = played();
    const [partie, ...others] = await createExampleModule(io).listCharacters(io);
    expect(others).toEqual([]);
    expect(partie).toMatchObject({ id: "slot1", name: "Brynja", saveCount: 2, lastPlayedMs: START_MS + DAY_MS });
  });

  it("leaves out a save it cannot read", async () => {
    const io = filesIo({ [`${SAVES}\\slot1.json`]: FIRST, [`${SAVES}\\slot2.json`]: "half a fi" });
    expect((await createExampleModule(io).listCharacters(io)).map((p) => p.id)).toEqual(["slot1"]);
  });

  it("copies a save once, and not while the game may be writing it", async () => {
    const copied: string[] = [];
    const io = { ...filesIo({ [`${SAVES}\\slot1.json`]: FIRST }), copyFile: async (_: string, to: string) => copied.push(to) > 0 };
    expect((await createExampleModule(io).backup(io, "slot1")).copied).toBe(1);
    expect(copied).toEqual([`${BACKUPS}\\${START_MS}.json`]);

    const again = played();
    again.files.set(`${BACKUPS}\\${START_MS + DAY_MS}.json`, new TextEncoder().encode(SECOND));
    expect((await createExampleModule(again).backup(again, "slot1")).copied).toBe(0);

    const list = io.listDir;
    const writing = { ...io, listDir: async (dir: string) => (await list(dir)).map((e) => ({ ...e, mtimeMs: Date.now() })) };
    expect((await createExampleModule(writing).backup(writing, "slot1")).copied).toBe(0);
  });

  it("makes no copy of a save the game replaces meanwhile", async () => {
    const io = filesIo({ [`${SAVES}\\slot1.json`]: FIRST });
    replaceAsCopied(io, "slot1.json");
    expect(await createExampleModule(io).backup(io, "slot1")).toMatchObject({ copied: 0, skipped: 1 });
    expect(io.files.has(`${BACKUPS}\\${START_MS}.json`)).toBe(false);
  });

  it("makes again a copy cut short", async () => {
    const copy = `${BACKUPS}\\${START_MS}.json`;
    const io = filesIo({ [`${SAVES}\\slot1.json`]: FIRST, [copy]: FIRST.slice(0, 20) });
    expect(await createExampleModule(io).backup(io, "slot1")).toMatchObject({ copied: 1, skipped: 0 });
    expect(await io.readText(copy)).toBe(FIRST);
    expect(await createExampleModule(io).backup(io, "slot1")).toMatchObject({ copied: 0, skipped: 1 });
  });

  it("tells each session's quests in its own episode", async () => {
    const io = played();
    const { episodes } = await loadView(io, createExampleModule(io), "slot1", "en");
    expect(episodes.map((e) => e.progressNew?.map((p) => p.text))).toEqual([
      ["Quest under way: «The Silent Mill»"],
      ["Quest completed: «The Silent Mill»"],
    ]);
  });
});

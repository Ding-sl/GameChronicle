import { describe, expect, it } from "vitest";
import { AppError } from "../src/core/errors";
import { loadChronicle, loadNotes, loadTodos, saveChronicle, saveNotes, saveTodos, type StoredEpisode } from "../src/core/store";
import {
  applyImport,
  exportGame,
  mergeCharacter,
  parseGameExport,
  serializeExport,
  writeSafetyCopy,
  type CharacterRecords,
} from "../src/core/transfer";
import { filesIo } from "./skyrimFixtures";

const GAME = "skyrim-se";
const ID = "0A1B2C3D";
const MARKER = "— Imported note —";

const episode = (title: string, generatedAt: string): StoredEpisode => ({
  title,
  summary: `${title}.`,
  sourceHash: "h",
  generatedAt,
});

const records = (overrides: Partial<CharacterRecords> = {}): CharacterRecords => ({
  chronicle: { episodes: { e1: episode("Helgen", "2026-12-01T10:00:00Z") } },
  notes: { e1: "Brynja kept the axe." },
  todos: [{ id: "t1", text: "Sell the claw", createdAt: "2026-12-01T10:00:00Z" }],
  ...overrides,
});

async function store(io: ReturnType<typeof filesIo>, id: string, r: CharacterRecords) {
  await saveChronicle(io, GAME, id, r.chronicle);
  await saveNotes(io, GAME, id, r.notes);
  await saveTodos(io, GAME, id, r.todos);
}

const exportOf = (characters: Record<string, CharacterRecords>) =>
  serializeExport({ format: "game-chronicle/game-data", version: 1, gameId: GAME, exportedAt: "2026-12-10T00:00:00Z", characters });

describe("exportGame", () => {
  it("gathers every character of the game, and nothing else", async () => {
    const io = filesIo({ "A:\\cache\\names.json": "{}", [`A:\\control-resonant\\slot-0\\notes.json`]: "{}" });
    await store(io, ID, records());
    const data = await exportGame(io, GAME, new Date("2026-12-10T00:00:00Z"));
    expect(Object.keys(data.characters)).toEqual([ID]);
    expect(data.characters[ID].notes).toEqual({ e1: "Brynja kept the axe." });
    expect(parseGameExport(serializeExport(data), GAME)).toEqual(data);
  });
});

describe("parseGameExport", () => {
  const code = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e instanceof AppError ? e.info.code : "other";
    }
    return "none";
  };

  it("rejects other files, other games and newer formats", () => {
    expect(code(() => parseGameExport("not json", GAME))).toBe("invalidExport");
    expect(code(() => parseGameExport(JSON.stringify({ a: 1 }), GAME))).toBe("invalidExport");
    expect(code(() => parseGameExport(exportOf({}), "control-resonant"))).toBe("exportOtherGame");
    const newer = JSON.stringify({ ...JSON.parse(exportOf({})), version: 99 });
    expect(code(() => parseGameExport(newer, GAME))).toBe("newerExport");
  });

  it("rejects a character id that would leave the game's folder", () => {
    expect(code(() => parseGameExport(exportOf({ "..": records() }), GAME))).toBe("invalidExport");
    expect(code(() => parseGameExport(exportOf({ "a\\b": records() }), GAME))).toBe("invalidExport");
  });

  it("rejects malformed episodes, notes and tasks", () => {
    const bad = (r: object) => code(() => parseGameExport(exportOf({ [ID]: { ...records(), ...r } as CharacterRecords }), GAME));
    expect(bad({ chronicle: { episodes: { e1: { title: "x" } } } })).toBe("invalidExport");
    expect(bad({ notes: { e1: 3 } })).toBe("invalidExport");
    expect(bad({ todos: [{ id: "t" }] })).toBe("invalidExport");
    expect(bad({ dismissed: [{ text: "t" }] })).toBe("invalidExport");
    const corrected = { ...episode("Helgen", "2026-12-01T10:00:00Z"), correction: { title: "Helgen" } };
    expect(bad({ chronicle: { episodes: { e1: corrected } } })).toBe("invalidExport");
    const deaths = { ...episode("Helgen", "2026-12-01T10:00:00Z"), deaths: {} };
    expect(bad({ chronicle: { episodes: { e1: deaths } } })).toBe("invalidExport");
    expect(bad({ chronicle: { episodes: {}, history: { e1: [deaths] } } })).toBe("invalidExport");
    expect(bad({})).toBe("none");
  });
});

describe("mergeCharacter", () => {
  it("keeps the player's correction, as the text or as an earlier version", () => {
    const correction = { title: "Helgen falls", summary: "She saw it burn." };
    const corrected: StoredEpisode = { ...correction, sourceHash: "h", generatedAt: "2026-12-03T10:00:00Z", promptVersion: 6, correction };
    const imported = records({ chronicle: { episodes: { e1: corrected } } });
    expect(parseGameExport(exportOf({ [ID]: imported }), GAME).characters[ID]).toEqual(imported);
    expect(mergeCharacter(records(), imported, MARKER).chronicle.episodes.e1).toEqual(corrected);
    // The same words written later without it do not take its place.
    const alike = records({ chronicle: { episodes: { e1: { ...episode("", "2026-12-04T10:00:00Z"), ...correction } } } });
    expect(mergeCharacter(imported, alike, MARKER).chronicle.history?.e1[0]).toMatchObject({ correction });
    const later = records({ chronicle: { episodes: { e1: episode("Helgen burns", "2026-12-05T10:00:00Z") } } });
    expect(mergeCharacter(imported, later, MARKER).chronicle.history?.e1[0]).toMatchObject({ ...correction, correction });
  });

  it("keeps the later text and makes the other an earlier version", () => {
    const current = records();
    const imported = records({ chronicle: { episodes: { e1: episode("Helgen burns", "2026-12-05T10:00:00Z") } } });
    const merged = mergeCharacter(current, imported, MARKER).chronicle;
    expect(merged.episodes.e1.title).toBe("Helgen burns");
    expect(merged.history?.e1.map((v) => v.title)).toEqual(["Helgen"]);
  });

  it("keeps both notes when they differ, and one when one contains the other", () => {
    const merged = mergeCharacter(records(), records({ notes: { e1: "Lost the axe.", e2: "New." } }), MARKER);
    expect(merged.notes).toEqual({ e1: `Brynja kept the axe.\n\n${MARKER}\nLost the axe.`, e2: "New." });
    const longer = mergeCharacter(records(), records({ notes: { e1: "Brynja kept the axe. Then sold it." } }), MARKER);
    expect(longer.notes.e1).toBe("Brynja kept the axe. Then sold it.");
    expect(mergeCharacter(records(), records(), MARKER).notes.e1).toBe("Brynja kept the axe.");
  });

  it("joins tasks and keeps the ticked-off state", () => {
    const done = { id: "t1", text: "Sell the claw", createdAt: "2026-12-01T10:00:00Z", doneAt: "2026-12-02T10:00:00Z" };
    const extra = { id: "t2", text: "Find Lydia", createdAt: "2026-12-03T10:00:00Z" };
    const merged = mergeCharacter(records(), records({ todos: [done, extra] }), MARKER);
    expect(merged.todos).toEqual([done, extra]);
  });

  it("joins the threads removed from the status, which older files lack", () => {
    const dismissed = [{ text: "See Gerdur", dismissedAt: "2026-12-02T10:00:00Z" }];
    expect(mergeCharacter(records(), records({ dismissed }), MARKER).dismissed).toEqual(dismissed);
    expect(mergeCharacter(records({ dismissed }), records(), MARKER).dismissed).toEqual(dismissed);
  });

  it("is stable when the same file is merged twice", () => {
    const imported = records({ notes: { e1: "Other." }, chronicle: { episodes: { e1: episode("B", "2026-12-09T00:00:00Z") } } });
    const once = mergeCharacter(records(), imported, MARKER);
    expect(mergeCharacter(once, imported, MARKER)).toEqual(once);
  });
});

describe("applyImport", () => {
  async function setup() {
    const io = filesIo({});
    await store(io, ID, records());
    const file = parseGameExport(
      exportOf({ [ID]: records({ notes: { e1: "Imported." } }), "0F0F0F0F": records() }),
      GAME,
    );
    return { io, file };
  }

  it("adds new characters and leaves existing ones with skip, without a safety copy", async () => {
    const { io, file } = await setup();
    const report = await applyImport(io, file, "skip", MARKER);
    expect(report).toEqual({ written: ["0F0F0F0F"], safetyCopy: null });
    expect((await loadNotes(io, GAME, ID)).e1).toBe("Brynja kept the axe.");
    expect((await loadTodos(io, GAME, "0F0F0F0F")).length).toBe(1);
  });

  it("replaces after a safety copy holding the previous data", async () => {
    const { io, file } = await setup();
    const report = await applyImport(io, file, "replace", MARKER);
    expect((await loadNotes(io, GAME, ID)).e1).toBe("Imported.");
    expect(report.safetyCopy).toBe("A:\\import-backups\\skyrim-se\\safety-1.json");
    const copy = parseGameExport((await io.readText(report.safetyCopy!))!, GAME);
    expect(copy.characters[ID].notes.e1).toBe("Brynja kept the axe.");
  });

  it("merges, keeping both notes", async () => {
    const { io, file } = await setup();
    await applyImport(io, file, "merge", MARKER);
    expect((await loadNotes(io, GAME, ID)).e1).toBe(`Brynja kept the axe.\n\n${MARKER}\nImported.`);
    expect((await loadChronicle(io, GAME, ID)).episodes.e1.title).toBe("Helgen");
  });
});

describe("writeSafetyCopy", () => {
  it("fills five slots, then overwrites the oldest", async () => {
    const io = filesIo({});
    const written = new Map<string, number>();
    let clock = 0;
    const write = io.writeText;
    io.writeText = async (path, text) => {
      written.set(path, ++clock);
      await write(path, text);
    };
    const list = io.listDir;
    io.listDir = async (dir) => (await list(dir)).map((e) => ({ ...e, mtimeMs: written.get(`${dir}\\${e.name}`) ?? 0 }));
    const paths = [];
    for (let i = 0; i < 7; i++) paths.push(await writeSafetyCopy(io, GAME));
    expect(paths.map((p) => p.split("\\").pop())).toEqual([
      "safety-1.json", "safety-2.json", "safety-3.json", "safety-4.json", "safety-5.json", "safety-1.json", "safety-2.json",
    ]);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameNames } from "../src/core/games/skyrim/names";
import { nameQuests, readQuestStates, readRawJournals } from "../src/core/games/skyrim/quests";
import { formatJournal, formatQuestChanges } from "../src/core/prompts";
import { buildEpisodes } from "../src/core/timeline";
import type { Quest } from "../src/core/types";
import { withWarnings, type Warning } from "../src/core/warnings";
import { bsa, changeForm, FLAG_LOCALIZED, filesIo, hold, plugin, record, save, stringsFile, sub, u16, u32, zstr } from "./skyrimFixtures";

const QUEST = 8;
const CHANGED = 0x2 | 0x80000000 | 0x20000000; // flags, stages, objectives
const ENABLED = 0x1;
const COMPLETED = 0x2;

function questData(flags: number, stages: [number, number][], objectives: [number, number][]): number[] {
  return [
    ...u16(flags),
    stages.length << 2, ...stages.flatMap(([index, done]) => [...u16(index), done]),
    objectives.length << 2, ...objectives.flatMap(([index, state]) => [...u32(index), ...u32(state)]),
  ];
}

const data = "D:\\Data";

/** A vanilla quest in progress and a mod quest completed (compressed change form). */
function questSave(): Uint8Array {
  return save({
    plugins: ["Skyrim.esm", "Fjell.esp"],
    formIds: [0x01000800, 0x01000802],
    changeForms: [
      changeForm(0x400400, QUEST, CHANGED, questData(ENABLED, [[10, 1]], [[10, 1], [20, 3]])),
      changeForm(0x400100, 1, 0x2, [1, 2, 3]), // not a quest
      changeForm(0x400401, QUEST, 0x2, u16(ENABLED)), // no objectives: technical quest
      changeForm(0x000002, QUEST, CHANGED, questData(COMPLETED, [], [[10, 3]]), true),
    ],
  });
}

function gameIo(extra: Record<string, Uint8Array | string> = {}) {
  const skyrim = plugin([], FLAG_LOCALIZED, [
    ...record("QUST", 0x000400, [
      ...sub("FULL", u32(3)),
      ...sub("QOBJ", u16(10)), ...sub("NNAM", u32(4)),
      ...sub("QOBJ", u16(20)), ...sub("NNAM", u32(5)),
    ]),
  ]);
  const fjell = plugin(["Skyrim.esm"], 0, [
    ...record("QUST", 0x01000802, [...sub("FULL", zstr("Lost Goat")), ...sub("QOBJ", u16(10)), ...sub("NNAM", zstr("Find the goat"))]),
  ]);
  return filesIo({
    [`${data}\\Skyrim.esm`]: skyrim,
    [`${data}\\Fjell.esp`]: fjell,
    [`${data}\\Strings\\skyrim_french.strings`]: stringsFile([[3, "Avant l'aube"], [4, "Parle au jarl de <Alias=Hold>"], [5, "Déjà fait"]]),
    ...extra,
  });
}

describe("readQuestStates", () => {
  it("keeps quests with objectives, reading compressed change forms", async () => {
    expect(await readQuestStates(questSave())).toEqual([
      { plugin: "Skyrim.esm", objectId: 0x400, flags: ENABLED, objectives: [[10, 1], [20, 3]] },
      { plugin: "Fjell.esp", objectId: 0x802, flags: COMPLETED, objectives: [[10, 3]] },
    ]);
  });
});

describe("nameQuests", () => {
  it("names quests, keeps shown objectives of active ones and blanks game placeholders", async () => {
    const io = gameIo();
    const names = (await GameNames.open(io, { dataDir: data, language: "french" }))!;
    const quests = await nameQuests(await readQuestStates(questSave()), names);
    expect(quests).toEqual([
      { id: "skyrim.esm|400", name: "Avant l'aube", status: "active", objectives: ["Parle au jarl de …"] },
      { id: "fjell.esp|802", name: "Lost Goat", status: "completed", objectives: [] },
    ]);
  });

  it("prefers DSD translations of names and objectives", async () => {
    const dsd = JSON.stringify([
      { form_id: "00000802|Fjell.esp", type: "QUST FULL", string: "La chèvre perdue" },
      { form_id: "00000802|Fjell.esp", type: "QUST NNAM", index: 10, string: "Trouve la chèvre" },
    ]);
    const io = gameIo({ [`${data}\\SKSE\\Plugins\\DynamicStringDistributor\\Fjell.esp\\fr.json`]: dsd });
    const names = (await GameNames.open(io, { dataDir: data, language: "french" }))!;
    const raw = [{ plugin: "Fjell.esp", objectId: 0x802, flags: ENABLED, objectives: [[10, 1]] as [number, number][] }];
    expect(await nameQuests(raw, names)).toEqual([
      { id: "fjell.esp|802", name: "La chèvre perdue", status: "active", objectives: ["Trouve la chèvre"] },
    ]);
  });

  const cutShort = (bytes: Uint8Array) => bytes.subarray(0, bytes.length - 1);
  const localized = plugin(["Skyrim.esm"], FLAG_LOCALIZED, record("QUST", 0x01000802, sub("FULL", u32(1))));
  it.each([
    ["a plugin", "Fjell.esp", { [`${data}\\Fjell.esp`]: cutShort(plugin(["Skyrim.esm"], 0, record("QUST", 0x01000802, sub("FULL", zstr("Lost Goat"))))) }],
    ["a table of texts", "Fjell_french.strings", {
      [`${data}\\Fjell.esp`]: localized,
      [`${data}\\Strings\\Fjell_french.strings`]: cutShort(stringsFile([[1, "La chèvre perdue"]])),
    }],
  ])("loses only the quests of a mod when %s of it is damaged, and warns once", async (_what, damaged, files) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const names = (await GameNames.open(gameIo(files), { dataDir: data, language: "french" }))!;
    const raw = await readQuestStates(questSave());
    const warnings: Warning[] = [];
    await withWarnings((w) => warnings.push(w), async () => {
      for (const _save of ["A", "B"]) expect((await nameQuests(raw, names)).map((q) => q.name)).toEqual(["Avant l'aube"]);
    });
    expect(warnings.map((w) => [w.area, w.subject])).toEqual([["names", damaged]]);
    vi.restoreAllMocks();
  });

  describe("with a damaged file", () => {
    beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
    afterEach(() => void vi.restoreAllMocks());
    const DSD = `${data}\\SKSE\\Plugins\\DynamicStringDistributor\\Fjell.esp\\fr.json`;
    const active = [{ plugin: "Fjell.esp", objectId: 0x802, flags: ENABLED, objectives: [[10, 1], [20, 1]] as [number, number][] }];
    const mod = plugin(["Skyrim.esm"], FLAG_LOCALIZED, record("QUST", 0x01000802, [
      ...sub("FULL", u32(1)), ...sub("QOBJ", u16(10)), ...sub("NNAM", u32(2)), ...sub("QOBJ", u16(20)), ...sub("NNAM", u32(3)),
    ]));
    const table = stringsFile([[1, "La chèvre perdue"], [2, "Trouve la chèvre"], [3, "Ramène-la"]]);
    const open = async (io: ReturnType<typeof gameIo>) => (await GameNames.open(io, { dataDir: data, language: "french" }))!;
    const LOST_GOAT = { id: "fjell.esp|802", name: "La chèvre perdue", status: "active", objectives: ["Trouve la chèvre", "Ramène-la"] };

    it("keeps a quest without the objectives that cannot be read", async () => {
      const dsd = JSON.stringify([
        { form_id: "00000802|Fjell.esp", type: "QUST FULL", string: "La chèvre perdue" },
        { form_id: "00000802|Fjell.esp", type: "QUST NNAM", index: 20, string: "Ramène-la" },
      ]);
      const names = await open(gameIo({ [`${data}\\Fjell.esp`]: mod, [`${data}\\Strings\\Fjell_french.strings`]: cutShort(table), [DSD]: dsd }));
      expect(await nameQuests(active, names)).toEqual([{ ...LOST_GOAT, objectives: ["Ramène-la"] }]);
    });

    it("finds the names again once it is repaired", async () => {
      const io = gameIo({ [`${data}\\Fjell.esp`]: mod, [`${data}\\Strings\\Fjell_french.strings`]: cutShort(table) });
      const names = await open(io);
      expect(await nameQuests(active, names)).toEqual([]);
      await nameQuests(await readQuestStates(questSave()), names);
      await names.save();
      io.files.set(`${data}\\Strings\\Fjell_french.strings`, table);
      expect(await nameQuests(active, await open(io))).toEqual([LOST_GOAT]);
    });

    it("finds the texts of a mod in its own archive when that of the interface is damaged", async () => {
      const io = gameIo({
        [`${data}\\Fjell.esp`]: mod,
        [`${data}\\Skyrim - Interface.bsa`]: new Uint8Array(200),
        [`${data}\\Fjell.bsa`]: bsa("strings", "fjell_french.strings", table),
      });
      const warnings: Warning[] = [];
      expect(await withWarnings((w) => warnings.push(w), async () => nameQuests(active, await open(io)))).toEqual([LOST_GOAT]);
      expect(warnings.map((w) => w.subject)).toEqual(["Skyrim - Interface.bsa"]);
    });

    it("finds the names again once the only archive with them is repaired", async () => {
      const archive = `${data}\\Skyrim - Interface.bsa`;
      const io = gameIo({ [`${data}\\Fjell.esp`]: mod, [archive]: new Uint8Array(200) });
      const names = await open(io);
      expect(await nameQuests(active, names)).toEqual([]);
      await nameQuests(await readQuestStates(questSave()), names);
      await names.save();
      io.files.set(archive, bsa("strings", "fjell_french.strings", table));
      expect(await nameQuests(active, await open(io))).toEqual([LOST_GOAT]);
    });

    const interfaceArchive = `${data}\\Skyrim - Interface.bsa`;
    const inArchive = (texts: Uint8Array) => bsa("strings", "fjell_french.strings", texts);
    const english = stringsFile([[1, "Lost Goat"], [2, "Find the goat"], [3, "Bring it back"]]);
    const inEnglish = { ...LOST_GOAT, name: "Lost Goat", objectives: ["Find the goat", "Bring it back"] };
    const questAnd = (string: unknown) => [
      { form_id: "00000802|Fjell.esp", type: "QUST FULL", string: "La chèvre perdue" },
      { form_id: "00000802|Fjell.esp", type: "QUST NNAM", index: 10, string },
      { form_id: "00000802|Fjell.esp", type: "QUST NNAM", index: 20, string: "Ramène-la" },
    ];
    const translation = JSON.stringify(questAnd("Trouve la chèvre"));
    it.each<[string, string, Uint8Array | string, Uint8Array | string, Partial<typeof LOST_GOAT> | null, string?]>([
      ["a loose table that lacked a text", `${data}\\Strings\\Fjell_french.strings`, stringsFile([[1, "La chèvre perdue"], [3, "Ramène-la"]]), table, { objectives: ["Ramène-la"] }],
      ["an archive with its list cut short", interfaceArchive, inArchive(table).subarray(0, 70), inArchive(table), null, "Skyrim - Interface.bsa"],
      ["an archive, the texts of another one used meanwhile", interfaceArchive, new Uint8Array(200), inArchive(table), inEnglish, "Skyrim - Interface.bsa"],
      ["a translation cut short", DSD, translation.slice(0, -5), translation, inEnglish, "fr.json"],
      ["a translation that is no list", DSD, "{}", translation, inEnglish, "fr.json"],
      ["a translation with a malformed entry", DSD, JSON.stringify(questAnd(10)), translation, { objectives: ["Find the goat", "Ramène-la"] }, "fr.json"],
      ["a translation with an objective without its number", DSD, translation.replace('"index":10,', ""), translation, { objectives: ["Find the goat", "Ramène-la"] }, "fr.json"],
      ["a translation with an entry without its text", DSD, JSON.stringify(questAnd(null)), translation, { objectives: ["Find the goat", "Ramène-la"] }, "fr.json"],
      ["a translation with an entry of no record", DSD, translation.replace('"form_id":"00000802|Fjell.esp",', ""), translation, { name: "Lost Goat" }, "fr.json"],
    ])("follows the repair of %s, and reads nothing again until then", async (what, path, damaged, repaired, meanwhile, warned) => {
      const io = gameIo({ [`${data}\\Fjell.esp`]: mod, [path]: typeof damaged === "string" ? new TextEncoder().encode(damaged) : damaged });
      if (!what.includes("list cut")) io.files.set(`${data}\\Fjell.bsa`, inArchive(english));
      const quests = async () => {
        const names = await open(io);
        const found = await nameQuests(active, names);
        await nameQuests(await readQuestStates(questSave()), names);
        await names.save();
        return found;
      };
      const warnings: Warning[] = [];
      const expected = meanwhile ? [{ ...LOST_GOAT, ...meanwhile }] : [];
      expect(await withWarnings((w) => warnings.push(w), quests)).toEqual(expected);
      expect(warnings.map((w) => w.subject)).toEqual(warned ? [warned] : []);

      if (meanwhile) {
        const readBytes = vi.spyOn(io, "readBytes");
        expect(await quests()).toEqual(expected);
        expect(readBytes.mock.calls.map(([read]) => read).filter((read) => read.startsWith(data))).toEqual([]);
        // A name added to the cache meanwhile does not make it forget the damaged file.
        const names = await open(io);
        expect(await names.name({ plugin: "Fjell.esp", objectId: 0x999 })).toBeNull();
        await names.save();
      }

      io.files.set(path, typeof repaired === "string" ? new TextEncoder().encode(repaired) : repaired);
      expect(await quests()).toEqual([LOST_GOAT]);
    });

    it("uses the texts of another archive only while that of the interface is out of reach", async () => {
      // The last objective is missing there.
      const partial = stringsFile([[1, "Lost Goat"], [2, "Find the goat"]]);
      const io = gameIo({ [`${data}\\Fjell.esp`]: mod, [interfaceArchive]: inArchive(table), [`${data}\\Fjell.bsa`]: inArchive(partial) });
      const quests = async () => {
        const names = await open(io);
        const found = await nameQuests(active, names);
        await nameQuests(await readQuestStates(questSave()), names);
        await names.save();
        return found;
      };
      const release = hold(io, interfaceArchive);
      const warnings: Warning[] = [];
      expect(await withWarnings((w) => warnings.push(w), quests)).toEqual([{ ...inEnglish, objectives: ["Find the goat"] }]);
      expect(warnings.map((w) => w.subject)).toEqual(["Skyrim - Interface.bsa"]);
      release();
      expect(await quests()).toEqual([LOST_GOAT]);
    });

    it("asks again for the names of a translation out of reach for a moment", async () => {
      const io = gameIo({ [`${data}\\Fjell.esp`]: mod, [`${data}\\Fjell.bsa`]: inArchive(english), [DSD]: translation });
      const { readText } = io;
      const quests = async () => {
        const names = await open(io);
        const found = await nameQuests(active, names);
        await nameQuests(await readQuestStates(questSave()), names);
        await names.save();
        return found;
      };
      io.readText = async (path) => (path === DSD ? null : readText(path));
      expect(await quests()).toEqual([]);
      io.readText = readText;
      expect(await quests()).toEqual([LOST_GOAT]);
    });

    it("still names the quests when the folder of the loose texts cannot be listed", async () => {
      const io = gameIo({ [`${data}\\Fjell.esp`]: mod, [`${data}\\Fjell.bsa`]: inArchive(table) });
      const { listDir } = io;
      io.listDir = async (path) => {
        if (path === `${data}\\Strings`) throw new Error("Access denied");
        return listDir(path);
      };
      const warnings: Warning[] = [];
      expect(await withWarnings((w) => warnings.push(w), async () => nameQuests(active, await open(io)))).toEqual([LOST_GOAT]);
      expect(warnings.map((w) => w.message)).toEqual(["Folder of the loose texts not listed"]);
    });

    it("says nothing of a text a translation leaves as it is", async () => {
      const warnings: Warning[] = [];
      const io = gameIo({ [`${data}\\Fjell.esp`]: mod, [`${data}\\Fjell.bsa`]: inArchive(english), [DSD]: JSON.stringify(questAnd("")) });
      const quests = await withWarnings((w) => warnings.push(w), async () => nameQuests(active, await open(io)));
      expect(quests).toEqual([{ ...LOST_GOAT, objectives: ["Find the goat", "Ramène-la"] }]);
      expect(warnings).toEqual([]);
    });

    it("passes over the entries of a translation it does not understand", async () => {
      const understood = { form_id: "00000802|Fjell.esp", type: "QUST FULL", string: "La chèvre perdue", index: null };
      const told = async (...entries: unknown[]) => {
        const warnings: Warning[] = [];
        const names = await open(gameIo({ [DSD]: JSON.stringify([...entries, understood]) }));
        const quests = await withWarnings((w) => warnings.push(w), () => nameQuests(active, names));
        return { names: quests.map((q) => q.name), warned: warnings.map((w) => w.subject) };
      };
      for (const form_id of [802, "", "00000802", "00000802|", "|Fjell.esp", "goat|Fjell.esp", "00000802|Fjell.esp|goat"]) {
        const entry = { form_id, type: "QUST FULL", string: "?" };
        expect(await told(entry), String(form_id)).toEqual({ names: ["La chèvre perdue"], warned: ["fr.json"] });
      }
      // Of a kind that is never read: nothing is missing.
      expect(await told(null, "?", 5, { form_id: 802, type: "INFO NAM1", string: "?" })).toEqual({ names: ["La chèvre perdue"], warned: [] });
    });

    it("names the file that cannot be read, not the mod that asks for it", async () => {
      const healthy = plugin(["Skyrim.esm", "Fjell.esp"], 0, record("NPC_", 0x02000900, sub("TPLT", u32(0x01000300))));
      const npc = { plugin: "Healthy.esp", objectId: 0x900 };
      const fjell = plugin(["Skyrim.esm"], 0, record("NPC_", 0x01000300, sub("FULL", zstr("Torvald"))));
      const files = { [`${data}\\Healthy.esp`]: healthy, [`${data}\\Fjell.esp`]: fjell, [DSD]: "[]" };
      const subjects = async (io: ReturnType<typeof gameIo>) => {
        const warnings: Warning[] = [];
        expect(await withWarnings((w) => warnings.push(w), async () => (await open(io)).name(npc))).toBeUndefined();
        return warnings.map((w) => w.subject);
      };
      expect(await subjects(gameIo({ ...files, [`${data}\\Fjell.esp`]: cutShort(fjell) }))).toEqual(["Fjell.esp"]);
      const io = gameIo(files);
      const readText = io.readText;
      io.readText = async (path) => {
        if (path === DSD) throw new Error("locked");
        return readText(path);
      };
      expect(await subjects(io)).toEqual(["fr.json"]);
    });
  });
});

describe("readRawJournals", () => {
  it("reads each save once, then answers from its cache", async () => {
    const io = gameIo({ "S:\\Save1.ess": questSave() });
    const paths = new Map([["Save1", "S:\\Save1.ess"]]);
    const first = await readRawJournals(io, "journals.json", paths);
    io.files.set("S:\\Save1.ess", new Uint8Array(4)); // unreadable now
    expect(await readRawJournals(io, "journals.json", paths)).toEqual(first);
  });

  it("leaves out saves it cannot read", async () => {
    const io = gameIo({ "S:\\Bad.ess": new Uint8Array(4) });
    expect((await readRawJournals(io, "journals.json", new Map([["Bad", "S:\\Bad.ess"]]))).size).toBe(0);
  });
});

describe("quest journal in prompts", () => {
  const quest = (id: string, status: Quest["status"], objectives: string[] = []): Quest => ({ id, name: id, status, objectives });

  it("lists what started, progressed, completed or stopped", () => {
    const before = [quest("A", "active", ["a1"]), quest("B", "active", ["b1"]), quest("C", "active"), quest("D", "completed")];
    const after = [
      quest("A", "active", ["a1", "a2"]),
      quest("B", "completed"),
      quest("C", "ended"),
      quest("D", "completed"),
      quest("E", "active", ["e1"]),
    ];
    expect(formatQuestChanges(before, after)).toBe(
      [
        "- New objective: A — a2",
        "- Completed: B",
        "- Stopped without being completed: C",
        "- Started: E — e1",
      ].join("\n"),
    );
    expect(formatQuestChanges(after, after)).toBe("(no change)");
    expect(formatQuestChanges(undefined, after)).toBeNull();
  });

  it("gives active quests with objectives, then finished ones", () => {
    expect(formatJournal([quest("A", "active", ["a1"]), quest("B", "completed"), quest("C", "ended")])).toBe(
      "- A — a1\nFinished (completed or stopped): B, C.",
    );
  });
});

describe("buildEpisodes", () => {
  it("links each episode to the last save before it", () => {
    const H = 3_600_000;
    const saves = [
      { file: "S1", realTimeMs: 0, playtimeSec: 1800, level: 1, location: "A" },
      { file: "S2", realTimeMs: 24 * H, playtimeSec: 3600, level: 2, location: "B" },
    ];
    const episodes = buildEpisodes({
      character: { id: "C", name: "Brynja", level: 2, location: "B", lastPlayedMs: 0, saveCount: 2 },
      saves,
      historyBySave: new Map(),
    });
    expect(episodes.map((e) => e.previousSaveFile)).toEqual([undefined, "S1"]);
  });
});

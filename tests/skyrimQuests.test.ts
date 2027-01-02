import { describe, expect, it, vi } from "vitest";
import { GameNames } from "../src/core/games/skyrim/names";
import { nameQuests, readQuestStates, readRawJournals } from "../src/core/games/skyrim/quests";
import { formatJournal, formatQuestChanges } from "../src/core/prompts";
import { buildEpisodes } from "../src/core/timeline";
import type { Quest } from "../src/core/types";
import { withWarnings, type Warning } from "../src/core/warnings";
import { changeForm, FLAG_LOCALIZED, filesIo, plugin, record, save, stringsFile, sub, u16, u32, zstr } from "./skyrimFixtures";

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
    ["a plugin", { [`${data}\\Fjell.esp`]: cutShort(plugin(["Skyrim.esm"], 0, record("QUST", 0x01000802, sub("FULL", zstr("Lost Goat"))))) }],
    ["a table of texts", {
      [`${data}\\Fjell.esp`]: localized,
      [`${data}\\Strings\\Fjell_french.strings`]: cutShort(stringsFile([[1, "La chèvre perdue"]])),
    }],
  ])("loses only the quests of a mod when %s of it is damaged, and warns once", async (_what, files) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const names = (await GameNames.open(gameIo(files), { dataDir: data, language: "french" }))!;
    const raw = await readQuestStates(questSave());
    const warnings: Warning[] = [];
    await withWarnings((w) => warnings.push(w), async () => {
      for (const _save of ["A", "B"]) expect((await nameQuests(raw, names)).map((q) => q.name)).toEqual(["Avant l'aube"]);
    });
    expect(warnings.map((w) => [w.area, w.subject])).toEqual([["names", "Fjell.esp"]]);
    vi.restoreAllMocks();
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

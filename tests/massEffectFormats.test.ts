import { describe, expect, it } from "vitest";
import { loadQuestMap, loadTexts } from "../src/core/games/masseffect/gameData";
import { openPackage } from "../src/core/games/masseffect/package";
import { placeOf } from "../src/core/games/masseffect/places";
import { readQuestMap } from "../src/core/games/masseffect/questMap";
import { hasFlag, readSave } from "../src/core/games/masseffect/saveFile";
import { readTalkFile, readTalkObject } from "../src/core/games/masseffect/talk";
import {
  me1Save,
  me2Save,
  me3Save,
  oodleIo,
  packageFile,
  questMap,
  talkFile,
  talkObject,
  type SaveFixture,
} from "./massEffectFixtures";
import { filesIo, u16, u32 } from "./skyrimFixtures";

const SAVE: SaveFixture = {
  date: [2026, 3, 7, 21, 5],
  playtimeSec: 5400,
  level: 12,
  isFemale: true,
  map: "BIOA_STA00",
  flags: [3, 31, 32, 4000],
  ints: { 2: 10, 47: 5 },
  quests: { 101: { tasks: [0, 2], goal: 1 }, 7: { tasks: [] } },
  careerId: "Brynja01",
  importedFlags: [12],
};

describe("saves", () => {
  it.each([
    [1, me1Save(SAVE)],
    [2, me2Save(SAVE)],
    [3, me3Save(SAVE)],
  ])("reads Mass Effect %i", async (game, bytes) => {
    const save = await readSave(bytes);
    expect(save).toMatchObject({
      game,
      stamp: "20260307210500",
      realTimeMs: new Date(2026, 2, 7, 21, 5).getTime(),
      playtimeSec: 5400,
      level: 12,
      firstName: "Brynja",
      isFemale: true,
      origin: 2,
      notoriety: 2,
      map: "BIOA_STA00",
    });
    expect([3, 31, 32, 4000].every((id) => hasFlag(save.plot, id))).toBe(true);
    expect([0, 33, 3999, 1_000_000].some((id) => hasFlag(save.plot, id))).toBe(false);
    expect([save.plot.ints.get(2), save.plot.ints.get(47)]).toEqual([10, 5]);
    expect(save.quests.get(101)).toEqual(game === 3 ? { tasks: [0, 2], goal: 1 } : { tasks: [0, 2] });
    expect([...save.quests.keys()].sort((a, b) => a - b)).toEqual([7, 101]);
    expect(save.careerId).toBe(game === 1 ? "Brynja01" : undefined);
    expect(save.importedPlot && hasFlag(save.importedPlot, 12)).toBe(game === 2 ? true : undefined);
  });

  it("refuses another version and a truncated file", async () => {
    await expect(readSave(Uint8Array.from([99, 0, 0, 0, 1]))).rejects.toThrow("version 99");
    await expect(readSave(me2Save(SAVE).subarray(0, 300))).rejects.toThrow();
  });
});

describe("talk tables", () => {
  it("reads a .tlk file, with the variants for a female Shepard", () => {
    const bytes = talkFile({ 10: "Bonjour, héros", 11: "" }, { 10: "Bonjour, héroïne" });
    expect(readTalkFile(bytes, false)(10)).toBe("Bonjour, héros");
    expect(readTalkFile(bytes, true)(10)).toBe("Bonjour, héroïne");
    expect(readTalkFile(bytes, false)(12)).toBeUndefined();
  });

  it("reads a Mass Effect 1 talk object", () => {
    const table = readTalkObject(Uint8Array.from(talkObject({ 5: "Привет", 900: "Noveria" })));
    expect([table(5), table(900), table(6)]).toEqual(["Привет", "Noveria", undefined]);
  });

  it("refuses a Mass Effect 1 tree that would never end a text", () => {
    const leaf = [1, ...u16("A".charCodeAt(0))];
    const bytes = Uint8Array.from([...u32(0), ...u32(1), ...leaf, ...u32(0)]);
    expect(() => readTalkObject(bytes)).toThrow(/leaf/);
  });
});

describe("packages", () => {
  it("finds objects and reads them across chunks", async () => {
    const binary = questMap({ 4: { goals: [[1, 2, 3]], tasks: [[5, 6, true]] }, 9: { isMission: false, goals: [] } });
    const file = packageFile([
      { className: "BioTlkFile", name: "Other", binary: [1, 2, 3] },
      { className: "BioQuestMap", name: "QuestMap", binary },
    ]);
    const pack = await openPackage(oodleIo(filesIo({ "X:\\a.pcc": file })), "X:\\a.pcc", 2);
    expect(pack.exports.map((e) => [e.className, e.name])).toEqual([
      ["BioTlkFile", "Other"],
      ["BioQuestMap", "QuestMap"],
    ]);
    const quests = readQuestMap(await pack.binary(pack.exports[1]));
    expect(quests.get(4)).toEqual({
      isMission: true,
      goals: [{ name: 1, text: 2, flag: 3 }],
      tasks: [{ isFinal: true, name: 5, text: 6 }],
    });
    expect(quests.get(9)?.isMission).toBe(false);
  });

  it("needs the app's Oodle decompression", async () => {
    const io = filesIo({ "X:\\a.pcc": packageFile([{ className: "BioQuestMap", name: "Q", binary: [] }]) });
    await expect(openPackage(io, "X:\\a.pcc", 2)).rejects.toThrow("only available in the app");
  });
});

describe("installed games", () => {
  const ME1 = "M:\\Game\\ME1\\BioGame";
  const ME2 = "M:\\Game\\ME2\\BioGame";
  const questPackage = (quests: Parameters<typeof questMap>[0]) =>
    packageFile([{ className: "BioQuestMap", name: "QuestMap", binary: questMap(quests) }]);
  const mount = (rank: number) => Uint8Array.from([...new Array(12).fill(0), rank, 0, 0, 0]);

  it("lets the DLC and mods loaded last win", async () => {
    const io = oodleIo(
      filesIo({
        [`${ME2}\\CookedPCConsole\\Startup_INT.pcc`]: questPackage({ 1: { goals: [[10, 11]] }, 2: { goals: [[20, 21]] } }),
        [`${ME2}\\CookedPCConsole\\BIOGame_FRA.tlk`]: talkFile({ 10: "Base", 20: "Autre" }),
        [`${ME2}\\DLC\\DLC_A\\CookedPCConsole\\Mount.dlc`]: mount(9),
        [`${ME2}\\DLC\\DLC_A\\CookedPCConsole\\Startup_A_INT.pcc`]: questPackage({ 1: { goals: [[12, 13]] } }),
        [`${ME2}\\DLC\\DLC_A\\CookedPCConsole\\Startup_A_FRA.pcc`]: questPackage({ 1: { goals: [[99, 99]] } }),
        [`${ME2}\\DLC\\DLC_A\\CookedPCConsole\\DLC_9_FRA.tlk`]: talkFile({ 10: "Dernier <CUSTOM0><br>mot" }),
        [`${ME2}\\DLC\\DLC_B\\CookedPCConsole\\Mount.dlc`]: mount(3),
        [`${ME2}\\DLC\\DLC_B\\CookedPCConsole\\Startup_B_INT.pcc`]: questPackage({ 1: { goals: [[14, 15]] }, 3: { goals: [] } }),
        [`${ME2}\\DLC\\DLC_B\\CookedPCConsole\\DLC_3_FRA.tlk`]: talkFile({ 10: "Milieu" }),
        [`${ME2}\\DLC\\DLC_C\\CookedPCConsole\\Startup_C_INT.pcc`]: "not a package",
      }),
    );
    const quests = await loadQuestMap(io, "M:", 2);
    expect([...quests.keys()].sort()).toEqual([1, 2, 3]);
    expect(quests.get(1)?.goals[0].name).toBe(12);
    const texts = await loadTexts(io, "M:", 2, "fr", false);
    expect([texts(10), texts(20), texts(30), texts(-1)]).toEqual(["Dernier … mot", "Autre", undefined, undefined]);
    await expect(loadTexts(io, "M:", 2, "ru", false)).rejects.toThrow("No text");
  });

  it("reads Mass Effect 1's texts from packages and ignores the mods' own names", async () => {
    const talk = (texts: Record<number, string>) =>
      packageFile([{ className: "BioTlkFile", name: "GlobalTlk_tlk", binary: talkObject(texts) }]);
    const mod = `${ME1}\\DLC\\DLC_MOD_X`;
    const io = oodleIo(
      filesIo({
        [`${ME1}\\CookedPCConsole\\Startup_INT.pcc`]: talk({ 7: "Base", 8: "Kept" }),
        [`${mod}\\AutoLoad.ini`]: "[GUI]\nNameStrRef = 8\n[ME1DLCMOUNT]\nModMount = 12\n",
        [`${mod}\\CookedPCConsole\\DLC_MOD_X_GlobalTlk.pcc`]: talk({ 7: "Modded", 8: "Name of the mod" }),
        [`${mod}\\CookedPCConsole\\DLC_MOD_X_GlobalTlk_FR.pcc`]: talk({ 7: "Français" }),
      }),
    );
    // No Chinese texts in the game: the English ones.
    const texts = await loadTexts(io, "M:", 1, "zh-CN", false);
    expect([texts(7), texts(8)]).toEqual(["Modded", "Kept"]);
  });
});

describe("places", () => {
  it("takes the longest prefix of the map's name", () => {
    expect(placeOf(1, "BIOA_STA00")?.name).toBe("Citadel");
    expect(placeOf(3, "BioP_CitSam")?.name).toBe("Lesuss");
    expect(placeOf(3, "BioP_CitHub")?.name).toBe("Citadel");
    expect(placeOf(2, "BioP_ProNor")?.name).toBe("Normandy");
    expect(placeOf(1, "BIOA_UNC20")).toBeUndefined();
  });
});

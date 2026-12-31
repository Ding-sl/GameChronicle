import { describe, expect, it } from "vitest";
import { loadView } from "../src/core/chronicle";
import { createMassEffectModule } from "../src/core/games/masseffect";
import { linkCareers, shepardSaves, type Career } from "../src/core/games/masseffect/careers";
import { readSave, type GameNumber } from "../src/core/games/masseffect/saveFile";
import { formatQuestChanges, statusPrompt } from "../src/core/prompts";
import {
  me1Save,
  me2Save,
  me3Save,
  oodleIo,
  packageFile,
  questMap,
  range,
  talkFile,
  talkObject,
  type SaveFixture,
} from "./massEffectFixtures";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";

/** Story flags no event of the chronicle uses, enough of them to tell careers apart. */
const ME1_STORY = range(20_000, 20_600);
const ME2_STORY = range(10_000, 11_100);
const HOUR = 3600;

const me1 = (f: Partial<SaveFixture>) =>
  me1Save({ date: [2026, 1, 1, 20, 0], playtimeSec: HOUR, map: "BIOA_PRO10", ...f });
const me2 = (f: Partial<SaveFixture>) =>
  me2Save({ date: [2026, 2, 1, 20, 0], playtimeSec: HOUR, map: "BioP_OmgHub", ...f });
const me3 = (f: Partial<SaveFixture>) => me3Save({ date: [2026, 3, 1, 20, 0], playtimeSec: HOUR, map: "BioP_Nor", ...f });

async function career(id: string, game: GameNumber, files: Uint8Array[]): Promise<Career> {
  return { id, game, saves: await Promise.all(files.map(readSave)) };
}

describe("careers", () => {
  it("follows a Shepard through the three games", async () => {
    const shepards = linkCareers([
      await career("ME1-a", 1, [me1({ flags: ME1_STORY })]),
      await career("ME1-b", 1, [me1({ flags: range(30_000, 30_600) })]),
      await career("ME2-a", 2, [me2({ importedFlags: ME1_STORY, flags: ME2_STORY })]),
      await career("ME3-a", 3, [me3({ flags: [...ME2_STORY, 17_678] })]),
      await career("ME3-b", 3, [me3({})]),
    ]);
    expect(shepards.map((s) => s.careers.map((c) => c.id))).toEqual([["ME1-a", "ME2-a", "ME3-a"], ["ME1-b"], ["ME3-b"]]);
  });

  it("lets the career played last go on when several come from the same one", async () => {
    const imported = { importedFlags: ME1_STORY };
    const shepards = linkCareers([
      await career("ME1-a", 1, [me1({ flags: ME1_STORY })]),
      await career("ME2-old", 2, [me2(imported)]),
      await career("ME2-new", 2, [me2({ ...imported, date: [2026, 2, 8, 20, 0] })]),
    ]);
    expect(shepards.map((s) => s.careers.map((c) => c.id))).toEqual([["ME1-a", "ME2-new"], ["ME2-old"]]);
  });

  it("does not link a career with too little story, nor one begun after", async () => {
    const shepards = linkCareers([
      await career("ME1-a", 1, [me1({ flags: [1, 2] })]),
      await career("ME1-late", 1, [me1({ flags: ME1_STORY, date: [2026, 6, 1, 20, 0] })]),
      await career("ME2-a", 2, [me2({ importedFlags: [1, 2] })]),
      await career("ME2-b", 2, [me2({ importedFlags: ME1_STORY })]),
    ]);
    expect(shepards).toHaveLength(4);
  });

  it("adds up the time played and drops what was played again after the next game began", async () => {
    const saves = shepardSaves({
      id: "ME1-a",
      careers: [
        await career("ME1-a", 1, [
          me1({ playtimeSec: 100 }),
          me1({ playtimeSec: 100 }),
          me1({ playtimeSec: 900, date: [2026, 1, 5, 20, 0] }),
          me1({ playtimeSec: 2000, date: [2026, 5, 1, 20, 0] }),
        ]),
        await career("ME2-a", 2, [me2({ playtimeSec: 50 })]),
      ],
    });
    expect(saves.map((s) => [s.id, s.playtimeSec])).toEqual([
      ["me1_20260101200000", 100],
      ["me1_20260105200000", 900],
      ["me2_20260201200000", 950],
    ]);
  });
});

const SAVES = "H:\\Documents\\BioWare\\Mass Effect Legendary Edition\\Save";
const BACKUPS = "A:\\backups\\mass-effect-legendary-edition";
const packages = (game: GameNumber) => `M:\\Game\\ME${game}\\BioGame\\CookedPCConsole`;
const questPackage = (quests: Parameters<typeof questMap>[0]) =>
  packageFile([{ className: "BioQuestMap", name: "QuestMap", binary: questMap(quests) }]);

/** The three games, reduced to a few quests. */
const INSTALL = {
  [`${packages(1)}\\BIOC_Materials.pcc`]: questPackage({
    1: { goals: [[10, 11], [12, 13, 500]], tasks: [[14, 15], [16, 17, true]] },
    2: { isMission: false, goals: [[18, 19]], tasks: [[14, 15]] },
    3: { goals: [[9999, 9999]] },
    4951: { isMission: false, goals: [[20, 21]] },
  }),
  [`${packages(1)}\\Startup_FR.pcc`]: packageFile([
    {
      className: "BioTlkFile",
      name: "GlobalTlk_tlk",
      binary: talkObject({
        10: "Trouver la balise",
        11: "Une balise est sur Eden Prime.",
        12: "La balise détruite",
        13: "Elle a explosé.",
        14: "Aller au port",
        15: "Le port est au nord.",
        16: "Fin",
        17: "Tout est fini.",
        18: "Un colis",
        20: "Cerberus",
        21: "Une cellule de Cerberus.",
        135823: "Citadelle",
        135824: "Eden Prime",
      }),
    },
  ]),
  [`${packages(2)}\\Startup_INT.pcc`]: questPackage({ 5: { goals: [[30, 31]], tasks: [[32, 33]] } }),
  [`${packages(2)}\\BIOGame_FRA.tlk`]: talkFile({
    30: "Dossier",
    31: "Un dossier.",
    32: "Parler à Mordin",
    180769: "Oméga",
  }),
  [`${packages(3)}\\SFXGameInfoSP_SF.pcc`]: questPackage({
    6: { goals: [[40, 41], [42, 43]] },
    71003: { goals: [[40, 41]] },
  }),
  [`${packages(3)}\\BIOGame_FRA.tlk`]: talkFile({ 40: "Priorité", 41: "Aller sur Mars.", 42: "Priorité", 43: "Fuir Mars." }),
};

const PLAYTHROUGH = {
  [`${SAVES}\\ME1\\Brynja00\\Brynja00_01.pcsav`]: me1({ quests: { 1: { tasks: [0] }, 2: { tasks: [0] }, 3: { tasks: [] } } }),
  [`${SAVES}\\ME1\\Brynja00\\Brynja00_02.pcsav`]: me1({
    date: [2026, 1, 2, 20, 0],
    playtimeSec: 2 * HOUR,
    level: 20,
    map: "BIOA_STA00",
    flags: [...ME1_STORY, 500, 3939, 3828],
    ints: { 47: 80, 46: 10 },
    quests: { 1: { tasks: [0, 1] }, 4951: { tasks: [] } },
  }),
  [`${SAVES}\\ME1\\Char\\Char_01.pcsav`]: me1({
    date: [2026, 1, 2, 20, 10],
    playtimeSec: 2 * HOUR + 600,
    level: 21,
    flags: [...ME1_STORY, 500, 3939, 3828, 3002],
    quests: { 1: { tasks: [0, 1] } },
  }),
  [`${SAVES}\\ME1\\Char\\Char_02.pcsav`]: me1({ careerId: "Unknown00" }),
  [`${SAVES}\\ME1\\PROFILE\\GamerProfile.pcsav`]: "settings",
  [`${SAVES}\\ME1\\Test00\\Test00_01.pcsav`]: me1({ playtimeSec: 60, date: [2025, 12, 1, 20, 0] }),
  [`${SAVES}\\ME2\\Brynja_01\\Save_0001.pcsav`]: me2({
    level: 5,
    importedFlags: [...ME1_STORY, 500, 3939, 3828, 3002],
    flags: ME2_STORY,
    ints: { 272: 5 },
    quests: { 5: { tasks: [0] } },
  }),
  [`${SAVES}\\ME2\\Brynja_01\\Broken.pcsav`]: "not a save",
  [`${SAVES}\\ME3\\Brynja_02\\Save_0001.pcsav`]: me3({
    level: 30,
    flags: [...ME2_STORY, 17_678],
    quests: { 6: { tasks: [], goal: 1 }, 71003: { tasks: [], goal: 0 } },
  }),
};

function setUp(files: Record<string, Uint8Array | string> = { ...INSTALL, ...PLAYTHROUGH }) {
  const io = oodleIo(filesIo(files));
  return { io, game: createMassEffectModule(io, { gameDir: "M:" }, "fr") };
}

describe("module", () => {
  it("lists one partie per Shepard", async () => {
    const { io, game } = setUp();
    expect(await game.listCharacters(io)).toEqual([
      expect.objectContaining({
        id: "ME1-Brynja00",
        name: "Brynja Shepard",
        level: 30,
        saveCount: 5,
        isProvisional: false,
        location: "Mass Effect 3 · Normandy SR-2",
      }),
      expect.objectContaining({ id: "ME1-Test00", saveCount: 1, isProvisional: true }),
    ]);
  });

  it("tells the missions, the choices and the squad, one game after the other", async () => {
    const { io, game } = setUp();
    const view = await loadView(io, game, "ME1-Brynja00", "fr");
    expect(view.episodes.map((e) => [e.id, e.levelStart, e.levelEnd, e.locations])).toEqual([
      ["me1_20260101200000", 1, 1, ["Mass Effect · Eden Prime"]],
      ["me1_20260102200000", 1, 21, ["Mass Effect · Citadelle", "Mass Effect · Eden Prime"]],
      // The level starts over with the next game.
      ["me2_20260201200000", 5, 5, ["Mass Effect 2 · Oméga"]],
      ["me3_20260301200000", 5, 30, ["Mass Effect 3 · Normandy SR-2"]],
    ]);
    const ids = view.episodes.map((e) => e.progressNew?.map((p) => p.id));
    expect(view.episodes[0].progressNew).toEqual([
      { id: "me1:start", text: "The game Mass Effect begins" },
      { id: "me1:shepard", text: expect.stringMatching(/a man: a colonist.*war hero/) },
      { id: "me1:1:g0", text: "Mission: Trouver la balise", detail: "Une balise est sur Eden Prime." },
      {
        id: "me1:1:t0",
        text: 'Objective given in the mission "Trouver la balise": Aller au port',
        detail: "Le port est au nord.",
      },
    ]);
    expect(ids[1]).toEqual(["me1:1:g1", "me1:1:done", "me1:f3939", "me1:f3828", "me1:f3002"]);
    // Nothing of Mass Effect 1 comes back.
    expect(ids[2]).toEqual(["me2:start", "me2:shepard", "me2:5:g0", "me2:5:t0", "me2:i272=5"]);
    expect(ids[3]).toEqual(["me3:start", "me3:shepard", "me3:6:g1", "me3:f17678"]);
  });

  it("keeps the journal to missions, in the writing language", async () => {
    const { io, game } = setUp();
    const { episodes } = await loadView(io, game, "ME1-Brynja00", "fr");
    expect(episodes[0].journalEnd).toEqual([
      { id: "me1:1", language: "fr", name: "Trouver la balise", status: "active", objectives: ["Aller au port"] },
    ]);
    expect(formatQuestChanges(episodes[1].journalStart, episodes[1].journalEnd)).toBe("- Completed: La balise détruite");
    expect(episodes[3].journalEnd).toEqual([
      { id: "me3:6", language: "fr", name: "Priorité", status: "active", objectives: ["Fuir Mars."] },
    ]);
  });

  it("promotes large stories filed as assignments, and tells how Shepard leans", async () => {
    const { io, game } = setUp();
    const file = "me1_20260102200000";
    const progress = (await game.readProgress!(io, "ME1-Brynja00", [file], "fr")).get(file);
    expect(progress).toContainEqual({ id: "me1:4951:g0", text: "Mission: Cerberus", detail: "Une cellule de Cerberus." });
    expect(progress).toContainEqual({ id: "me1:morality:paragon", text: expect.stringContaining("mostly Paragon") });
  });

  it("does without the games' files", async () => {
    const { io, game } = setUp(PLAYTHROUGH);
    const { episodes } = await loadView(io, game, "ME1-Brynja00", "fr");
    expect(episodes).toHaveLength(4);
    expect(episodes[0].locations).toEqual(["Mass Effect · Eden Prime"]);
    expect(episodes[0].journalEnd).toBeUndefined();
    expect(episodes[0].progressNew).toBeUndefined();
    expect(episodes.every((e) => e.isUnreadable)).toBe(true);
  });

  it("reads a game without one of its DLC, but not without its own texts", async () => {
    const dlc = "M:\\Game\\ME2\\BioGame\\DLC\\DLC_Test\\CookedPCConsole\\DLC_Test_FRA.tlk";
    const readable = async (files: Record<string, Uint8Array | string>) => {
      const { io, game } = setUp({ ...INSTALL, ...PLAYTHROUGH, ...files });
      return (await loadView(io, game, "ME1-Brynja00", "fr")).episodes.map((e) => !e.isUnreadable);
    };
    expect(await readable({ [dlc]: "damaged" })).toEqual([true, true, true, true]);
    // Mass Effect 3's first episode is told against the end of Mass Effect 2.
    expect(await readable({ [dlc]: talkFile({ 1: "Texte" }), [`${packages(2)}\\BIOGame_FRA.tlk`]: "damaged" })).toEqual([
      true, true, false, false,
    ]);
  });

  it("copies every save once", async () => {
    const { io, game } = setUp({
      ...PLAYTHROUGH,
      [`${BACKUPS}\\ME1-Brynja00\\0-Brynja00_01.pcsav`]: PLAYTHROUGH[`${SAVES}\\ME1\\Brynja00\\Brynja00_01.pcsav`],
      [`${BACKUPS}\\other\\file.txt`]: "",
    });
    const copies: string[] = [];
    const report = await game.backup({ ...io, copyFile: async (_src, dst) => copies.push(dst) > 0 }, "ME1-Brynja00");
    expect(copies.map((c) => c.slice(BACKUPS.length + 1))).toEqual([
      "ME1-Brynja00\\0-Brynja00_02.pcsav",
      "ME1-Test00\\0-Test00_01.pcsav",
      "ME2-Brynja_01\\0-Save_0001.pcsav",
      "ME2-Brynja_01\\0-Broken.pcsav",
      "ME3-Brynja_02\\0-Save_0001.pcsav",
      // The export of the Shepard who finished Mass Effect 1, with the career it names.
      "ME1-Brynja00\\0-Char_01.pcsav",
    ]);
    expect(report).toEqual({ copied: 6, skipped: 1, backupDir: BACKUPS });
    expect(await game.backupFolders(io)).toEqual([`${BACKUPS}\\ME1-Brynja00`]);
  });

  it("makes a copy again when the game replaced the save meanwhile, or when it was cut short", async () => {
    const { io, game } = setUp({ ...PLAYTHROUGH });
    const copy = `${BACKUPS}\\ME1-Brynja00\\0-Brynja00_01.pcsav`;
    const { copied } = await game.backup(io, "ME1-Brynja00");
    const whole = io.files.get(copy)!;
    io.files.set(copy, whole.subarray(0, 20));
    replaceAsCopied(io, "Brynja00_01.pcsav");
    expect(await game.backup(io, "ME1-Brynja00")).toMatchObject({ copied: 0, skipped: copied });
    expect(await game.backup(io, "ME1-Brynja00")).toMatchObject({ copied: 1, skipped: copied - 1 });
    expect(io.files.get(copy)).toEqual(Uint8Array.from([...whole, 0]));
  });

  it("reads backed-up saves the game has since removed", async () => {
    const { io, game } = setUp({ [`${BACKUPS}\\ME2-Brynja_01\\1700000000-Save_0001.pcsav`]: me2({}) });
    expect(await game.listCharacters(io)).toMatchObject([{ id: "ME2-Brynja_01", saveCount: 1 }]);
    await expect(game.loadCharacter(io, "ME1-Brynja00")).rejects.toThrow();
  });

  it("finds the game where Windows saw it run", async () => {
    const io = {
      ...filesIo({ "D:\\MELE\\Game\\ME1\\Binaries\\Win64\\MassEffect1.exe": "" }),
      readGameRegistry: async () => ({
        steamPath: null,
        programData: null,
        gogGames: [],
        installedPrograms: [],
        recognizedExes: ["C:\\Other.exe", "D:\\MELE\\Game\\ME2\\Binaries\\Win64\\MassEffect2.exe"],
      }),
    };
    const game = createMassEffectModule(io);
    expect(await game.installDir!(io)).toBe("D:\\MELE");
    expect(await game.detect(io)).toBe(true);
  });
});

describe("prompts", () => {
  it("does not list quests under way twice when the journal gives them", () => {
    const character = { id: "x", name: "Brynja Shepard", lastPlayedMs: 0, saveCount: 1 };
    const episode = {
      id: "e",
      number: 1,
      saves: [],
      startRealMs: 0,
      endRealMs: 0,
      locations: [],
      entries: [],
      journalEnd: [{ id: "q", name: "Quest", status: "active" as const, objectives: [] }],
      progressEnd: [{ id: "p", text: "Something done" }],
    };
    const prompt = statusPrompt("Game", character, { chapters: [], episodes: [] }, episode, "en");
    expect(prompt).toContain("QUEST JOURNAL AT THE LAST SAVE");
    expect(prompt).not.toContain("QUESTS UNDER WAY");
  });
});

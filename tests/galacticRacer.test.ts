import { describe, expect, it } from "vitest";
import { cleanUp, planCleanUp } from "../src/core/cleanup";
import { createGalacticRacerModule } from "../src/core/games/galacticracer";
import { dialogueEntries, progressItems } from "../src/core/games/galacticracer/progress";
import { readProfile } from "../src/core/games/galacticracer/saveFile";
import { gameTexts, NAMESPACES } from "../src/core/games/galacticracer/texts";
import { readLocres } from "../src/core/games/unreal/locres";
import { formatTranscript } from "../src/core/prompts";
import { buildEpisodes } from "../src/core/timeline";
import { profileFile, type ProfileFixture } from "./galacticRacerFixtures";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";
import { copyBlocks, locresFile, pakFile } from "./unrealFixtures";

const TEXTS = {
  Dialogue: {
    VO_ML_Promoter_Welcome_02_DarkEnigma: "I only came to <I>deliver</> a crate.",
    VO_ML_Promoter_Welcome_01_Promoter: "Welcome, racer!",
    VO_ML_Promoter_Welcome_03_DarkEnigma: "I only came to <I>deliver</> a crate.",
    VO_ML_Promoter_Welcome_04_Mechanic: "Go on, try it.",
    VO_ML_Antagonist_Taunt04_01_Antagonist: "Watch your back.",
    VO_ML_Antagonist_Taunt04_Extra_01_Antagonist: "Another conversation.",
  },
  CharacterText: {
    Promoter_Name: "Darius Pax",
    Mechanic_Name: "Hibi",
    Antagonist_Name: "Kestar Bool",
    DarkEnigma_Name: "Shade",
  },
  PlanetText: { Mastiff_Name: "Jakku", Mastiff_Desc: "A desert of wrecks.", Dalmation_Name: "Lantaana" },
  CampaignText: {
    UIActName_ActI: "ACT I: The Qualifier",
    UIActName_ActII: "ACT II: The League",
    Logbook_Milestone_Act1: "Shade joined the League.",
  },
  EndOfTourText: { Result_Won_Act1: "Qualified" },
  FavorText: { MechanicFavourA_1_Name: "Mad Genius", MentorFavour_1_Name: "Feet First" },
  MysteryInteractionText: { "106A_brief": "Biddy Blas challenges you to a bet." },
  Menus: { Unused: "Not kept" },
};
const texts = gameTexts(readLocres(locresFile(TEXTS), NAMESPACES));

const PROFILE: ProfileFixture = {
  conversations: ["VO.ML.Promoter.Welcome", "VO.ML.Unknown.Line", "VO.ML.Antagonist.Taunt04"],
  unlocks: [
    "Unlock.Cam.Tour1Done",
    "Unlock.Cam.Favours.MechanicA",
    "Unlock.Cam.Favours.MechanicA.UpgradeA",
    "Unlock.Cam.Favours.MentorA",
    "Unlock.Cam.Favours.SponsorA",
  ],
  act: 2,
  runs: [3, 1],
  planets: [
    [2, "Mastiff", 4],
    [1, "Mastiff", 7],
    [1, "Dalmatian", 2],
  ],
  mysteries: ["MYST_106A_Rager_FavourSequence"],
};

describe("Galactic Racer formats", () => {
  it("reads the profile: conversations, unlocks, act, runs, planets, encounters", () => {
    const profile = readProfile(profileFile(PROFILE));
    expect(profile.conversations).toEqual(PROFILE.conversations);
    expect(profile.unlocks).toEqual(PROFILE.unlocks);
    expect([profile.currentAct, profile.runsFinished, profile.runsFailed]).toEqual([2, 3, 1]);
    expect(profile.planets).toEqual([
      { act: 2, planet: "Mastiff", eventsStarted: 4 },
      { act: 1, planet: "Mastiff", eventsStarted: 7 },
      { act: 1, planet: "Dalmatian", eventsStarted: 2 },
    ]);
    expect(profile.mysteries).toEqual(["MYST_106A_Rager_FavourSequence"]);
  });

  it("refuses a profile part of which cannot be read, rather than counting less", () => {
    const bytes = profileFile(PROFILE);
    const name = "CampaignRunTrackers";
    const at = new TextDecoder("latin1").decode(bytes).indexOf(name);
    // The tag: name, type ArrayProperty<StructProperty<CampaignRunTracker>>, size, flags, item count.
    const view = new DataView(bytes.buffer);
    let p = at + name.length + 1;
    for (let i = 0; i < 3; i++) p += 4 + view.getInt32(p, true) + 4;
    const size = p;
    const count = size + 5;
    expect(view.getInt32(count, true)).toBe(1);
    const malformed = (offset: number, value: number) => {
      const copy = bytes.slice();
      new DataView(copy.buffer).setInt32(offset, value, true);
      return copy;
    };
    expect(() => readProfile(malformed(count, 1_000_000))).toThrow(/CampaignRunTrackers not read/);
    expect(() => readProfile(malformed(count, -1))).toThrow(/CampaignRunTrackers not read/);
    expect(() => readProfile(malformed(size, -200))).toThrow(/wrong size/);
  });

  it("refuses a save of another class", () => {
    const bytes = profileFile(PROFILE);
    const other = new TextDecoder("latin1").decode(bytes).replace("CampaignMetaSaveData", "CampaignXxxxSaveData");
    expect(() => readProfile(Uint8Array.from(other, (c) => c.charCodeAt(0)))).toThrow(/Not a Galactic Racer profile/);
  });

  it("reads the texts of the namespaces asked for, without markup, and orders conversation lines", () => {
    const locres = readLocres(locresFile(TEXTS), NAMESPACES);
    expect(locres.has("Menus")).toBe(false);
    expect(texts.text("CharacterText", "Promoter_Name")).toBe("Darius Pax");
    expect(texts.conversation("VO.ML.Promoter.Welcome").map((l) => [l.number, l.speaker, l.text])).toEqual([
      [1, "Promoter", "Welcome, racer!"],
      [2, "DarkEnigma", "I only came to deliver a crate."],
      [3, "DarkEnigma", "I only came to deliver a crate."],
      [4, "Mechanic", "Go on, try it."],
    ]);
    expect(texts.conversation("VO.ML.Antagonist.Taunt04").map((l) => l.text)).toEqual(["Watch your back."]);
  });
});

describe("Galactic Racer progress and dialogue", () => {
  it("turns the profile into progress items with the game's names", () => {
    const items = progressItems(readProfile(profileFile(PROFILE)), texts);
    expect(items.map((i) => [i.id, i.text, i.detail, i.isOngoing])).toEqual([
      ["act-1-done", "Act completed: ACT I: The Qualifier (Qualified)", "Shade joined the League.", undefined],
      ["act-2", "Act under way: ACT II: The League", undefined, true],
      ["planet-1-Mastiff", "Raced on Jakku during ACT I: The Qualifier", "A desert of wrecks.", undefined],
      ["planet-1-Dalmatian", "Raced on Lantaana during ACT I: The Qualifier", undefined, undefined],
      ["planet-2-Mastiff", "Raced on Jakku during ACT II: The League", undefined, undefined],
      ["favour-MechanicA", "Favour granted by Hibi: Mad Genius", undefined, undefined],
      ["favour-MentorA", "Favour obtained: Feet First", undefined, undefined],
      ["mystery-MYST_106A_Rager_FavourSequence", "Encounter completed: Biddy Blas challenges you to a bet.", undefined, undefined],
      ["runs-finished-3", "Runs finished so far: 3", undefined, undefined],
      ["runs-failed-1", "Runs failed so far: 1", undefined, undefined],
    ]);
  });

  it("gives one dialogue entry per conversation with text, Shade's lines as the player's", () => {
    const entries = dialogueEntries(PROFILE.conversations, texts);
    expect(entries.map((e) => [e.key, e.gameTime, e.speaker])).toEqual([
      ["VO.ML.Promoter.Welcome", 0, "Darius Pax & Hibi"],
      ["VO.ML.Antagonist.Taunt04", 2, "Kestar Bool"],
    ]);
    expect(formatTranscript(entries)).toBe(
      [
        "Darius Pax & Hibi [Promoter.Welcome]",
        "  Darius Pax: Welcome, racer!",
        "  You: I only came to deliver a crate.",
        "  Hibi: Go on, try it.",
        "",
        "Kestar Bool [Antagonist.Taunt04]",
        "  Watch your back.",
      ].join("\n"),
    );
  });
});

const SAVES = "S:\\SaveGames";
const ACCOUNT = `${SAVES}\\76500000000000000`;
const GAME = "M:\\Galactic Racer";
const BACKUP = "B:\\backup";
const T0 = Math.floor(Date.now() / 1000) - 3 * 24 * 3600;

function setup(profile: ProfileFixture, mtimeSec: number) {
  const io = filesIo({
    [`${ACCOUNT}\\GriffinSave.6.sav`]: profileFile(profile),
    [`${ACCOUNT}\\GriffinRun.0.6.sav`]: "run",
    [`${GAME}\\SWGR.exe`]: "exe",
    [`${GAME}\\Griffin\\Content\\Paks\\pakchunk0-Windows.pak`]: pakFile([
      { path: "Griffin/Content/Localization/Game/en/Game.locres", data: locresFile(TEXTS), oodleBlockSize: 4096 },
    ]),
  });
  const listDir = io.listDir;
  const mtimes = { mtimeMs: mtimeSec * 1000 };
  io.listDir = async (dir) => (await listDir(dir)).map((e) => (dir === ACCOUNT ? { ...e, ...mtimes } : e));
  const full = Object.assign(io, { decompressOodle: copyBlocks });
  const game = createGalacticRacerModule(full, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP });
  return { io: full, game, mtimes };
}

describe("Galactic Racer module", () => {
  it("lists one partie, Shade, and copies the profile, without the run nothing reads", async () => {
    const { io, game } = setup(PROFILE, T0);
    expect((await game.listCharacters(io)).map((c) => [c.id, c.name, c.saveCount])).toEqual([["shade", "Shade", 1]]);
    expect(await game.backup(io, "shade")).toMatchObject({ copied: 1, skipped: 0 });
    expect([...io.files.keys()].filter((p) => p.startsWith(BACKUP))).toEqual([`${BACKUP}\\shade\\${T0}-GriffinSave.6.sav`]);
    expect(await game.backup(io, "shade")).toMatchObject({ copied: 0, skipped: 1 });
  });

  it("makes a state's copy again when the game replaced it meanwhile, or when it was cut short", async () => {
    const { io, game } = setup(PROFILE, T0);
    const copy = `${BACKUP}\\shade\\${T0}-GriffinSave.6.sav`;
    replaceAsCopied(io, "GriffinSave.6.sav");
    expect(await game.backup(io, "shade")).toMatchObject({ copied: 0, skipped: 1 });
    expect(io.files.has(copy)).toBe(false);
    expect(await game.backup(io, "shade")).toMatchObject({ copied: 1, skipped: 0 });

    const whole = io.files.get(copy)!;
    io.files.set(copy, whole.subarray(0, 20));
    expect(await game.backup(io, "shade")).toMatchObject({ copied: 1, skipped: 0 });
    expect(io.files.get(copy)).toEqual(whole);
  });

  it("tells the first state as a prologue, then what each later state added", async () => {
    const { io, game, mtimes } = setup({ ...PROFILE, conversations: PROFILE.conversations.slice(0, 1) }, T0);
    await game.backup(io, "shade");
    // The game overwrites its profile: a conversation and a run later.
    io.files.set(`${ACCOUNT}\\GriffinSave.6.sav`, profileFile({ ...PROFILE, runs: [4, 1] }));
    mtimes.mtimeMs = (T0 + 7200) * 1000;

    const data = await game.loadCharacter(io, "shade", "ru");
    expect(data.saves.map((s) => s.file)).toEqual([`griffin_${T0}`, `griffin_${T0 + 7200}`]);
    expect(data.saves.every((s) => s.playtimeSec === undefined && (s.gameClockSec ?? 0) > 0)).toBe(true);
    const episodes = buildEpisodes(data);
    expect(episodes.map((e) => e.entries.map((x) => x.key))).toEqual([
      ["VO.ML.Promoter.Welcome"],
      ["VO.ML.Antagonist.Taunt04"],
    ]);

    const progress = await game.readProgress!(io, "shade", data.saves.map((s) => s.file), "ru");
    const before = new Set(progress.get(`griffin_${T0}`)!.map((p) => p.id));
    expect(progress.get(`griffin_${T0 + 7200}`)!.filter((p) => !before.has(p.id)).map((p) => p.id)).toEqual(["runs-finished-4"]);
  });

  it("cleans up the runs that earlier versions copied", async () => {
    const { io, game } = setup(PROFILE, T0);
    await game.backup(io, "shade");
    const run = `${BACKUP}\\shade\\${T0}-GriffinRun.0.6.sav`;
    io.files.set(run, new Uint8Array(7));
    expect(await planCleanUp(io, () => game, "en")).toEqual({ files: new Map([[run, 7]]), isIncomplete: false });
    // Without the game's texts, the conversations could not be seen to change.
    delete (io as { decompressOodle?: unknown }).decompressOodle;
    const unread = createGalacticRacerModule(io, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP });
    expect(await planCleanUp(io, () => unread, "en")).toEqual({ files: new Map(), isIncomplete: true });
  });

  it("removes nothing when a profile that stays is damaged between the question and the answer", async () => {
    const { io, game } = setup(PROFILE, T0);
    await game.backup(io, "shade");
    const run = `${BACKUP}\\shade\\${T0}-GriffinRun.0.6.sav`;
    io.files.set(run, new Uint8Array(7));
    io.moveToTrash = async (paths) => paths.forEach((path) => io.files.delete(path));
    const createGame = () => createGalacticRacerModule(io, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP });
    const plan = await planCleanUp(io, createGame, "en");
    expect([...plan.files.keys()]).toEqual([run]);
    io.files.set(`${BACKUP}\\shade\\${T0}-GriffinSave.6.sav`, new Uint8Array(4));
    expect(await cleanUp(io, createGame, plan, "en")).toEqual({ files: new Map(), isIncomplete: true });
    expect(io.files.has(run)).toBe(true);
  });

  it("keeps the dialogue out, not the saves, when the texts cannot be read", async () => {
    const { io, game } = setup(PROFILE, T0);
    delete (io as { decompressOodle?: unknown }).decompressOodle;
    const data = await game.loadCharacter(io, "shade");
    expect(data.saves).toHaveLength(1);
    expect(data.historyBySave.size).toBe(0);
    // So that no episode is written without its conversations.
    expect(buildEpisodes(data).map((e) => e.isUnreadable)).toEqual([true]);
  });

  it("refuses an unknown partie", async () => {
    const { io, game } = setup(PROFILE, T0);
    await expect(game.loadCharacter(io, "kliff")).rejects.toMatchObject({ info: { code: "noSaves" } });
  });
});

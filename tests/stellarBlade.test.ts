import { describe, expect, it } from "vitest";
import { createStellarBladeModule } from "../src/core/games/stellarblade";
import { pastSessions } from "../src/core/games/stellarblade/pastSessions";
import { endedAtMs, readSave, type RunState } from "../src/core/games/stellarblade/saveFile";
import { readSceneAsset } from "../src/core/games/stellarblade/sceneAsset";
import { loadScenes } from "../src/core/games/stellarblade/scenes";
import type { Language } from "../src/core/language";
import { formatTranscript } from "../src/core/prompts";
import { buildEpisodes } from "../src/core/timeline";
import { filesIo } from "./skyrimFixtures";
import { gameFiles, quest, runState, saveFile, scene, sceneArchive, sceneAsset, withUnread, type SaveFixture, type SceneFixture } from "./stellarBladeFixtures";
import { copyBlocks, props, shortGvasFile, Writer } from "./unrealFixtures";

const EVE = "Seq_Actor_EVE";
const PILOT = "Seq_Actor_Pilot";
const HOUR_MS = 3600 * 1000;
const T0 = (Math.floor(Date.now() / 1000) - 30 * 24 * 3600) * 1000;
const at = (hours: number) => T0 + hours * HOUR_MS;

const LEVEL = "GameDesign/Level";
const SCENES: Record<string, SceneFixture> = {
  // The film's asset only refers to its lines, and to the ways it can go on.
  [`${LEVEL}/Theater/MV_SD20_AfterBruteBattle_End`]: scene([], [
    `${LEVEL}/LevelSeq/MV_SD20_AfterBruteBattle_End`,
    `${LEVEL}/LevelSeq/TS_Landing_Stay`,
    `${LEVEL}/Common/Fade`,
  ]),
  // Not in the order they are said.
  [`${LEVEL}/LevelSeq/MV_SD20_AfterBruteBattle_End`]: scene([
    { key: "Seq_Landing_02", speaker: EVE, at: 5 },
    { key: "Seq_Landing_01", speaker: PILOT, at: 1 },
    { key: "Seq_Landing_NoText", speaker: PILOT, at: 8 },
  ]),
  [`${LEVEL}/LevelSeq/TS_Landing_Stay`]: scene([{ key: "Seq_Stay_01", speaker: EVE, at: 0 }, { key: "Seq_Stay_02", speaker: PILOT, at: 3 }]),
  [`${LEVEL}/LevelSeq/TS_Landing_Leave`]: scene([{ key: "Seq_Leave_01", speaker: EVE, at: 0 }]),
  [`${LEVEL}/Common/Fade`]: scene([{ key: "Seq_Fade", at: 0 }]),
  [`${LEVEL}/LevelSeq/MV_DED03_TakeoffToXion`]: scene([{ key: "Seq_Takeoff_01", speaker: PILOT, at: 0 }]),
  [`${LEVEL}/LevelSeq/Subtitle_Quest_Sub_018_01`]: scene([{ key: "Seq_Cat_01", at: 0 }]),
  [`${LEVEL}/LevelSeq/Subtitle_DED_LookThere`]: scene([{ key: "Seq_LookThere", speaker: PILOT, at: 0 }]),
  [`${LEVEL}/LevelSeq/Subtitle_NPC_Shop_Start_01`]: scene([{ key: "Seq_Welcome", at: 0 }, { key: "Seq_Welcome_02", at: 3 }]),
};
const TEXTS = {
  StringTable_Seq: {
    [EVE]: "<Eve>EVE</>",
    [PILOT]: "Brynja",
    Seq_Landing_01: "We\r\nlanded.",
    Seq_Landing_02: "Where?",
    Seq_Stay_01: "I stay.",
    Seq_Stay_02: "Fine.",
    Seq_Leave_01: "I leave.",
    Seq_Fade: "Shared.",
    Seq_Takeoff_01: "Hold on.",
    Seq_Cat_01: "Meow?",
    Seq_LookThere: "Look there!",
    Seq_Welcome: "Welcome.",
    Seq_Welcome_02: "Buy something.",
  },
  QuestStringTable: {
    Quest_Epic_01_Title: "First Steps",
    Quest_Epic_01_Desc: "The squad lands.",
    Quest_Epic_02_Title: "Second Wind",
    Quest_Sub_018_Title: "The Lost Cat",
    Quest_Sub_018_M01: "Find the cat.",
    Quest_Sub_018_M01_T01: "Look under the bridge.",
    Quest_Epic_Hidden_Desc: "A detour.",
  },
  StringTable_Records: { Records_DED_Memory_01_Title: "A Letter", Records_DED_Memory_02_Title: "A Diary", Records_DED_Passcode_01_Title: "Door code" },
  CharacterStringTable: { Char_M_Gorilla_Name: "Stonefist", Char_M_GorillaKing_Name: "The King", Char_N_Keeper_Name: "Keeper" },
  StringTable_Activity: {
    Activity_SD_PlayableArea_Activity_Name: "Landing Field",
    Activity_DED_Harbour_Activity_Name: "Old Harbour",
    Activity_DED_Brute_Activity_Name: "Stonefist",
    Activity_Ending_NewMemory_Activity_Name: "A New Day",
    Activity_Ending_NewMemory_Activity_Desc: "Nobody was left behind.",
  },
  StringTable_UI: { UI_CampAlias_DED10_Camp_01: "Harbour Camp", UI_CampAlias_DED10_Camp_02: "Bridge Camp", UI_RegionAlias_E04: "The City" },
};

const GAME = "M:\\StellarBlade";
const PAKS = `${GAME}\\SB\\Content\\Paks`;
const SAVES = "S:\\SaveGames";
const ACCOUNT = `${SAVES}\\1234`;
const LIVE = `${ACCOUNT}\\StellarBladeSave00.sav`;
const OLD = `${ACCOUNT}\\Backup\\StellarBladeSave00_Old.sav`;
const BACKUP = "B:\\backup";
const SCENE_CACHE = "A:\\cache\\stellar-blade-scenes.json";

const FIRST_DAY = runState({
  quests: [quest("Quest_Epic_01", at(1))],
  scenes: ["NPCSpawn_Ship", "MV_SD20_AfterBruteBattle_End", "TS_Landing_Stay"],
  milestones: ["SD_StarDescent_EnterZoneTrigger", "Kill_Character_SD_M_Gorilla_01", "Complete_Quest_Quest_Epic_01"],
  camps: ["DED10_Camp_01"],
  lastCamp: "DED10_Camp_01",
});
/** A day later: another main quest, and a side quest under way. */
const SECOND_DAY = runState({
  quests: [...FIRST_DAY.quests, quest("Quest_Epic_02", at(25)), quest("Quest_Sub_018", at(25), ["Quest_Sub_018_M01_T01"])],
  scenes: [...FIRST_DAY.scenes, "Subtitle_DED_LookThere", "Subtitle_NPC_Shop_Start_01", "MV_DED03_TakeoffToXion"],
  milestones: [
    ...FIRST_DAY.milestones,
    "DED_Harbour_EnterZone",
    "DED_Brute_EnterZone",
    "Kill_Character_DED_M_GorillaBroken_02",
    "Kill_Character_DED_M_Crab",
    "Ach_Album_Unlock_Item_Records_DED_Memory_01",
    "Ach_Album_Unlock_Item_Records_DED_Passcode_01",
    "Complete_Quest_Quest_Epic_02",
    "Xion_XionAftDED_EnterZoneTrigger",
  ],
  camps: ["DED10_Camp_01", "DED10_Camp_02"],
  lastCamp: "DED10_Camp_02",
});
const SAVE_1: SaveFixture = { savedAtMs: at(1.5), startedAtMs: at(0), playtimeSec: 5000, state: FIRST_DAY };
const SAVE_2: SaveFixture = { savedAtMs: at(25.5), startedAtMs: at(0), playtimeSec: 12_000, state: SECOND_DAY };

/** The game writes when a run began in local time. */
const runIdAt = (ms: number) => `run-${(ms - new Date(ms).getTimezoneOffset() * 60_000) / 1000}`;
const RUN = runIdAt(at(0));
const fileOf = (run: string, ms: number) => `${run}_${ms / 1000}`;

function setup(saves: Record<string, SaveFixture>) {
  const io = filesIo({ ...gameFiles(PAKS, SCENES, TEXTS), [`${ACCOUNT}\\StellarBladeSetting.sav`]: "other" });
  const mtimes = new Map<string, number>();
  const put = (path: string, save: SaveFixture) => {
    io.files.set(path, saveFile(save));
    mtimes.set(path, save.savedAtMs);
  };
  for (const [path, save] of Object.entries(saves)) put(path, save);
  const listDir = io.listDir;
  io.listDir = async (dir) => (await listDir(dir)).map((e) => ({ ...e, mtimeMs: mtimes.get(`${dir}\\${e.name}`) ?? e.mtimeMs }));
  const full = Object.assign(io, { decompressOodle: copyBlocks });
  const game = createStellarBladeModule(full, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP });
  /** What each save tells that the one before did not. */
  async function told(id: string): Promise<string[][]> {
    const files = (await game.loadCharacter(full, id, "en")).saves.map((s) => s.file);
    const progress = await game.readProgress!(full, id, files, "en");
    const known = new Set<string>();
    return files.map((file) => {
      const added = progress.get(file)!.filter((i) => !known.has(i.id));
      for (const { id: item } of added) known.add(item);
      return added.map((i) => i.text);
    });
  }
  return { io: full, game, put, mtimes, told };
}

describe("Stellar Blade save", () => {
  it("reads the dates, the playtime and what the run holds", () => {
    expect(readSave(saveFile(SAVE_2))).toEqual({
      savedAtMs: at(25.5),
      playtimeSec: 12_000,
      cycle: 0,
      run: Number(RUN.slice(4)),
      state: SECOND_DAY,
      before: undefined,
    });
  });

  it("gives the stage of a quest that lists no task", () => {
    const state = runState({ quests: [quest("Quest_Sub_018", at(1), [])] });
    expect(readSave(saveFile({ ...SAVE_1, state })).state.quests[0].objectives).toEqual(["Quest_Sub_018_M01"]);
  });

  it("takes off what a New Game+ kept of the run before", () => {
    const ending = { id: "SaveLily", localMs: at(26) };
    const before: RunState = { ...SECOND_DAY, ending };
    const state = runState({
      scenes: [...SECOND_DAY.scenes, "TS_Landing_Leave"],
      milestones: ["Ach_Album_Unlock_Item_Records_DED_Memory_01", "SD_StarDescent_EnterZoneTrigger", "Ach_Album_Unlock_Item_Records_DED_Memory_02"],
      ending,
    });
    const save = readSave(saveFile({ savedAtMs: at(30), startedAtMs: at(29), playtimeSec: 13_000, cycle: 1, state, before }));
    expect(save.before).toEqual(before);
    expect(save.state).toEqual({
      ...state,
      scenes: ["TS_Landing_Leave"],
      milestones: ["SD_StarDescent_EnterZoneTrigger", "Ach_Album_Unlock_Item_Records_DED_Memory_02"],
      ending: undefined,
      lastCamp: undefined,
    });
  });

  it("reads a run that has just begun, without the parts still empty", () => {
    const save = { ...SAVE_1, state: runState({ scenes: ["NPCSpawn_Ship"] }), absent: ["DataMap_SBQuest", "SBAchievement", "UIStorage", "DataMap_SBActor"] };
    expect(readSave(saveFile(save)).state).toEqual({ ...save.state, lastCamp: undefined, ending: undefined });
  });

  it("refuses a save without one of its parts once quests are completed", () => {
    for (const part of ["DataMap_SBQuest", "TheaterStorage", "UIStorage"]) {
      expect(() => readSave(saveFile({ ...SAVE_1, absent: [part] }))).toThrow(`without ${part}`);
    }
  });

  const VALUES = ["TaskGroupState", "TaskState", "LastUpdateTimestamp", "bCompleted", "DotAlias", "SoundEventAlias"];
  it.each(VALUES)("refuses a save whose %s cannot be read, rather than counting less", (value) => {
    expect(() => readSave(withUnread(saveFile(SAVE_2), value))).toThrow(value);
  });

  it("refuses a save whose ending before a New Game+ cannot be read", () => {
    const ended = { ...SECOND_DAY, ending: { id: "SaveLily", localMs: at(26) } };
    const again = saveFile({ savedAtMs: at(30), startedAtMs: at(29), playtimeSec: 13_000, cycle: 1, state: ended, before: ended });
    expect(() => readSave(withUnread(again, "EndingTimeStamp_SaveLily"))).toThrow("EndingTimeStamp_SaveLily");
  });

  it("refuses another file, a save of another class, and one cut short", () => {
    const wrap = (gvas: Uint8Array) => new Writer().bytes(new TextEncoder().encode("EVAS")).i32(1).bytes(gvas).done();
    expect(() => readSave(new TextEncoder().encode("half written"))).toThrow(/Not a Stellar Blade save/);
    expect(() => readSave(wrap(shortGvasFile("/Script/SB.Other", props())))).toThrow(/Not a Stellar Blade save/);
    expect(() => readSave(wrap(shortGvasFile("/Script/SB.SBSaveGame", props())))).toThrow(/without its dates/);
    const bytes = saveFile(SAVE_1);
    expect(() => readSave(bytes.subarray(0, bytes.length - 60))).toThrow();
  });
});

describe("Stellar Blade scenes", () => {
  it("gives the lines in the order they are said, with who speaks", () => {
    expect(readSceneAsset(sceneAsset(SCENES[`${LEVEL}/LevelSeq/MV_SD20_AfterBruteBattle_End`])).lines).toEqual([
      { key: "Seq_Landing_01", speaker: PILOT },
      { key: "Seq_Landing_02", speaker: EVE },
      { key: "Seq_Landing_NoText", speaker: PILOT },
    ]);
  });

  it("keeps a line without a time after the one before it", () => {
    const { lines } = readSceneAsset(sceneAsset(scene([{ key: "Seq_B", at: 4 }, { key: "Seq_C" }, { key: "Seq_A", at: -1 }])));
    expect(lines.map((l) => l.key)).toEqual(["Seq_A", "Seq_B", "Seq_C"]);
  });

  it("gives the scenes it refers to, without the transitions they share", () => {
    expect(readSceneAsset(sceneAsset(SCENES[`${LEVEL}/Theater/MV_SD20_AfterBruteBattle_End`])).scenes).toEqual([
      `SB/Content/${LEVEL}/LevelSeq/MV_SD20_AfterBruteBattle_End.uasset`,
      `SB/Content/${LEVEL}/LevelSeq/TS_Landing_Stay.uasset`,
    ]);
  });
});

describe("Stellar Blade scenes made of several", () => {
  const line = (key: string, at = 0) => scene([{ key, at }]);
  async function linesOf(scenes: Record<string, SceneFixture>, archives: Record<string, Uint8Array> = {}): Promise<string[]> {
    const io = Object.assign(filesIo({ ...gameFiles(PAKS, scenes, TEXTS), ...archives }), { decompressOodle: copyBlocks });
    return (await loadScenes(io, GAME, ["Film"])).get("Film")!.map((l) => l.key);
  }

  it("follows the time each part is played at, whatever the order of the file", async () => {
    const lines = await linesOf({
      [`${LEVEL}/LevelSeq/Film`]: scene([{ key: "Seq_Own", at: 5 }], [
        { path: `${LEVEL}/Subtitle/End`, at: 20 },
        { path: `${LEVEL}/LevelSeq/Film_Transit`, at: -10 },
      ]),
      [`${LEVEL}/LevelSeq/Film_Transit`]: scene([], [{ path: `${LEVEL}/Subtitle/Start`, at: 0 }]),
      [`${LEVEL}/Subtitle/Start`]: line("Seq_Start", 3),
      [`${LEVEL}/Subtitle/End`]: line("Seq_End"),
    });
    expect(lines).toEqual(["Seq_Start", "Seq_Own", "Seq_End"]);
  });

  it("follows the list of what to play when nothing is timed, then gives what is only named", async () => {
    const lines = await linesOf({
      [`${LEVEL}/Dialogue/AfterFilm`]: line("Seq_After"),
      [`${LEVEL}/Dialogue/Named`]: line("Seq_Named"),
      [`${LEVEL}/LevelSeq/Film`]: line("Seq_Film"),
      [`${LEVEL}/Theater/Film`]: scene([], [
        { path: `${LEVEL}/Dialogue/Named`, at: null },
        `${LEVEL}/LevelSeq/Film`,
        `${LEVEL}/Dialogue/AfterFilm`,
      ]),
    });
    expect(lines).toEqual(["Seq_Film", "Seq_After", "Seq_Named"]);
  });

  it("starts with the asset that has lines when two of one name do not refer to each other", async () => {
    const lines = await linesOf({
      [`${LEVEL}/LevelSeq/After`]: line("Seq_After"),
      [`${LEVEL}/Theater/Film`]: scene([], [`${LEVEL}/LevelSeq/After`]),
      [`${LEVEL}/LevelSeq/Film`]: line("Seq_Film"),
    });
    expect(lines).toEqual(["Seq_Film", "Seq_After"]);
  });

  it("reads the asset of a patch archive in place of the first one", async () => {
    const path = `${LEVEL}/LevelSeq/Film`;
    const patches = [10, 2].map((n) => sceneArchive(PAKS, `pakchunk0-WindowsNoEditor_${n}_P`, { [path]: line(`Seq_Patch${n}`) }));
    expect(await linesOf({ [path]: line("Seq_Film") }, Object.assign({}, ...patches))).toEqual(["Seq_Patch10"]);
  });

  it("refuses an asset of another form", () => {
    expect(() => readSceneAsset(new Uint8Array(200).fill(9))).toThrow(/unknown form/);
    expect(() => readSceneAsset(sceneAsset(scene([])).subarray(0, 40))).toThrow(/cut short/);
    expect(() => readSceneAsset(new Uint8Array(200))).toThrow(/unknown form/);
  });
});

describe("Stellar Blade sessions before the oldest save", () => {
  it("cuts them where hours went by between two quests", () => {
    const sessions = pastSessions(SECOND_DAY, at(100));
    expect(sessions.map((s) => [s.startMs, s.endMs])).toEqual([
      [at(1), at(1)],
      [at(25), at(25)],
    ]);
    // What was seen between the two goes to the second.
    expect(sessions[0].state.scenes).toEqual(FIRST_DAY.scenes.slice(0, 2));
    expect(sessions[0].state.milestones).toEqual(FIRST_DAY.milestones);
    expect(sessions[1].state.milestones[sessions[1].state.milestones.length - 1]).toBe("Complete_Quest_Quest_Epic_02");
    expect(sessions[1].state.quests.map((q) => q.id)).toEqual(["Quest_Epic_01", "Quest_Epic_02"]);
  });

  it("leaves out the session the save was made in", () => {
    expect(pastSessions(SECOND_DAY, at(25.5)).map((s) => s.endMs)).toEqual([at(1)]);
    expect(pastSessions(FIRST_DAY, at(1.5))).toEqual([]);
  });

  it("is not misled by a scene seen long after its quest", () => {
    const state = runState({
      quests: [quest("Quest_Sub_001", at(1)), quest("Quest_Sub_002", at(25)), quest("Quest_Sub_003", at(49))],
      scenes: ["Subtitle_Quest_Sub_001_01", "Subtitle_Quest_Sub_002_01", "Subtitle_Quest_Sub_003_01", "Subtitle_Quest_Sub_001_02"],
    });
    expect(pastSessions(state, at(100)).map((s) => s.state.scenes.length)).toEqual([1, 2, 3]);
  });
});

describe("Stellar Blade sessions with an ending or a quest lost", () => {
  it("tells them in the session they happened in", () => {
    const ending = { id: "SaveLily", localMs: at(25.75 + 9) };
    const lost = { ...quest("Quest_Sub_018", at(25.5)), state: "ended" as const };
    const state = runState({ ...SECOND_DAY, quests: [...FIRST_DAY.quests, quest("Quest_Epic_02", at(25)), lost], ending });
    const [first, second, ...others] = pastSessions(state, at(100));
    expect(others).toEqual([]);
    expect([first.state.ending, first.state.quests.length]).toEqual([undefined, 1]);
    expect([second.endMs, second.state.ending, second.state.quests[2]]).toEqual([at(25.75), ending, lost]);
  });

  it("tells an ending far from any quest with what came next, not in a session of its own", () => {
    const quests = [...FIRST_DAY.quests, quest("Quest_Epic_02", at(21))];
    const ending = { id: "SaveLily", localMs: at(44.5 + 2) };
    const endings = (state: RunState, savedAtMs: number) => pastSessions(state, savedAtMs).map((s) => s.state.ending);
    // Here the save, made half an hour later.
    expect(endings(runState({ ...SECOND_DAY, quests, ending }), at(45))).toEqual([undefined, undefined]);
    const laterQuest = quest("Quest_Sub_018", at(60));
    expect(endings(runState({ ...SECOND_DAY, quests: [...quests, laterQuest], ending }), at(100))).toEqual([undefined, undefined, ending]);
  });

  describe("date of the ending", () => {
    const quests = [...FIRST_DAY.quests, quest("Quest_Epic_02", at(25)), quest("Quest_Sub_018", at(25.9))];
    /** The date worked out, in hours, for an ending the PC dated in a time zone so far from UTC. */
    const dated = (endedAt: number, offset: number, state = quests) =>
      (endedAtMs(runState({ quests: state, ending: { id: "SaveLily", localMs: at(endedAt + offset) } }))! - at(0)) / (at(1) - at(0));

    it("is the same in every time zone, in the hour after the last main quest", () => {
      for (const offset of [-12, -5, 0, 9, 14]) expect(dated(25.75, offset)).toBe(25.75);
      // Half an hour off: not the right time, but the same one wherever the save is read.
      expect(dated(25.75, 5.5)).toBe(25.25);
    });

    it("leaves it in its own session when it comes a day later, or when the quest was done again since", () => {
      for (const offset of [-5, 0, 2, 9]) {
        const nextDay = dated(48.75, offset);
        expect(nextDay).toBeGreaterThan(25 + 3);
        expect(nextDay).toBeLessThanOrEqual(48.75);
        expect(dated(25.75, offset, [...quests, quest("Quest_Epic_13", at(70))])).toBe(25.75);
      }
    });

    it("needs no quest with a date", () => {
      for (const offset of [-5, 0, 9]) expect(Math.abs(dated(25.75, offset, []) - 25.75)).toBeLessThan(24);
    });
  });
});

describe("Stellar Blade module", () => {
  it("tells each state in the game's words, a scene once", async () => {
    const { io, game, told } = setup({ [LIVE]: SAVE_2, [OLD]: SAVE_1 });
    expect((await game.listCharacters(io)).map((c) => [c.id, c.name, c.saveCount])).toEqual([[RUN, "EVE", 2]]);
    const data = await game.loadCharacter(io, RUN, "en");
    expect(data.saves.map((s) => [s.file, s.playtimeSec, s.location])).toEqual([
      [fileOf(RUN, at(1.5)), 5000, "Harbour Camp"],
      [fileOf(RUN, at(25.5)), 12_000, "Bridge Camp"],
    ]);
    const episodes = buildEpisodes(data);
    expect(episodes).toHaveLength(2);
    // The answer the player gave is theirs; the other one is not told.
    expect(formatTranscript(episodes[0].entries)).toBe(
      "Brynja & EVE (the player's character)\n  Brynja: We landed.\n  EVE: Where?\n\nEVE (the player's character) & Brynja\n  You: I stay.\n  Brynja: Fine.",
    );
    // Neither the line called out in passing nor the shop's.
    expect(formatTranscript(episodes[1].entries)).toBe("Brynja\n  Hold on.");
    expect(await told(RUN)).toEqual([
      ['Completed the main quest "First Steps"', "Defeated the boss Stonefist", "Reached Landing Field", 'Found the camp "Harbour Camp"'],
      [
        'Completed the main quest "Second Wind"',
        "Defeated Stonefist again, elsewhere",
        "Reached Old Harbour",
        "Reached The City",
        'Found the camp "Bridge Camp"',
        'Found the document "A Letter"',
      ],
    ]);
  });

  it("gives the quest journal, with what is under way", async () => {
    const { io, game } = setup({ [LIVE]: SAVE_2 });
    const file = fileOf(RUN, at(25.5));
    expect((await game.readJournals!(io, RUN, [file], "en")).get(file)).toEqual([
      { id: "Quest_Epic_01", name: "First Steps", status: "completed", objectives: [], language: "en" },
      { id: "Quest_Epic_02", name: "Second Wind", status: "completed", objectives: [], language: "en" },
      { id: "Quest_Sub_018", name: "The Lost Cat", status: "active", objectives: ["Look under the bridge."], language: "en" },
    ]);
  });

  it("tells a quest the game gives no title", async () => {
    const { io, game } = setup({ [LIVE]: { ...SAVE_1, state: runState({ quests: [quest("Quest_Epic_Hidden", at(1)), quest("System_Check", at(1))] }) } });
    const file = fileOf(RUN, at(1.5));
    expect((await game.readProgress!(io, RUN, [file], "en")).get(file)).toEqual([
      { id: "quest-Quest_Epic_Hidden", text: "Completed the main quest, which the game leaves without a title", detail: "A detour." },
    ]);
    expect((await game.readJournals!(io, RUN, [file], "en")).get(file)).toEqual([]);
  });

  it("gives an episode to each session before the oldest save, without a playtime", async () => {
    const { io, game, put, told } = setup({ [LIVE]: SAVE_2 });
    const episodes = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
    expect(episodes.map((e) => [e.id, e.endRealMs, e.playtimeEndSec, e.entries.map((x) => x.key)])).toEqual([
      [fileOf(RUN, at(1)), at(1), undefined, ["MV_SD20_AfterBruteBattle_End"]],
      [fileOf(RUN, at(25.5)), at(25.5), undefined, ["TS_Landing_Stay", "MV_DED03_TakeoffToXion"]],
    ]);
    // When the camps were found is lost: they are not told as new.
    expect((await told(RUN)).flat().filter((t) => t.includes("camp"))).toEqual([]);

    // Playing on changes none of them, and the playtime is known from there.
    await game.backup(io, RUN);
    put(LIVE, { ...SAVE_2, savedAtMs: at(50), playtimeSec: 15_600, state: { ...SECOND_DAY, scenes: [...SECOND_DAY.scenes, "Subtitle_Quest_Sub_018_01"] } });
    const later = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
    expect(later.slice(0, 2)).toEqual(episodes);
    expect(later[2]).toMatchObject({ playtimeStartSec: 12_000, playtimeEndSec: 15_600 });
    expect(formatTranscript(later[2].entries)).toBe("Unknown voice\n  Meow?");
  });

  it("gives no playtime to the session of the oldest save, whatever the saves in it", async () => {
    const next = { ...SAVE_2, savedAtMs: at(25.6), playtimeSec: 12_360 };
    const { io, game } = setup({ [LIVE]: next, [OLD]: SAVE_2 });
    const [, episode, ...others] = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
    expect(others).toEqual([]);
    expect([episode.saves.length, episode.playtimeStartSec, episode.playtimeEndSec]).toEqual([2, undefined, undefined]);
  });

  it("keeps in one episode the saves of a session that went on, however far apart", async () => {
    // Half an hour played between the first two, then a break.
    const next = { ...SAVE_2, savedAtMs: at(26), playtimeSec: 13_800 };
    const later = { ...SAVE_2, savedAtMs: at(30), playtimeSec: 15_600 };
    const { io, game } = setup({ [LIVE]: later, [OLD]: next, [`${BACKUP}\\${RUN}\\1-StellarBladeSave.sav`]: SAVE_2 });
    const episodes = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
    expect(episodes.map((e) => [e.id, e.startRealMs, e.endRealMs, e.playtimeStartSec, e.playtimeEndSec])).toEqual([
      [fileOf(RUN, at(1)), at(1), at(1), undefined, undefined],
      [fileOf(RUN, at(25.5)), at(25.5), at(26), undefined, undefined],
      [fileOf(RUN, at(30)), at(29.5), at(30), 13_800, 15_600],
    ]);
  });

  it("works out the sessions before the oldest save from one the player did not come back from", async () => {
    // A quest lost by loading the save made just before it.
    const abandoned = { ...SAVE_2, savedAtMs: at(49), playtimeSec: 12_200, state: { ...SECOND_DAY, quests: [...SECOND_DAY.quests.slice(0, 2), quest("Quest_Sub_018", at(35))] } };
    const { io, game, told } = setup({ [OLD]: abandoned, [LIVE]: { ...SAVE_2, savedAtMs: at(50), playtimeSec: 12_150 } });
    const episodes = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
    expect(episodes.map((e) => e.endRealMs)).toEqual([at(1), at(25), at(50)]);
    expect((await told(RUN)).flat().filter((t) => t.includes("The Lost Cat"))).toEqual([]);
  });

  it("tells once a boss beaten in two forms in one place", async () => {
    const milestones = ["Kill_Character_DED_M_Gorilla_01", "Kill_Character_DED_M_GorillaBroken_01", "Kill_Character_WLA_M_GorillaBroken_01"];
    const { told } = setup({ [LIVE]: { ...SAVE_1, state: runState({ milestones }) } });
    expect(await told(RUN)).toEqual([["Defeated the boss Stonefist", "Defeated Stonefist again, elsewhere"]]);
  });

  it("copies each state once, in the folder of its run, and waits for a save being written", async () => {
    const { io, game, mtimes } = setup({ [LIVE]: SAVE_2, [OLD]: SAVE_1 });
    mtimes.set(LIVE, Date.now());
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 1, skipped: 1 });
    mtimes.set(LIVE, at(25.5));
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 1, skipped: 1 });
    expect([...io.files.keys()].filter((p) => p.startsWith(BACKUP)).sort()).toEqual(
      [SAVE_1, SAVE_2].map((s) => `${BACKUP}\\${RUN}\\${s.savedAtMs / 1000}-StellarBladeSave.sav`),
    );
    expect(await game.backupFolders!(io)).toEqual([`${BACKUP}\\${RUN}`]);
  });

  it("makes a copy cut short again, and none of a save replaced meanwhile", async () => {
    const { io, game, put } = setup({ [LIVE]: SAVE_1 });
    const copy = `${BACKUP}\\${RUN}\\${SAVE_1.savedAtMs / 1000}-StellarBladeSave.sav`;
    io.files.set(copy, saveFile(SAVE_1).subarray(0, 300));
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 1, skipped: 0 });
    expect(io.files.get(copy)).toEqual(saveFile(SAVE_1));

    io.files.delete(copy);
    // The game writes the next save once this one is listed, before it is read.
    const readBytes = io.readBytes;
    const other = createStellarBladeModule(io, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP });
    io.readBytes = async (path, ...range) => {
      if (path === LIVE) put(LIVE, SAVE_2);
      return readBytes(path, ...range);
    };
    expect(await other.backup(io, RUN)).toMatchObject({ copied: 0, skipped: 1 });
    expect([...io.files.keys()].filter((p) => p.startsWith(BACKUP))).toEqual([]);
  });

  it("makes no copy as the game replaces the save, and both the next time", async () => {
    const { io, game, put } = setup({ [LIVE]: SAVE_1 });
    const copyFile = io.copyFile;
    // The next save comes between the check and the copy, and the game keeps the one before.
    io.copyFile = async (src, dst, seen) => {
      put(LIVE, SAVE_2);
      put(OLD, SAVE_1);
      return copyFile(src, dst, seen);
    };
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 0, skipped: 1 });
    io.copyFile = copyFile;
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 2, skipped: 0 });
    for (const save of [SAVE_1, SAVE_2]) {
      expect(io.files.get(`${BACKUP}\\${RUN}\\${save.savedAtMs / 1000}-StellarBladeSave.sav`)).toEqual(saveFile(save));
    }
  });

  it("leaves a copy in use for the next time, and makes the others", async () => {
    const { io, game } = setup({ [OLD]: SAVE_1, [LIVE]: SAVE_2 });
    const inUse = `${BACKUP}\\${RUN}\\${SAVE_1.savedAtMs / 1000}-StellarBladeSave.sav`;
    io.files.set(inUse, saveFile(SAVE_1));
    const { readBytes, copyFile } = io;
    const refuse = (path: string) => {
      if (path === inUse) throw new Error("locked");
    };
    io.readBytes = async (path, ...range) => (refuse(path), readBytes(path, ...range));
    io.copyFile = async (src, dst, seen) => (refuse(dst), copyFile(src, dst, seen));
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 1, skipped: 1 });
  });

  it("reads a copy made again anew, even of the same size and date", async () => {
    const { io, game } = setup({ [LIVE]: SAVE_1 });
    const copy = `${BACKUP}\\${RUN}\\${SAVE_1.savedAtMs / 1000}-StellarBladeSave.sav`;
    const other = saveFile({ ...SAVE_1, savedAtMs: SAVE_1.savedAtMs + 60_000 });
    expect(other.length).toBe(saveFile(SAVE_1).length);
    io.files.set(copy, other);
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 1, skipped: 0 });
    expect(await game.backup(io, RUN)).toMatchObject({ copied: 0, skipped: 1 });
    expect(io.files.get(copy)).toEqual(saveFile(SAVE_1));
  });

  it("goes on when a damaged copy can be read but not replaced, not when none can be made", async () => {
    const { io, game } = setup({ [OLD]: SAVE_1, [LIVE]: SAVE_2 });
    const copyOf = (save: SaveFixture) => `${BACKUP}\\${RUN}\\${save.savedAtMs / 1000}-StellarBladeSave.sav`;
    const copyFile = io.copyFile;
    // Whichever comes first, the other one is copied.
    for (const [locked, other] of [[SAVE_1, SAVE_2], [SAVE_2, SAVE_1]]) {
      io.files.set(copyOf(locked), saveFile(locked).subarray(0, 300));
      io.files.delete(copyOf(other));
      io.copyFile = async (src, dst, seen) => {
        if (dst === copyOf(locked)) throw new Error("locked");
        return copyFile(src, dst, seen);
      };
      expect(await game.backup(io, RUN)).toMatchObject({ copied: 1, skipped: 1 });
      expect(io.files.get(copyOf(other))).toEqual(saveFile(other));
    }
    io.files.delete(copyOf(SAVE_2));
    await expect(game.backup(io, RUN)).rejects.toThrow("locked");
  });

  it("tells nothing of a run while one of its copies is damaged, and goes on with the others", async () => {
    const other: SaveFixture = { savedAtMs: at(-9), startedAtMs: at(-10), playtimeSec: 3000, state: FIRST_DAY };
    const otherId = runIdAt(at(-10));
    const { io, game, put } = setup({ [LIVE]: SAVE_2 });
    put(`${BACKUP}\\${otherId}\\2-StellarBladeSave.sav`, other);
    const damaged = `${BACKUP}\\${otherId}\\1-StellarBladeSave.sav`;
    io.files.set(damaged, saveFile(other).subarray(0, 300));
    await expect(game.loadCharacter(io, otherId, "en")).rejects.toMatchObject({ info: { code: "unreadableFile", path: damaged } });
    expect((await game.loadCharacter(io, RUN, "en")).saves).toHaveLength(2);
    // Without any other save of its run, it could be the one this run is told with.
    io.files.delete(`${BACKUP}\\${otherId}\\2-StellarBladeSave.sav`);
    await expect(game.loadCharacter(io, RUN, "en")).rejects.toMatchObject({ info: { code: "unreadableFile", path: damaged } });
  });

  it("tells nothing while a copy cannot be opened, rather than other episodes", async () => {
    const { io, game } = setup({ [LIVE]: SAVE_2 });
    const copy = `${BACKUP}\\${RUN}\\${SAVE_1.savedAtMs / 1000}-StellarBladeSave.sav`;
    io.files.set(copy, saveFile(SAVE_1));
    const readBytes = io.readBytes;
    io.readBytes = async (path, ...range) => {
      if (path === copy) throw new Error("locked");
      return readBytes(path, ...range);
    };
    expect((await game.listCharacters(io)).map((c) => c.id)).toEqual([RUN]);
    await expect(game.loadCharacter(io, RUN, "en")).rejects.toMatchObject({ info: { code: "unreadableFile", path: copy } });
    io.readBytes = readBytes;
    expect((await game.loadCharacter(io, RUN, "en")).saves.map((s) => s.file)).toContain(fileOf(RUN, SAVE_1.savedAtMs));
  });

  it.each([
    ["no boss", {}],
    ["two bosses by one name", { Char_M_Gorilla_Name: "Poing", Char_M_Crab_Name: "Poing" }],
  ])("tells the same things in every language when one translates %s", async (_case, bosses) => {
    const { io, game } = setup({ [LIVE]: SAVE_2 });
    const french = {
      ...TEXTS,
      // No translation of the answer, of the document nor of a place; a line the English texts do not have.
      StringTable_Seq: { [EVE]: "EVE", [PILOT]: "Brynja", Seq_Landing_01: "On a atterri.", Seq_Landing_02: "Où ?", Seq_Landing_NoText: "Hein ?", Seq_Stay_02: "Bien." },
      StringTable_Records: {},
      StringTable_Activity: { Activity_SD_PlayableArea_Activity_Name: "Zone d'atterrissage" },
      CharacterStringTable: bosses,
    };
    const english = { ...TEXTS, CharacterStringTable: { ...TEXTS.CharacterStringTable, Char_M_Crab_Name: "Pincer" } };
    for (const [path, bytes] of Object.entries(gameFiles(PAKS, SCENES, english, french))) io.files.set(path, bytes);
    const told = async (language: Language) => {
      const data = await game.loadCharacter(io, RUN, language);
      const progress = await game.readProgress!(io, RUN, data.saves.map((s) => s.file), language);
      const entries = [...data.historyBySave.values()].flat();
      const items = [...progress.values()].flat();
      return { keys: [entries.map((e) => e.key), items.map((i) => i.id)], text: [formatTranscript(entries), ...items.map((i) => i.text)].join("\n") };
    };
    const [en, fr] = [await told("en"), await told("fr")];
    expect(fr.keys).toEqual(en.keys);
    expect(fr.text).toContain("On a atterri.");
    expect(fr.text).toContain("I stay.");
    expect(fr.text).toContain('Found the document "A Letter"');
    expect(fr.text).not.toContain("Hein ?");
  });

  it("reads the texts again once the game was updated", async () => {
    const { io, game, mtimes } = setup({ [LIVE]: SAVE_1 });
    const texts = async () => formatTranscript(buildEpisodes(await game.loadCharacter(io, RUN, "en")).flatMap((e) => e.entries));
    expect(await texts()).toContain("I stay.");
    const updated = { ...TEXTS, StringTable_Seq: { ...TEXTS.StringTable_Seq, Seq_Stay_01: "I will stay." } };
    for (const [path, bytes] of Object.entries(gameFiles(PAKS, SCENES, updated))) {
      io.files.set(path, bytes);
      mtimes.set(path, 1);
    }
    expect(await texts()).toContain("I will stay.");
  });

  describe("New Game+", () => {
    const END = runState({
      ...SECOND_DAY,
      quests: [...SECOND_DAY.quests, quest("Quest_Epic_13", at(26.5))],
      scenes: [...SECOND_DAY.scenes, "Subtitle_Quest_Sub_018_01"],
      // Written far from UTC.
      ending: { id: "SaveLily", localMs: at(27 + 9) },
    });
    const AGAIN: SaveFixture = {
      savedAtMs: at(28.5),
      startedAtMs: at(28),
      playtimeSec: 20_000,
      cycle: 1,
      state: runState({
        quests: [quest("Quest_Epic_01", at(28.4))],
        scenes: [...END.scenes, "TS_Landing_Leave"],
        milestones: ["SD_StarDescent_EnterZoneTrigger", "Ach_Album_Unlock_Item_Records_DED_Memory_01"],
        camps: ["DED10_Camp_01"],
        ending: END.ending,
      }),
      before: END,
    };
    const NEXT = runIdAt(at(28));

    it("is a partie of its own, told without what was already seen", async () => {
      const { io, game, told } = setup({ [LIVE]: AGAIN, [OLD]: SAVE_2 });
      expect((await game.listCharacters(io)).map((c) => [c.id, c.name])).toEqual([
        [RUN, "EVE"],
        [NEXT, "EVE — New Game+"],
      ]);
      const [episode, ...others] = buildEpisodes(await game.loadCharacter(io, NEXT, "en"));
      expect(others).toEqual([]);
      // How long the runs before it had been played when it began is not in the save.
      expect([episode.playtimeStartSec, episode.playtimeEndSec]).toEqual([undefined, undefined]);
      expect(formatTranscript(episode.entries)).toBe("EVE (the player's character)\n  You: I leave.");
      expect(await told(NEXT)).toEqual([['Completed the main quest "First Steps"', "Reached Landing Field", 'Found the camp "Harbour Camp"']]);
    });

    it("gives the run before its last session, up to its ending", async () => {
      const { io, game, told } = setup({ [LIVE]: AGAIN, [OLD]: SAVE_2 });
      const episodes = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
      expect(episodes.map((e) => e.endRealMs)).toEqual([at(1), at(25.5), at(27)]);
      expect(formatTranscript(episodes[2].entries)).toBe("Unknown voice\n  Meow?");
      expect((await told(RUN))[2]).toEqual(['Finished the story, with the ending "A New Day"']);
    });

    it("tells in an episode of its own an ending reached the day after the last save", async () => {
      const ended = { ...END, ending: { id: "SaveLily", localMs: at(50.5 + 2) } };
      const again = { ...AGAIN, savedAtMs: at(52), startedAtMs: at(51), before: ended, state: { ...AGAIN.state, ending: ended.ending } };
      const { io, game, told } = setup({ [LIVE]: again, [OLD]: { ...SAVE_2, savedAtMs: at(26.9) } });
      const episodes = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
      expect(episodes.map((e) => e.id)).toEqual([fileOf(RUN, at(1)), fileOf(RUN, at(26.9)), expect.stringMatching(/-end$/)]);
      expect((await told(RUN)).map((items) => items.includes('Finished the story, with the ending "A New Day"'))).toEqual([false, false, true]);
    });

    it("leaves out what the player gave up by loading an older save before it", async () => {
      const gaveUp: SaveFixture = {
        ...SAVE_2,
        savedAtMs: at(26),
        playtimeSec: AGAIN.playtimeSec + 1,
        state: runState({ ...SECOND_DAY, scenes: [...SECOND_DAY.scenes, "TS_Landing_Stay"], camps: [...SECOND_DAY.camps, "DED10_Camp_01"] }),
      };
      const copy = `${BACKUP}\\${RUN}\\1-StellarBladeSave.sav`;
      const { io, game, told } = setup({ [LIVE]: AGAIN, [OLD]: SAVE_2 });
      const [before, toldBefore] = [await game.loadCharacter(io, RUN, "en"), await told(RUN)];
      io.files.set(copy, saveFile(gaveUp));
      expect((await game.loadCharacter(io, RUN, "en")).saves).toEqual(before.saves);
      expect(await told(RUN)).toEqual(toldBefore);

      // The only save left of that run: its end is all there is to tell.
      io.files.delete(OLD);
      const alone = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
      expect(alone.map((e) => e.endRealMs)).toEqual([at(1), at(27)]);
      expect((await told(RUN)).flat()).not.toContain('Found the camp "Harbour Camp"');
    });

    it("finds the run before it although the last save of that run is of a way given up", async () => {
      const gaveUp: SaveFixture = {
        ...SAVE_2,
        savedAtMs: at(26),
        playtimeSec: AGAIN.playtimeSec + 1,
        state: runState({ quests: [quest("Quest_Epic_01", at(25.9))] }),
      };
      const { io, game } = setup({ [LIVE]: AGAIN, [OLD]: SAVE_2 });
      const before = await game.loadCharacter(io, RUN, "en");
      io.files.set(`${BACKUP}\\${RUN}\\1-StellarBladeSave.sav`, saveFile(gaveUp));
      expect((await game.listCharacters(io)).map((c) => c.id)).toEqual([RUN, NEXT]);
      expect((await game.loadCharacter(io, RUN, "en")).saves).toEqual(before.saves);
    });

    it("waits for a copy of any New Game+ that followed, as its playtime tells what was given up", async () => {
      const third: SaveFixture = { ...AGAIN, savedAtMs: at(53), startedAtMs: at(52), playtimeSec: 30_000, cycle: 2, before: AGAIN.state };
      const { io, game } = setup({ [LIVE]: third, [OLD]: SAVE_2, [`${BACKUP}\\${NEXT}\\1-StellarBladeSave.sav`]: AGAIN });
      expect((await game.listCharacters(io)).map((c) => c.id)).toEqual([RUN, NEXT, runIdAt(at(52))]);
      const damaged = `${BACKUP}\\${runIdAt(at(52))}\\1-StellarBladeSave.sav`;
      io.files.set(damaged, saveFile(third).subarray(0, 300));
      for (const id of [RUN, NEXT]) {
        await expect(game.loadCharacter(io, id, "en")).rejects.toMatchObject({ info: { code: "unreadableFile", path: damaged } });
      }
    });

    it("keeps the playtime of a run whose last save is its end", async () => {
      const last = { ...SAVE_2, savedAtMs: at(27.5), state: END };
      const { io, game } = setup({ [LIVE]: AGAIN, [OLD]: last, [`${BACKUP}\\${RUN}\\1-StellarBladeSave.sav`]: SAVE_1 });
      const episodes = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
      expect(episodes.map((e) => e.playtimeEndSec)).toEqual([5000, 12_000]);
    });

    it("adds nothing after a last save that already tells the end", async () => {
      const last = { ...SAVE_2, savedAtMs: at(27.5), state: END };
      const { io, game } = setup({ [LIVE]: AGAIN, [OLD]: last });
      const { saves } = await game.loadCharacter(io, RUN, "en");
      expect(saves.filter((save) => save.file.endsWith("-end"))).toEqual([]);
    });

    it("keeps the playtime of a session that ends soon after its last save", async () => {
      const last = { ...SAVE_2, savedAtMs: at(26.9) };
      const { io, game } = setup({ [LIVE]: AGAIN, [OLD]: last, [`${BACKUP}\\${RUN}\\1-StellarBladeSave.sav`]: SAVE_1 });
      const episodes = buildEpisodes(await game.loadCharacter(io, RUN, "en"));
      expect(episodes.map((e) => [e.endRealMs, e.playtimeEndSec])).toEqual([
        [at(1.5), 5000],
        [at(27), 12_000],
      ]);
    });

    it("does not give the end of one run to another", async () => {
      const other: SaveFixture = { savedAtMs: at(-9), startedAtMs: at(-10), playtimeSec: 3000, state: runState({ quests: [quest("Quest_Epic_01", at(-9.5))] }) };
      const { io, game } = setup({ [LIVE]: AGAIN, [OLD]: other });
      expect((await game.listCharacters(io)).map((c) => c.id)).toEqual([`${NEXT}-before`, runIdAt(at(-10)), NEXT]);
      expect((await game.loadCharacter(io, runIdAt(at(-10)), "en")).saves).toHaveLength(1);
    });

    it("does not take a quest without a date for the sign of one run", async () => {
      const undated = [quest("Quest_Epic_01", 0)];
      const other: SaveFixture = { savedAtMs: at(-9), startedAtMs: at(-10), playtimeSec: 3000, state: runState({ quests: undated }) };
      const again = { ...AGAIN, before: { ...END, quests: [...undated, ...END.quests.slice(1)] } };
      const { io, game } = setup({ [LIVE]: again, [OLD]: other });
      expect((await game.listCharacters(io)).map((c) => c.id)).toEqual([`${NEXT}-before`, runIdAt(at(-10)), NEXT]);
      expect((await game.loadCharacter(io, runIdAt(at(-10)), "en")).saves).toHaveLength(1);
    });

    it("finds the first run in it when no save of that run is left", async () => {
      const { io, game } = setup({ [LIVE]: AGAIN });
      expect((await game.listCharacters(io)).map((c) => [c.id, c.name, c.lastPlayedMs])).toEqual([
        [`${NEXT}-before`, "EVE", at(27)],
        [NEXT, "EVE — New Game+", at(28.5)],
      ]);
      const before = buildEpisodes(await game.loadCharacter(io, `${NEXT}-before`, "en"));
      expect(before.map((e) => e.endRealMs)).toEqual([at(1), at(27)]);
    });

    it("gives the playtime of its sessions from the second one on", async () => {
      const { io, game, put } = setup({ [OLD]: AGAIN, [LIVE]: { ...AGAIN, savedAtMs: at(50), playtimeSec: 23_600 } });
      const between = { ...AGAIN, savedAtMs: at(29), playtimeSec: 21_800 };
      put(`${BACKUP}\\${NEXT}\\1-StellarBladeSave.sav`, between);
      const episodes = buildEpisodes(await game.loadCharacter(io, NEXT, "en"));
      expect(episodes.map((e) => [e.startRealMs, e.endRealMs, e.playtimeStartSec, e.playtimeEndSec])).toEqual([
        [at(28.5), at(29), undefined, undefined],
        [at(49.5), at(50), 21_800, 23_600],
      ]);
    });
  });

  it("reads the scenes again only when the game changes", async () => {
    const { io, game } = setup({ [LIVE]: SAVE_1 });
    await game.loadCharacter(io, RUN, "en");
    expect(io.files.has(SCENE_CACHE)).toBe(true);
    const reads: string[] = [];
    const readBytes = io.readBytes;
    io.readBytes = async (path, ...range) => (reads.push(path), readBytes(path, ...range));
    await game.loadCharacter(io, RUN, "en");
    expect(reads.filter((p) => p.endsWith(".ucas"))).toEqual([]);
    const cache = JSON.parse((await io.readText(SCENE_CACHE))!);
    await io.writeText(SCENE_CACHE, JSON.stringify({ ...cache, signature: "older" }));
    await game.loadCharacter(io, RUN, "en");
    expect(reads.filter((p) => p.endsWith(".ucas")).length).toBeGreaterThan(0);
  });

  it("marks the saves unreadable while a scene is not in the archives", async () => {
    const { io, game } = setup({ [LIVE]: SAVE_1 });
    const { "GameDesign/Level/LevelSeq/TS_Landing_Stay": _absent, ...incomplete } = SCENES;
    for (const [path, bytes] of Object.entries(gameFiles(PAKS, incomplete, TEXTS))) io.files.set(path, bytes);
    expect(buildEpisodes(await game.loadCharacter(io, RUN, "en")).map((e) => e.isUnreadable)).toEqual([true]);
    expect(io.files.has(SCENE_CACHE)).toBe(false);
    for (const [path, bytes] of Object.entries(gameFiles(PAKS, SCENES, TEXTS))) io.files.set(path, bytes);
    expect(buildEpisodes(await game.loadCharacter(io, RUN, "en")).map((e) => e.isUnreadable)).toEqual([undefined]);
  });

  it("marks the saves unreadable when the archives cannot be read", async () => {
    const { io, game } = setup({ [LIVE]: SAVE_1 });
    delete (io as { decompressOodle?: unknown }).decompressOodle;
    const data = await game.loadCharacter(io, RUN, "en");
    expect(data.historyBySave.size).toBe(0);
    expect(buildEpisodes(data).map((e) => e.isUnreadable)).toEqual([true]);
    await expect(game.readProgress!(io, RUN, [fileOf(RUN, at(1.5))], "en")).rejects.toThrow(/Oodle/);
  });

  it("leaves out a save it cannot read, and refuses an unknown partie", async () => {
    const { io, game } = setup({ [LIVE]: SAVE_1 });
    io.files.set(OLD, new TextEncoder().encode("half written"));
    expect((await game.listCharacters(io)).map((c) => [c.id, c.saveCount])).toEqual([[RUN, 1]]);
    await expect(game.loadCharacter(io, "run-1")).rejects.toMatchObject({ info: { code: "noSaves" } });
  });
});

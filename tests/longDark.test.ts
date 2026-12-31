import { describe, expect, it, vi } from "vitest";
import { loadView, type ChronicleView } from "../src/core/chronicle";
import { createLongDarkModule } from "../src/core/games/longdark";
import { parseObject, readNumber, readText } from "../src/core/games/longdark/json";
import { lzf } from "../src/core/games/longdark/lzf";
import { readSave } from "../src/core/games/longdark/saveFile";
import { loadGameTexts } from "../src/core/games/longdark/texts";
import { SWITCH_OFF } from "../src/core/gameSettings";
import { PROMPT_VERSION } from "../src/core/prompts";
import type { Language } from "../src/core/language";
import { saveChronicle } from "../src/core/store";
import { withWarnings } from "../src/core/warnings";
import {
  globalParts,
  lzfStored,
  olderSaveFile,
  packed,
  profileFile,
  saveFile,
  survivalRecord,
  textsBundle,
  type PageFixture,
  type SaveFixture,
} from "./longDarkFixtures";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";

const LAKE = "SCENENAME_Lake";
const COAST = "SCENENAME_Coast";
const ENGLISH = {
  [LAKE]: "Pale Lake",
  [COAST]: "Grey Coast",
  GAMEPLAY_Cabin: "Trapper's Cabin",
  GAMEPLAY_Dam: "Old Dam",
  GAMEPLAY_Pier: "Broken Pier",
  SCENENAME_TheOutdoors: "Outdoors",
  GAMEPLAY_SprainedAnkle: "Sprained Ankle",
  GAMEPLAY_FoodPoisoning: "Food Poisoning",
  GAMEPLAY_Voyageur: "Voyageur",
  GAMEPLAY_DeathWolfAttack: "You died from a wolf attack",
  GAMEPLAY_DeathNamed: "{name} has died",
  GAMEPLAY_CabinNote: "Torn\n page",
  GAMEPLAY_Bandage: "Bandage",
  jnl_Title: "The Beacon",
  jnl_Desc: "Light the beacon before {hours} hours.",
  jnl_Obj1: "Find some oil.",
  jnl_Obj2: "Climb the tower.",
  jnl_Hidden: "Hidden step.",
};
const FRENCH = { ...ENGLISH, [LAKE]: "Lac pâle", GAMEPLAY_Cabin: "Cabane du trappeur" };

const GAME = "M:\\TheLongDark";
const TEXTS = `${GAME}\\tld_Data\\StreamingAssets\\Bundles\\Windows\\ui\\localization`;
const SAVES = "S:\\TheLongDark";
const SURVIVAL = `${SAVES}\\Survival`;
const PROFILE = `${SURVIVAL}\\profile_survival.123`;
const BACKUP = "B:\\backup";
const PARTIE = `survival-${0x0a1b2c3d}`;

const CABIN: [string, string] = ["GAMEPLAY_Cabin", LAKE];
const DAM: [string, string] = ["GAMEPLAY_Dam", LAKE];
const PIER: [string, string] = ["GAMEPLAY_Pier", COAST];

const DAY_1: PageFixture = { day: 1, places: [CABIN, DAM], afflictions: ["SprainPain", "SprainedAnkle"], rest: 6, health: [60, 100] };
const FIRST: SaveFixture = {
  savedAt: "2026-01-10 20:00:00",
  hours: 30,
  pages: [DAY_1],
  today: { day: 2, places: [CABIN] },
  counters: { WolvesKilled: 1, FiresStarted: 3, FishCaught: 2.4 },
  items: ["GEAR_CabinNote", "GEAR_Bandage", "GEAR_UnnamedNote"],
  place: "GAMEPLAY_Cabin",
};
const DAY_2: PageFixture = { day: 2, places: [CABIN, PIER], afflictions: ["FoodPoisioning", "FoodPoisioning"], rest: 8, health: [40, 90] };
const SECOND: SaveFixture = {
  ...FIRST,
  savedAt: "2026-01-11 21:00:00",
  hours: 55,
  pages: [DAY_1, DAY_2],
  today: { day: 3, places: [PIER] },
  counters: { WolvesKilled: 3, FiresStarted: 3, FishCaught: 2.4 },
  place: "SCENENAME_TheOutdoors",
};
const DAY_3: PageFixture = { day: 3, places: [PIER, DAM], rest: 2, health: [0, 70] };
/** The end of the same run. */
const RECORD = survivalRecord({
  endedAt: "2026-01-12 19:30:00",
  hours: 70,
  cause: "GAMEPLAY_DeathWolfAttack",
  pages: [DAY_1, DAY_2, DAY_3],
  counters: { WolvesKilled: 4, FiresStarted: 3, FishCaught: 2.4 },
});

const texts = () => textsBundle({ English: ENGLISH, "French (France)": FRENCH });

function setup(settings: Record<string, string> = {}) {
  const io = filesIo({ [TEXTS]: texts() });
  const { listDir } = io;
  const mtimes = new Map<string, number>();
  let writes = 1;
  // Each file written has a date of its own, long ago.
  io.listDir = async (dir) => (await listDir(dir)).map((entry) => ({ ...entry, mtimeMs: mtimes.get(`${dir}\\${entry.name}`) ?? 0 }));
  const put = (path: string, data: Uint8Array) => {
    io.files.set(path, data);
    mtimes.set(path, writes++);
  };
  const module = (extra: Record<string, string> = {}, language?: Language) =>
    createLongDarkModule(io, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP, ...settings, ...extra }, language);
  const game = module();
  const play = (save: SaveFixture, path = `${SURVIVAL}\\sandbox1`) => put(path, saveFile(save));
  return {
    io,
    mtimes,
    put,
    module,
    game,
    play,
    /** The game writes this state, then the app copies it. */
    async copy(save: SaveFixture, path?: string) {
      play(save, path);
      return game.backup(io, "");
    },
    die: () => io.files.delete(`${SURVIVAL}\\sandbox1`),
    view: (id = PARTIE, language?: Language) => loadView(io, game, id, language),
  };
}

const hashesOf = ({ episodes }: ChronicleView) => episodes.map((ep) => ep.sourceHash);

/** As if every episode of this view had been written. */
async function writeAll(io: ReturnType<typeof filesIo>, view: ChronicleView): Promise<void> {
  const text = { title: "T", summary: "S", generatedAt: "", promptVersion: PROMPT_VERSION };
  const episodes = Object.fromEntries(view.episodes.map((ep) => [ep.id, { ...text, sourceHash: ep.sourceHash }]));
  await saveChronicle(io, "the-long-dark", view.character.id, { ...view.chronicle, episodes });
}

const isLocked = (io: ReturnType<typeof filesIo>, path: string) => {
  const { readBytes } = io;
  io.readBytes = async (asked, ...range) => {
    if (asked === path) throw new Error("in use");
    return readBytes(asked, ...range);
  };
  return () => void (io.readBytes = readBytes);
};

const textsOf = (episode: { progressNew?: { text: string }[] }) => (episode.progressNew ?? []).map((item) => item.text);
const started = (episode: { progressNew?: { text: string }[] }, start: string) => textsOf(episode).filter((text) => text.startsWith(start));

async function warningsOf<T>(read: () => Promise<T>): Promise<{ result: T; messages: string[] }> {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const messages: string[] = [];
  const result = await withWarnings(({ message }) => messages.push(message), read);
  vi.restoreAllMocks();
  return { result, messages };
}

describe("LZF", () => {
  it("copies literals and earlier bytes, overlapping ones too", () => {
    // "ab", then 9 bytes from 2 back: the length goes on in a second byte.
    expect(new TextDecoder().decode(lzf(Uint8Array.from([1, 97, 98, 0xe0, 0, 1, 0, 99])))).toBe("abababababac");
    expect(lzf(lzfStored(new Uint8Array(100).fill(5)))).toEqual(new Uint8Array(100).fill(5));
  });

  it.each([[[5, 97]], [[0, 97, 0x20]], [[0, 97, 0x20, 4]], [[0, 97, 0xe0, 1]]])("refuses data cut short or out of bounds: %j", (bytes) => {
    expect(() => lzf(Uint8Array.from(bytes))).toThrow(/Malformed LZF/);
  });
});

describe("the game's JSON", () => {
  it("accepts what is not a number, and bare number keys, outside of texts only", () => {
    const json = String.raw`{"a":NaN,"b":[-Infinity,Infinity,1],"c":{-12:"x",3:"NaN {4:"},"d":"\"NaN\\","e":2}`;
    expect(parseObject(json, "test")).toEqual({ a: null, b: [null, null, 1], c: { "-12": "x", "3": "NaN {4:" }, d: '"NaN\\', e: 2 });
    expect(() => parseObject('{"a":oops}', "test")).toThrow();
    expect(() => parseObject('{"a":"cut', "test")).toThrow();
    expect(() => parseObject("[1]", "test")).toThrow(/unexpected type/);
  });

  it("takes an absent value for its default, never one of another type", () => {
    expect(readNumber({}, "hours")).toBe(0);
    expect(readText({ note: null }, "note")).toBe("");
    expect(() => readNumber({ hours: null }, "hours")).toThrow(/unexpected type for hours/);
    expect(() => readNumber({ hours: "3" }, "hours")).toThrow();
    expect(() => readText({ note: 3 }, "note")).toThrow();
  });
});

describe("a save", () => {
  it("is read in the current layout and in the older one", () => {
    const current = readSave(saveFile(FIRST))!;
    expect(current).toMatchObject({ kind: "survival", seed: 0x0a1b2c3d, name: "Brynja", stamp: "2026-01-10_20-00-00", hours: 30, day: 2, mode: "Voyageur" });
    expect(current.pages).toHaveLength(1);
    expect(current.pages[0]).toMatchObject({ day: 1, hoursRested: 6, note: "", places: [{ key: "GAMEPLAY_Cabin", regionKey: LAKE }, { key: "GAMEPLAY_Dam" }] });
    expect(current.today?.day).toBe(2);
    expect(current.counters).toMatchObject({ WolvesKilled: 1, FiresStarted: 3, BearsKilled: 0 });
    const older = readSave(olderSaveFile({ ...FIRST, pages: [{ day: 1 }] }))!;
    expect(older).toMatchObject({ kind: "story", seed: 0x0a1b2c3d, counters: { WolvesKilled: 1 }, pages: [{ day: 1, places: [], afflictions: [] }] });
  });

  it("of a challenge or of the fifth episode is left alone", () => {
    expect(readSave(saveFile({ ...FIRST, gameMode: "CHALLENGE" }))).toBeNull();
    expect(readSave(saveFile({ ...FIRST, gameMode: "STORY", episode: "Five" }))).toBeNull();
    expect(readSave(saveFile({ ...FIRST, gameMode: "CHECKPOINT", episode: "Four" }))?.kind).toBe("story");
  });

  it("is refused when a part it always has is absent or of another type", () => {
    const parts = globalParts(FIRST);
    expect(() => readSave(packed({ m_GameMode: "SANDBOX", m_Dict: {} }))).toThrow(/without global/);
    for (const key of Object.keys(parts)) expect(() => readSave(saveFile(FIRST, { ...parts, [key]: undefined })), key).toThrow();
    const seedless = { ...parts, m_GameManagerSerialized: '{"m_SceneTransitionDataSerialized":"{}"}' };
    expect(() => readSave(saveFile(FIRST, seedless))).toThrow(/run's number/);
    expect(() => readSave(saveFile({ ...FIRST, savedAt: "yesterday" }))).toThrow(/date/);
    const bytes = saveFile(FIRST);
    expect(() => readSave(bytes.subarray(0, bytes.length - 40))).toThrow();
  });
});

describe("the game's texts", () => {
  it("are read from the bundle in the language asked for, on one line", async () => {
    const io = filesIo({ [TEXTS]: texts() });
    const english = await loadGameTexts(io, GAME, "en");
    expect(english.get("GAMEPLAY_CabinNote")).toBe("Torn page");
    expect(english.get("jnl_Desc")).toBe("Light the beacon before … hours.");
    expect((await loadGameTexts(io, GAME, "fr")).get(LAKE)).toBe("Lac pâle");
    await expect(loadGameTexts(io, GAME, "ru")).rejects.toThrow(/without Russian/);
  });

  it("are refused when the file is cut short", async () => {
    const io = filesIo({ [TEXTS]: texts().subarray(0, 900) });
    await expect(loadGameTexts(io, GAME, "en")).rejects.toThrow();
  });
});

describe("a survival run", () => {
  it("tells everything before the first copy as one episode, then each session", async () => {
    const { copy, view, game, io } = setup();
    expect(await copy(FIRST)).toMatchObject({ copied: 1, skipped: 0 });
    expect(await copy(SECOND)).toMatchObject({ copied: 1 });
    expect(await game.listCharacters(io)).toEqual([
      { id: PARTIE, name: "Brynja", lastPlayedMs: new Date(2026, 0, 11, 21).getTime(), saveCount: 2 },
    ]);
    const { episodes } = await view();
    expect(episodes.map((ep) => ep.id)).toEqual(["2026-01-10_20-00-00_sandbox1", "2026-01-11_21-00-00_sandbox1"]);
    expect(episodes.map((ep) => ep.locations)).toEqual([["Trapper's Cabin"], ["Broken Pier"]]);
    expect(episodes[0].playtimeEndSec).toBeUndefined();

    expect(textsOf(episodes[0])).toEqual([
      'Survival run, at the difficulty the game calls "Voyageur".',
      expect.stringMatching(/^The session ends on day 2, after 30 in-game hours in all\./),
      "Day 1: Pale Lake: Trapper's Cabin, Old Dam; suffered Sprained Ankle; 6 h of rest in all; health 60 to 100%.",
      "Day 2 (not over yet): Pale Lake: Trapper's Cabin; health 80 to 100%.",
      "Wolves killed: 1.",
      "Fish caught, how many is not recorded.",
      "Fires started: 3.",
      "Document now in the pack: Torn page",
    ]);
    // The day begun before goes on; what did not change is not told again.
    expect(textsOf(episodes[1])).toEqual([
      expect.stringMatching(/^The session ends on day 3, after 55 in-game hours/),
      "Day 2, continued: Grey Coast: Broken Pier; suffered Food Poisoning (2 times); 8 h of rest in all; health 40 to 90%.",
      "Day 3 (not over yet): Grey Coast: Broken Pier; health 80 to 100%.",
      "Wolves killed: 2 more (3 since the start).",
    ]);
  });

  it("gives a session where little happened its few facts", async () => {
    const { copy, view } = setup();
    await copy(FIRST);
    await copy({ ...FIRST, savedAt: "2026-01-10 21:00:00", hours: 33 });
    const { episodes } = await view();
    expect(textsOf(episodes[1])).toEqual([expect.stringMatching(/^The session ends on day 2, after 33 in-game hours/)]);
  });

  it("is told in the writing language, from the same facts", async () => {
    const { copy, view } = setup();
    await copy(FIRST);
    const [english] = (await view(PARTIE, "en")).episodes;
    const [french] = (await view(PARTIE, "fr")).episodes;
    expect(started(french, "Day 1")[0]).toContain("Lac pâle: Cabane du trappeur");
    expect(french.sourceHash).toBe(english.sourceHash);
  });

  it("leaves the usual rest and health out when many days are told at once", async () => {
    const pages = Array.from({ length: 101 }, (_, i): PageFixture => ({ day: i + 1, places: [CABIN], rest: 7, health: [i === 4 ? 10 : 50, 100] }));
    const { copy, view } = setup();
    await copy({ ...FIRST, hours: 2424, pages, today: undefined });
    const [episode] = (await view()).episodes;
    expect(started(episode, "Day 5:")).toEqual(["Day 5: Pale Lake: Trapper's Cabin; health 10 to 100%."]);
    expect(started(episode, "Day 6:")).toEqual(["Day 6: Pale Lake: Trapper's Cabin."]);
  });

  it("is another partie when the slot is used again, and keeps the days of an older save loaded back", async () => {
    const { copy, view, game, io } = setup();
    await copy(FIRST);
    await copy(SECOND);
    // Back to the first copy, played otherwise.
    await copy({ ...FIRST, savedAt: "2026-01-12 10:00:00", hours: 40, today: { day: 2, places: [CABIN, DAM] } });
    await copy({ ...FIRST, savedAt: "2026-01-12 12:00:00", hours: 5, seed: -5, name: "Second", pages: [], today: { day: 1 } });
    expect((await game.listCharacters(io)).map((c) => [c.id, c.name])).toEqual([
      [PARTIE, "Brynja"],
      ["survival-4294967291", "Second"],
    ]);
    const { episodes } = await view();
    expect(episodes.map((ep) => ep.endRealMs)).toEqual([new Date(2026, 0, 10, 20).getTime(), new Date(2026, 0, 12, 10).getTime()]);
    expect(started(episodes[1], "Day 2")).toEqual(["Day 2 (not over yet), continued: Pale Lake: Old Dam; health 80 to 100%."]);
  });

  it("follows the missions of its tales, without what the game keeps hidden", async () => {
    const mission = { missionID: "tale", nameLocID: "jnl_Title", descriptionLocID: "jnl_Desc" };
    const objective = (id: string, key: string, more: object = {}) => ({ objectiveID: id, descriptionLocID: key, missionID: "tale", ...more });
    const { copy, view } = setup();
    await copy({
      ...FIRST,
      missions: [{ ...mission, isActive: true }, { missionID: "later", nameLocID: "jnl_Title" }],
      objectives: [objective("oil", "jnl_Obj1"), objective("step", "jnl_Hidden", { invisibleInJournal: true })],
    });
    await copy({
      ...SECOND,
      missions: [{ ...mission, completedSuccessfully: true }],
      objectives: [objective("oil", "jnl_Obj1", { completed: true }), objective("tower", "jnl_Obj2")],
    });
    const { episodes } = await view();
    const missions = (i: number) => episodes[i].progressNew!.filter((item) => /mission|objective/i.test(item.text));
    expect(missions(0)).toEqual([
      { id: "mission:tale", text: "Mission under way: The Beacon", detail: "Light the beacon before … hours.", isOngoing: true },
      { id: "objective:oil", text: "Objective to reach (The Beacon): Find some oil.", isOngoing: true },
    ]);
    expect(missions(1).map((item) => item.text)).toEqual(["Mission completed: The Beacon", "Objective completed (The Beacon): Find some oil."]);
    expect(episodes[1].progressEnd!.some((item) => item.isOngoing)).toBe(false);
  });
});

describe("the player's notes", () => {
  const WITH_NOTES: SaveFixture = { ...FIRST, pages: [{ ...DAY_1, note: "Wolves\nby the dam" }], notes: "Oil is in the cabin." };

  it("are part of the story, only what is new each time", async () => {
    const { copy, view } = setup();
    await copy(WITH_NOTES);
    await copy({ ...SECOND, pages: [{ ...DAY_1, note: "Wolves\nby the dam" }, DAY_2], notes: "Oil is in the cabin.\nNever go back." });
    const { episodes } = await view();
    expect(started(episodes[0], "Day 1")[0]).toContain('the player\'s own note in the journal: "Wolves by the dam"');
    expect(started(episodes[0], "The player wrote")).toEqual(['The player wrote in the general notes of the journal: "Oil is in the cabin."']);
    expect(started(episodes[1], "Day 1")).toEqual([]);
    expect(started(episodes[1], "The player wrote")).toEqual(['The player wrote in the general notes of the journal: "Never go back."']);
  });

  it("are in no prompt when the setting is off, which makes no episode outdated", async () => {
    const { copy, view, io, module } = setup();
    await copy(WITH_NOTES);
    const before = await view();
    const after = await loadView(io, module({ sendNotes: SWITCH_OFF }), PARTIE);
    expect(JSON.stringify(after)).not.toMatch(/by the dam|Oil/);
    expect(after.episodes.map((ep) => ep.sourceHash)).toEqual(before.episodes.map((ep) => ep.sourceHash));
  });
});

describe("the end of a survival run", () => {
  it("is told from the record of the profile, as the last episode", async () => {
    const { copy, view, put, die, game, io } = setup();
    await copy(FIRST);
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([RECORD]));
    expect(await game.listCharacters(io)).toEqual([
      { id: PARTIE, name: "Brynja", lastPlayedMs: new Date(2026, 0, 12, 19, 30).getTime(), saveCount: 2 },
    ]);
    const { episodes } = await view();
    expect(episodes).toHaveLength(3);
    expect(episodes[2]).toMatchObject({ id: "record-2026-01-12_19-30-00", locations: ["Old Dam"] });
    expect(textsOf(episodes[2])).toEqual([
      expect.stringMatching(/^The session ends on day 3, after 70 in-game hours/),
      "Day 3, continued: Pale Lake: Old Dam; 2 h of rest in all; health 0 to 70%.",
      "Wolves killed: 1 more (4 since the start).",
      "The character died, and this survival run is over for good. Cause, in the game's words: You died from a wolf attack. Last place entered: Old Dam (Pale Lake).",
    ]);
  });

  it("stays told once the game has forgotten it, thanks to the copy of the profile", async () => {
    const { copy, view, put, die, game, io } = setup();
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([RECORD]));
    expect(await game.backup(io, "")).toMatchObject({ copied: 1 });
    expect(await game.backup(io, "")).toMatchObject({ copied: 0, skipped: 1 });
    expect(await game.backupFolders(io)).toEqual([`${BACKUP}\\${PARTIE}`, `${BACKUP}\\records`]);
    io.files.delete(PROFILE);
    expect((await view()).episodes).toHaveLength(2);
  });

  it("just after the last save still counts, and says so when the cause is not known", async () => {
    const { copy, view, put, die } = setup();
    await copy(SECOND);
    die();
    const cause = "GAMEPLAY_DeathNamed";
    put(PROFILE, profileFile([{ ...RECORD, m_ElapsedHours: 55, m_EndDate: "2026-01-11 22:00:00", m_CauseOfDeathLocId: cause }]));
    const { episodes } = await view();
    expect(episodes).toHaveLength(2);
    expect(started(episodes[1], "The character died")[0]).toContain("The cause is not recorded.");
    // Said in every episode, even when no time has passed: it tells what not to make up.
    expect(started(episodes[1], "The session ends")).toHaveLength(1);
  });

  it("is not called a death when the record gives no cause of death", async () => {
    const { copy, view, put, die } = setup();
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([{ ...RECORD, m_CauseOfDeathLocId: undefined }]));
    expect(started((await view()).episodes[1], "This survival run is over")).toHaveLength(1);
  });

  it("shows runs that ended before the app as parties, even without a save", async () => {
    const { copy, view, put, game, io } = setup();
    const old = survivalRecord({ endedAt: "2025-03-01 10:00:00", hours: 26, name: "Aske", pages: [{ day: 1, places: [PIER] }], cause: "GAMEPLAY_DeathWolfAttack" });
    put(PROFILE, profileFile([old]));
    await copy(FIRST);
    expect((await game.listCharacters(io)).map((c) => [c.id, c.name, c.saveCount])).toEqual([
      [PARTIE, "Brynja", 1],
      ["record-2025-03-01_10-00-00", "Aske", 0],
    ]);
    const { episodes } = await view("record-2025-03-01_10-00-00");
    expect(episodes).toHaveLength(1);
    expect(started(episodes[0], "The character died")).toHaveLength(1);
  });

  it.each<[string, object, boolean]>([
    ["the run is still in the game's folder", RECORD, true],
    ["another name", { ...RECORD, m_SandboxName: "Aske" }, false],
  ])("is neither told nor shown apart in doubt: %s", async (_, record, isLive) => {
    const { copy, view, put, die, game, io } = setup();
    await copy(SECOND);
    if (!isLive) die();
    put(PROFILE, profileFile([record]));
    const { result, messages } = await warningsOf(() => game.listCharacters(io));
    expect(result).toHaveLength(1);
    expect(messages).toContain("The Long Dark survival record left out: its run is not certain");
    expect((await warningsOf(view)).result.episodes).toHaveLength(1);
  });

  it("stays told while the save now in its slot cannot be read", async () => {
    const { copy, view, put, mtimes } = setup();
    await copy(SECOND);
    put(PROFILE, profileFile([RECORD]));
    put(`${SURVIVAL}\\sandbox1`, new Uint8Array([3, 1]));
    expect((await warningsOf(view)).result.episodes).toHaveLength(1);
    mtimes.set(`${SURVIVAL}\\sandbox1`, new Date(2026, 0, 13).getTime());
    expect((await warningsOf(view)).result.episodes).toHaveLength(2);
  });

  it.each<[string, PageFixture[]]>([
    ["none of its days", []],
    ["places of the same names in another region", [{ ...DAY_1, places: [CABIN, DAM].map(([key]): [string, string] => [key, COAST]) }, DAY_2, DAY_3]],
  ])("is not given to a run it contradicts: %s", async (_, pages) => {
    const { copy, view, put, die, game, io } = setup();
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([survivalRecord({ endedAt: "2026-01-12 19:30:00", hours: 70, pages })]));
    expect((await game.listCharacters(io)).map((c) => c.id)).toEqual([PARTIE, "record-2026-01-12_19-30-00"]);
    expect((await view()).episodes).toHaveLength(1);
  });

  it("does not take a second visit to the same place for another one", async () => {
    const pages: PageFixture[] = [{ day: 1, places: [CABIN, CABIN] }];
    const { copy, put, die, game, io } = setup();
    await copy({ ...FIRST, pages, today: { day: 2, places: [CABIN] } });
    die();
    put(PROFILE, profileFile([survivalRecord({ endedAt: "2026-01-12 19:30:00", hours: 40, pages: [...pages, { day: 2, places: [CABIN] }] })]));
    const { messages } = await warningsOf(() => game.listCharacters(io));
    expect(messages).toContain("The Long Dark survival record left out: its run is not certain");
  });

  const isWaiting = ({ episodes }: ChronicleView) => episodes.map((ep) => ep.isUnreadable ?? false);

  it.each<[string, string]>([
    ["another run, which it may close", `survival-9\\2026-01-10_20-00-00_sandbox1`],
    ["the last copy of its run", `${PARTIE}\\2026-01-11_21-00-00_sandbox1`],
  ])("waits in its place while a file cannot be read: %s", async (_, file) => {
    const { copy, view, put, die, io, module } = setup();
    await copy({ ...FIRST, seed: 9, pages: [{ day: 1, places: [PIER] }] });
    await copy(FIRST);
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([RECORD]));
    const written = await view();
    expect(isWaiting(written)).toEqual([false, false, false]);
    await writeAll(io, written);
    const unlock = isLocked(io, `${BACKUP}\\${file}`);
    const { result } = await warningsOf(() => loadView(io, module(), PARTIE));
    expect(isWaiting(result).pop()).toBe(true);
    expect(started(result.episodes[2], "The character died")).toEqual([]);
    expect(hashesOf(result)).toEqual(hashesOf(written));
    unlock();
    expect(isWaiting(await loadView(io, module(), PARTIE))).toEqual([false, false, false]);
  });

  it("waits while a copy that may hold another end of the same run cannot be read", async () => {
    const { copy, put, die, io, module } = setup();
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([RECORD]));
    // The latest record of this one is in the game's profile too: it hides nothing.
    put(`${BACKUP}\\records\\2026-01-12_19-30-00_profile_survival.123`, new Uint8Array([3, 1]));
    expect(isWaiting((await warningsOf(() => loadView(io, module(), PARTIE))).result)).toEqual([false, false]);
    put(`${BACKUP}\\records\\2026-01-14_10-00-00_profile_survival.123`, new Uint8Array([3, 1]));
    const { result } = await warningsOf(() => loadView(io, module(), PARTIE));
    expect(result.episodes.map((ep) => ep.id)).toEqual(["2026-01-11_21-00-00_sandbox1", "record-2026-01-12_19-30-00"]);
    expect(isWaiting(result)).toEqual([false, true]);
  });

  it("waits while the game's own profile cannot be read", async () => {
    const { copy, view, put, die, io, module, mtimes } = setup();
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([RECORD]));
    mtimes.set(PROFILE, new Date(2026, 0, 12, 19, 30).getTime());
    const written = await view();
    await writeAll(io, written);
    const unlock = isLocked(io, PROFILE);
    const { result } = await warningsOf(() => loadView(io, module(), PARTIE));
    expect(isWaiting(result)).toEqual([false, true]);
    expect(hashesOf(result)[0]).toBe(hashesOf(written)[0]);
    unlock();
    const again = await loadView(io, module(), PARTIE);
    expect([isWaiting(again), hashesOf(again)]).toEqual([[false, false], hashesOf(written)]);
  });

  describe("known by its record only", () => {
    const old = (endedAt: string) => survivalRecord({ endedAt, hours: 26, name: "Aske", pages: [{ day: 1, places: [PIER] }], cause: "GAMEPLAY_DeathWolfAttack" });
    const LATEST = "record-2025-03-01_10-00-00";
    const OLDER = "record-2025-02-01_10-00-00";
    const COPY = `${BACKUP}\\records\\2025-03-01_10-00-00_profile_survival.123`;

    it("stays a partie that waits while its only copy cannot be read", async () => {
      const { put, game, io, view, module } = setup();
      put(PROFILE, profileFile([old("2025-02-01 10:00:00"), old("2025-03-01 10:00:00")]));
      await game.backup(io, "");
      io.files.delete(PROFILE);
      const written = await view(LATEST);
      await writeAll(io, written);
      isLocked(io, COPY);
      const again = module();
      const { result: parties } = await warningsOf(() => again.listCharacters(io));
      expect(parties).toEqual([{ id: LATEST, name: "Survival", lastPlayedMs: new Date(2025, 2, 1, 10).getTime(), saveCount: 0 }]);
      const { result } = await warningsOf(() => loadView(io, again, LATEST));
      expect(isWaiting(result)).toEqual([true]);
      expect(hashesOf(result)).toEqual(hashesOf(written));
      // Only the latest end is in the name of a copy.
      const opened = warningsOf(() => again.loadCharacter(io, OLDER));
      await expect(opened).rejects.toMatchObject({ info: { code: "unreadableFile", path: COPY } });
    });

    it("is not shown beside an older run it may close and that cannot be read, but says why", async () => {
      const { copy, put, io, module } = setup();
      await copy({ ...FIRST, savedAt: "2025-01-10 20:00:00" });
      put(PROFILE, profileFile([old("2025-03-01 10:00:00")]));
      expect((await module().listCharacters(io)).map(({ id }) => id)).toEqual([PARTIE, LATEST]);
      io.files.delete(`${SURVIVAL}\\sandbox1`);
      const path = `${BACKUP}\\${PARTIE}\\2025-01-10_20-00-00_sandbox1`;
      const unlock = isLocked(io, path);
      const again = module();
      const { result: parties } = await warningsOf(() => again.listCharacters(io));
      expect(parties.map(({ id }) => id)).toEqual([PARTIE]);
      const opened = warningsOf(() => again.loadCharacter(io, LATEST));
      await expect(opened).rejects.toMatchObject({ info: { code: "unreadableFile", path } });
      // The end may be that run's.
      const { result } = await warningsOf(() => loadView(io, again, PARTIE));
      expect(result.episodes.map((ep) => [ep.id, ep.isUnreadable])).toEqual([["2025-01-10_20-00-00_sandbox1", true], [LATEST, true]]);
      unlock();
      expect((await again.listCharacters(io)).map(({ id }) => id)).toEqual([PARTIE, LATEST]);
    });
  });

  it("waits, still in its place, while its only copy cannot be read", async () => {
    const { copy, view, put, die, game, io, module } = setup();
    await copy(SECOND);
    die();
    put(PROFILE, profileFile([RECORD]));
    await game.backup(io, "");
    io.files.delete(PROFILE);
    const written = await view();
    await writeAll(io, written);
    isLocked(io, `${BACKUP}\\records\\2026-01-12_19-30-00_profile_survival.123`);
    const { result } = await warningsOf(() => loadView(io, module(), PARTIE));
    expect(result.episodes.map((ep) => ep.isUnreadable ?? false)).toEqual([false, true]);
    expect(hashesOf(result)).toEqual(hashesOf(written));
  });

  it("is read beside an entry that is no record at all", async () => {
    const { put, game, io } = setup();
    put(PROFILE, profileFile([null, "oops", RECORD] as object[]));
    const { result, messages } = await warningsOf(() => game.listCharacters(io));
    expect(result).toHaveLength(1);
    const expected = ["The Long Dark survival record not read", "The Long Dark survival record not read"];
    expect(messages).toEqual(expected);
    expect((await warningsOf(() => game.listCharacters(io))).messages).toEqual(expected);
  });

  it("leaves out a record that is not as expected, and challenges", async () => {
    const { put, game, io } = setup();
    const odd = [{ ...RECORD, m_EndDate: 12 }, { ...RECORD, m_Stats: undefined }, { ...RECORD, m_ExperienceModeType: "Nightmare" }, { ...RECORD, m_ElapsedHours: 0 }];
    put(PROFILE, profileFile([...odd, { ...RECORD, m_ExperienceModeType: "ChallengeNomad" }]));
    const { result, messages } = await warningsOf(() => game.listCharacters(io));
    expect(result).toEqual([]);
    expect(messages).toEqual(odd.map(() => "The Long Dark survival record not read"));
  });
});

describe("the story", () => {
  const STORY: SaveFixture = { ...FIRST, gameMode: "STORY", episode: "One", name: "Tale 1", difficulty: "Story", items: [], counters: { WolvesKilled: 2 } };

  it("is one partie for all its saves, apart from a survival with the same number", async () => {
    const { put, game, io, view, play } = setup();
    play(FIRST);
    put(`${SAVES}\\story1`, olderSaveFile(STORY));
    put(`${SAVES}\\autosave1`, saveFile({ ...STORY, savedAt: "2026-01-10 20:10:00", hours: 31, name: "Autosave", gameMode: "AUTOSAVE" }));
    put(`${SAVES}\\checkpoint1`, saveFile({ ...STORY, savedAt: "2026-01-10 21:00:00", hours: 33, name: "Checkpoint", gameMode: "CHECKPOINT" }));
    put(`${SAVES}\\challenge1`, new Uint8Array([1]));
    const story = `story-${0x0a1b2c3d}`;
    expect((await game.listCharacters(io)).map((c) => [c.id, c.name])).toEqual([[story, "WINTERMUTE — Tale 1"], [PARTIE, "Brynja"]]);
    const { episodes } = await view(story);
    // Two saves of one sitting further apart than a break are two episodes.
    expect(episodes.map((ep) => ep.saves.length)).toEqual([2, 1]);
    expect(textsOf(episodes[0]).some((text) => /killed|Survival run/.test(text))).toBe(false);
  });
});

describe("an episode already written", () => {
  const THIRD: SaveFixture = { ...SECOND, savedAt: "2026-01-12 21:00:00", hours: 60, counters: { WolvesKilled: 5 }, notes: "Go north." };
  const copyOf = (stamp: string) => `${BACKUP}\\${PARTIE}\\${stamp}_sandbox1`;

  it("is told again when an older copy appears before it, but not the ones it does not touch", async () => {
    const { copy, view, put, io } = setup();
    for (const save of [FIRST, SECOND, THIRD]) await copy(save);
    await writeAll(io, await view());
    const today: PageFixture = { day: 2, places: [CABIN, PIER] };
    put(copyOf("2026-01-11_10-00-00"), saveFile({ ...FIRST, savedAt: "2026-01-11 10:00:00", hours: 45, today, counters: { WolvesKilled: 2 } }));
    const { episodes } = await view();
    expect(episodes.map((ep) => ep.isOutdated)).toEqual([false, true, true, false]);
    expect(started(episodes[1], "Wolves")).toEqual(["Wolves killed: 1 more (2 since the start)."]);
    expect(started(episodes[2], "Wolves")).toEqual(["Wolves killed: 1 more (3 since the start)."]);
    expect(started(episodes[2], "Day 2")[0]).toMatch(/^Day 2, continued: no other place recorded; suffered Food Poisoning/);
  });

  it("has another id for each fact worded otherwise", async () => {
    const { copy, view, put } = setup();
    await copy({ ...FIRST, notes: "Oil." });
    await copy({ ...SECOND, notes: "Oil. Rope. Tea." });
    const before = new Map((await view()).episodes[1].progressNew!.map((item) => [item.id, item.text]));
    const today: PageFixture = { day: 2, places: [CABIN, PIER] };
    put(copyOf("2026-01-11_10-00-00"), saveFile({ ...FIRST, savedAt: "2026-01-11 10:00:00", hours: 45, today, counters: { ...FIRST.counters, WolvesKilled: 2 }, notes: "Oil. Rope." }));
    const after = (await view()).episodes[2].progressNew!;
    expect(after.filter((item) => before.has(item.id) && before.get(item.id) !== item.text)).toEqual([]);
    expect(after.filter((item) => !before.has(item.id)).map((item) => item.id.split(":")[0])).toEqual(["day-2", "notes", "WolvesKilled"]);
  });

  it.each(["locked", "damaged"])("keeps its hash while the save before it is %s, and once it is read again", async (failure) => {
    const { copy, view, io, put, module } = setup();
    for (const save of [FIRST, SECOND, THIRD]) await copy(save);
    const written = await view();
    await writeAll(io, written);
    const path = copyOf("2026-01-11_21-00-00");
    const whole = io.files.get(path)!;
    const unlock = isLocked(io, path);
    if (failure === "damaged") {
      unlock();
      put(path, new Uint8Array([3, 1]));
    }
    const { result: during } = await warningsOf(() => loadView(io, module(), PARTIE));
    expect(during.episodes.map((ep) => ep.isUnreadable ?? false)).toEqual([false, true, true]);
    expect(hashesOf(during)).toEqual(hashesOf(written));
    expect(during.episodes.some((ep) => ep.isOutdated)).toBe(false);
    unlock();
    put(path, whole);
    const after = await loadView(io, module(), PARTIE);
    expect(hashesOf(after)).toEqual(hashesOf(written));
    expect(after.episodes.some((ep) => ep.isOutdated || ep.isUnreadable)).toBe(false);
  });

  it("does not change when another run begins in the slot", async () => {
    const { copy, view, io, game } = setup();
    for (const save of [FIRST, SECOND]) await copy(save);
    await writeAll(io, await view());
    await copy({ ...FIRST, seed: 9, savedAt: "2026-01-12 10:00:00", hours: 4, pages: [], today: { day: 1, places: [PIER] }, counters: { WolvesKilled: 1 } });
    expect((await view()).episodes.map((ep) => ep.isOutdated)).toEqual([false, false]);
    expect(await game.listCharacters(io)).toHaveLength(2);
    // The new run starts from nothing, not from the one before it in the slot.
    expect(started((await view("survival-9")).episodes[0], "Wolves")).toEqual(["Wolves killed: 1."]);
  });

  it("tells a place again when only its region has changed", async () => {
    const { copy, view } = setup();
    const today = (region: string): PageFixture => ({ day: 2, places: [["GAMEPLAY_Cabin", region]] });
    await copy({ ...FIRST, today: today(LAKE) });
    await copy({ ...FIRST, savedAt: "2026-01-10 22:00:00", hours: 32, today: today(COAST) });
    expect(started((await view()).episodes[1], "Day 2")).toEqual(["Day 2 (not over yet), continued: Grey Coast: Trapper's Cabin; health 80 to 100%."]);
  });

  it("tells an episode again when its save, of the same date, says other hours", async () => {
    const hashOf = async (hours: number) => {
      const { copy, view } = setup();
      await copy({ ...FIRST, hours });
      return hashesOf(await view());
    };
    expect(await hashOf(29)).toEqual(await hashOf(29));
    expect(await hashOf(29)).not.toEqual(await hashOf(31));
  });

  it("tells fish caught, however light", async () => {
    const { copy, view } = setup();
    await copy({ ...FIRST, counters: { FishCaught: 2.1 } });
    await copy({ ...SECOND, counters: { FishCaught: 2.4 } });
    await copy({ ...SECOND, savedAt: "2026-01-12 21:00:00", hours: 60, counters: { FishCaught: 2.4 } });
    const { episodes } = await view();
    expect(episodes.map((ep) => started(ep, "Fish caught").length)).toEqual([1, 1, 0]);
  });

  it("tells no counter that an older save, loaded back, has lower", async () => {
    const { copy, view } = setup();
    await copy({ ...FIRST, counters: { WolvesKilled: 4 } });
    await copy({ ...SECOND, counters: { WolvesKilled: 2 } });
    expect(started((await view()).episodes[1], "Wolves")).toEqual([]);
  });
});

describe("files that cannot be read", () => {
  it("are read again when they change, and only the latest version of one is kept", async () => {
    const { io, play, mtimes, game } = setup();
    const path = `${SURVIVAL}\\sandbox1`;
    const { readBytes } = io;
    let reads = 0;
    io.readBytes = async (asked, ...range) => {
      if (asked === path) reads++;
      return readBytes(asked, ...range);
    };
    const list = async (mtime: number) => {
      mtimes.set(path, mtime);
      await game.listCharacters(io);
      return reads;
    };
    play(FIRST);
    expect([await list(1), await list(1), await list(2), await list(2), await list(1)]).toEqual([1, 1, 2, 2, 3]);
  });

  it.each(["locked", "damaged"])("a %s copy keeps its place and its episode waits", async (failure) => {
    const { copy, io, module } = setup();
    await copy(FIRST);
    await copy(SECOND);
    await copy({ ...SECOND, savedAt: "2026-01-12 21:00:00", hours: 60 });
    const path = `${BACKUP}\\${PARTIE}\\2026-01-11_21-00-00_sandbox1`;
    if (failure === "locked") isLocked(io, path);
    else io.files.set(path, new Uint8Array([3, 1]));
    const { result, messages } = await warningsOf(() => loadView(io, module(), PARTIE));
    expect(messages).toContain("The Long Dark save not read");
    expect(result.episodes.map((ep) => [ep.id, ep.isUnreadable ?? false])).toEqual([
      ["2026-01-10_20-00-00_sandbox1", false],
      ["2026-01-11_21-00-00_sandbox1", true],
      ["2026-01-12_21-00-00_sandbox1", true],
    ]);
  });

  it("are named when the partie asked for was in one of them", async () => {
    const { io, play, module } = setup();
    play(FIRST);
    const path = `${SURVIVAL}\\sandbox1`;
    const unlock = isLocked(io, path);
    const opened = warningsOf(() => module().loadCharacter(io, PARTIE));
    await expect(opened).rejects.toMatchObject({ info: { code: "unreadableFile", path } });
    unlock();
    await expect(module().loadCharacter(io, "survival-1")).rejects.toMatchObject({ info: { code: "noSaves" } });
  });

  it("does not stop the copy of the other saves", async () => {
    const { io, play, game, put } = setup();
    play({ ...FIRST, seed: 7 }, `${SURVIVAL}\\sandbox2`);
    put(`${SURVIVAL}\\sandbox1`, new Uint8Array([3, 1]));
    put(PROFILE, new Uint8Array([3, 1]));
    const { result } = await warningsOf(() => game.backup(io, ""));
    expect(result).toMatchObject({ copied: 1 });
  });

  it("waits for a save the game has just written or is writing", async () => {
    const { io, play, game, mtimes } = setup();
    play(FIRST);
    mtimes.set(`${SURVIVAL}\\sandbox1`, Date.now());
    expect(await game.backup(io, "")).toMatchObject({ copied: 0, skipped: 1 });
    mtimes.set(`${SURVIVAL}\\sandbox1`, 5);
    replaceAsCopied(io, "sandbox1");
    expect(await game.backup(io, "")).toMatchObject({ copied: 0, skipped: 1 });
  });

  it("makes a copy of another size again", async () => {
    const { io, copy, put } = setup();
    await copy(FIRST);
    const path = `${BACKUP}\\${PARTIE}\\2026-01-10_20-00-00_sandbox1`;
    put(path, io.files.get(path)!.slice(0, 50));
    expect((await warningsOf(() => copy(FIRST))).result).toMatchObject({ copied: 1 });
    expect(io.files.get(path)).toEqual(saveFile(FIRST));
  });

  it("has no episode written without the game's texts, and reads them again after an update", async () => {
    const { io, copy, view, put } = setup();
    await copy(FIRST);
    io.files.delete(TEXTS);
    const { result, messages } = await warningsOf(view);
    expect(result.episodes[0].isUnreadable).toBe(true);
    expect(messages).toContain("The Long Dark texts not read: no name of places");
    put(TEXTS, texts());
    expect(started((await view()).episodes[0], "Day 1")[0]).toContain("Pale Lake");
    put(TEXTS, textsBundle({ English: { ...ENGLISH, [LAKE]: "White Lake" } }));
    expect(started((await view()).episodes[0], "Day 1")[0]).toContain("White Lake");
  });
});

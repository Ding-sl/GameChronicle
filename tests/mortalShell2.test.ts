import { describe, expect, it } from "vitest";
import { createMortalShell2Module } from "../src/core/games/mortalshell2";
import { certainNodes, readDialogue } from "../src/core/games/mortalshell2/dialogues";
import { loadGameData, namesByTag, plainText } from "../src/core/games/mortalshell2/gameData";
import { readPackage } from "../src/core/games/mortalshell2/package";
import { readSave } from "../src/core/games/mortalshell2/saveFile";
import { formatTranscript } from "../src/core/prompts";
import { buildEpisodes, episodePlaytimeSec } from "../src/core/timeline";
import {
  dialogueAsset,
  gameFiles,
  memoriesAsset,
  recordAsset,
  saveFile,
  saveOf,
  worldAsset,
  type NodeFixture,
  type SaveFixture,
} from "./mortalShell2Fixtures";
import { filesIo } from "./skyrimFixtures";
import { binaryStruct, copyBlocks, gvasFile, int, props, tag, Writer } from "./unrealFixtures";

const NPC = "ST_Core_NpcNames";
const SHELLS = "ST_Core_Shells";
const ARDEN = "CharacterId.Player.Shell.Arden";

/** A guard met at a gate: two ways to answer, one of which records the gift. */
const GATE: NodeFixture[] = [
  { owner: "Gate Guard", speaker: [NPC, "GateGuard"], line: "Halt.", next: [1, 2] },
  { owner: "Player", speaker: [SHELLS, "Arden"], line: "Take this.", next: [3], hasCondition: true },
  { owner: "Player", speaker: [SHELLS, "Arden"], line: "Move.", next: [4] },
  { owner: "Gate Guard", line: "A <Bold>gift</>?", next: [4], tags: ["Dialogue.GateGuard.GiftGiven"] },
  { isProxy: true, next: [5] },
  { owner: "Gate Guard", line: "Pass.", next: [6], tags: ["Dialogue.GateGuard.1stMeet"] },
  {},
];
const HERMIT: NodeFixture[] = [{ owner: "Old Hermit", line: "Leave me.", next: [1], tags: ["Dialogue.Hermit.1stMeet"] }, {}];
const SHARED = (line: string): NodeFixture[] => [{ owner: "Old Hermit", line, next: [1], tags: ["Dialogue.Hermit.Shared"] }, {}];

const CONTENT = "MortalShell2/Content/Sparta";
const ASSETS = {
  [`${CONTENT}/Dialogue/Dialogues/Gate/Dlg_Gate_Greeting.uasset`]: dialogueAsset("Dlg_Gate_Greeting", GATE),
  [`${CONTENT}/Dialogue/Dialogues/Hermit/Dlg_Hermit_Greeting.uasset`]: dialogueAsset("Dlg_Hermit_Greeting", HERMIT),
  [`${CONTENT}/Dialogue/Dialogues/Hermit/Dlg_Hermit_DayA.uasset`]: dialogueAsset("Dlg_Hermit_DayA", SHARED("By day.")),
  [`${CONTENT}/Dialogue/Dialogues/Hermit/Dlg_Hermit_NightB.uasset`]: dialogueAsset("Dlg_Hermit_NightB", SHARED("By night.")),
  [`${CONTENT}/Characters/Bosses/CD_Warden.uasset`]: recordAsset(["CharacterId.Enemy.Boss.Warden"], "ST_Core_Bosses", "Warden"),
  [`${CONTENT}/Items/Weapons/ID_Glaive.uasset`]: recordAsset(["Weapon.Melee.Glaive"], "ST_Core_Weapons", "Glaive"),
  [`${CONTENT}/Items/Weapons/ID_Glaive_Memory.uasset`]: recordAsset(["Weapon.Melee.Glaive"], "ST_Core_Weapons", "OldGlaive"),
  [`${CONTENT}/Items/Shells/ID_Arden.uasset`]: recordAsset([ARDEN], SHELLS, "Arden"),
  [`${CONTENT}/Data/DT_ShellMemories.uasset`]: memoriesAsset([
    { row: "TheOath_1", shell: ARDEN, title: "The Oath" },
    { row: "TheOath_2", shell: ARDEN },
  ]),
  [`${CONTENT}/Maps/Core_Levels/L_Core_World_01.umap`]: worldAsset([
    ["Area_Gate", "Gate"],
    ["Area_Pond", "Pond"],
  ]),
  [`${CONTENT}/UI/Unused.uasset`]: new Uint8Array(700).fill(7),
};
const BROKEN_DIALOGUE = `${CONTENT}/Dialogue/Dialogues/Gate/Dlg_Gate_Broken.uasset`;
const TEXTS = {
  [NPC]: { GateGuard: "Osric", OldHermit: "The Hermit" },
  [SHELLS]: { Arden: "Arden", ArdenSubname: "The Lost" },
  ST_Core_Bosses: { Warden: "The Warden --" },
  ST_Core_Weapons: { Glaive: "Rusted Glaive", OldGlaive: "Glaive of a memory" },
  ST_LandingAreaNames: { Gate: "Northern Gate", Pond: "Still Pond" },
};

const GAME = "M:\\Mortal Shell II";
const PAKS = `${GAME}\\MortalShell2\\Content\\Paks`;
const SAVES = "S:\\SaveGames";
const BACKUP = "B:\\backup";
const T0 = Math.floor(Date.now() / 1000) - 3 * 24 * 3600;
const HOUR = 3600;

const FIRST: SaveFixture = {
  savedAtSec: T0,
  playtimeSec: 2 * HOUR,
  deaths: 4,
  level: 7,
  storyTags: ["Dialogue.GateGuard.1stMeet", "CharacterId.Enemy.Boss.Warden", "Dialogue.Hermit.Shared", "Dialogue.Hermit.1stMeet"],
  places: ["Area_Gate", "Area_Unnamed"],
  equipment: ["Weapon.Melee.Glaive", ARDEN],
  locked: ["Weapon.Melee.Unknown"],
  memories: ["TheOath_1"],
  respawnPlace: "Area_Gate",
};
const SECOND: SaveFixture = {
  ...FIRST,
  savedAtSec: T0 + 5 * HOUR,
  playtimeSec: 4 * HOUR,
  deaths: 6,
  // The game took a tag back.
  storyTags: [...FIRST.storyTags!.slice(1), "Dialogue.GateGuard.GiftGiven", "Character.Unlocked.Forge", "World.BridgeLowered"],
  places: ["Area_Gate", "Area_Pond"],
  cleansedPlaces: ["Area_Gate"],
  memories: ["TheOath_1", "TheOath_2"],
  respawnPlace: "Area_Pond",
};
/** The run after: some of the story starts over, the rest is kept. */
const NEW_GAME_PLUS: SaveFixture = {
  ...SECOND,
  savedAtSec: T0 + 6 * HOUR,
  playtimeSec: 4.2 * HOUR,
  cycle: 1,
  deaths: 7,
  storyTags: ["Dialogue.Hermit.1stMeet", "Dialogue.GateGuard.1stMeet"],
  places: ["Area_Gate"],
  cleansedPlaces: undefined,
  respawnPlace: "Area_Gate",
};

function setup(saves: Record<string, SaveFixture>, assets: Record<string, Uint8Array> = ASSETS) {
  const io = filesIo({ ...gameFiles(PAKS, assets, TEXTS), [`${SAVES}\\Settings.sav`]: "other" });
  const mtimes = new Map<string, number>();
  const put = (name: string, save: SaveFixture) => {
    io.files.set(`${SAVES}\\${name}`, saveFile(save));
    mtimes.set(name, save.savedAtSec * 1000);
  };
  for (const [name, save] of Object.entries(saves)) put(name, save);
  const listDir = io.listDir;
  io.listDir = async (dir) => (await listDir(dir)).map((e) => ({ ...e, mtimeMs: mtimes.get(e.name) ?? e.mtimeMs }));
  const full = Object.assign(io, { decompressOodle: copyBlocks });
  const game = createMortalShell2Module(full, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP }, "en");
  return { io: full, game, put, mtimes };
}

const fileOf = (save: SaveFixture, partie = "slot-0") => `${partie}_${save.savedAtSec}`;

describe("Mortal Shell II formats", () => {
  it("reads a save", () => {
    expect(readSave(saveFile(FIRST))).toEqual({
      savedAtMs: T0 * 1000,
      playtimeSec: 2 * HOUR,
      cycle: 0,
      deaths: 4,
      level: 7,
      storyTags: FIRST.storyTags,
      places: FIRST.places,
      cleansedPlaces: [],
      equipment: FIRST.equipment,
      memories: FIRST.memories,
      respawnPlace: "Area_Gate",
    });
  });

  it("refuses a save of another class, or cut short", () => {
    expect(() => readSave(gvasFile("/Script/Sparta.Other", props()))).toThrow(/Not a Mortal Shell II save/);
    const bytes = saveFile(FIRST);
    expect(() => readSave(bytes.subarray(0, bytes.length - 40))).toThrow();
  });

  it("refuses a value of another form than the one it knows, rather than counting nothing", () => {
    const player = (...own: Uint8Array[]) => saveOf(["BP_SpartaPlayerSaveObject_C", props(binaryStruct("LastSaveDateTime", "DateTime", new Uint8Array(8)), int("TotalPlayTimeSeconds", 60), ...own)]);
    expect(readSave(player())).toMatchObject({ playtimeSec: 60, deaths: 0, storyTags: [] });
    expect(() => readSave(player(tag("TotalDeaths", ["StrProperty"], new Writer().fstring("four").done())))).toThrow(/TotalDeaths/);
    expect(() => readSave(player(int("UnlockedLandingAreas", 2)))).toThrow(/UnlockedLandingAreas/);
    const place = new Writer().i32(1).fstring("Area_Gate").done();
    expect(() => readSave(player(tag("UnlockedLandingAreas", ["ArrayProperty", ["NameProperty"]], place)))).toThrow(/without its story/);
  });

  it("removes the game's markup from a text", () => {
    expect(plainText("The <Bold>Warden</>\r\n of the gate --")).toBe("The Warden of the gate");
  });

  it("leaves a tag without a name when records disagree", () => {
    const records = [
      recordAsset(["Weapon.A", "Weapon.B"], "ST_Core_Weapons", "First"),
      recordAsset(["Weapon.A", "Weapon.C"], "ST_Core_Weapons", "Other"),
      recordAsset(["Weapon.C"], "ST_Core_Weapons", "Own"),
    ].map(readPackage);
    const named = namesByTag(records, /^Weapon\./, new Set(["ST_Core_Weapons"]));
    expect(Object.fromEntries([...named].map(([t, ref]) => [t, ref.key]))).toEqual({ "Weapon.B": "First", "Weapon.C": "Own" });
  });
});

describe("Mortal Shell II dialogues", () => {
  const read = (nodes: NodeFixture[]) => readDialogue("Dlg_Test", readPackage(dialogueAsset("Dlg_Test", nodes)));
  const linesFor = (nodes: NodeFixture[], tag: string) => certainNodes(read(nodes), tag).flatMap((n) => n.line?.source ?? []);

  it("reads who speaks, where each node leads and what it records", () => {
    const { nodes, starts } = read(GATE);
    expect(starts).toEqual([GATE.length]);
    expect(nodes[GATE.length].next).toEqual([0]);
    expect(nodes.slice(0, GATE.length).map((n) => [n.isPlayer ? "player" : n.owner, n.next, n.tags])).toEqual([
      ["Gate Guard", [1, 2], []],
      ["player", [3], []],
      ["player", [4], []],
      ["Gate Guard", [4], ["Dialogue.GateGuard.GiftGiven"]],
      [undefined, [5], []],
      ["Gate Guard", [6], ["Dialogue.GateGuard.1stMeet"]],
      [undefined, [], []],
    ]);
  });

  it("takes a shell's name in someone else's node for the player's answer", () => {
    const [node] = read([{ owner: "Gate Guard", speaker: [SHELLS, "Arden"], line: "Well?", next: [1] }, {}]).nodes;
    expect(node).toMatchObject({ isPlayer: true, owner: undefined });
  });

  it("keeps only the lines every path to the tag goes through", () => {
    // Either answer leads to the last line: neither is certain.
    expect(linesFor(GATE, "Dialogue.GateGuard.1stMeet")).toEqual(["Halt.", "Pass."]);
    // The gift is only recorded after its answer.
    expect(linesFor(GATE, "Dialogue.GateGuard.GiftGiven")).toEqual(["Halt.", "Take this.", "A <Bold>gift</>?", "Pass."]);
    expect(linesFor(GATE, "Dialogue.GateGuard.Unknown")).toEqual([]);
  });

  it("does not take a loop for a line heard", () => {
    const nodes: NodeFixture[] = [
      { owner: "Gate Guard", line: "Again?", next: [1, 2] },
      { owner: "Gate Guard", line: "I said no.", next: [0] },
      { owner: "Gate Guard", line: "Fine.", next: [3], tags: ["Dialogue.Done"] },
      {},
    ];
    expect(linesFor(nodes, "Dialogue.Done")).toEqual(["Again?", "Fine."]);
  });

  it("reads the tags recorded where the dialogue ends or is redirected", () => {
    const nodes: NodeFixture[] = [
      { owner: "Gate Guard", line: "Halt.", next: [1, 2] },
      { owner: "Gate Guard", line: "Come in.", next: [3] },
      { owner: "Gate Guard", line: "Go away.", next: [4] },
      { tags: ["Dialogue.Welcomed"] },
      { isProxy: true, next: [5], tags: ["Dialogue.Refused"] },
      {},
    ];
    expect(linesFor(nodes, "Dialogue.Welcomed")).toEqual(["Halt.", "Come in."]);
    expect(linesFor(nodes, "Dialogue.Refused")).toEqual(["Halt.", "Go away."]);
  });

  it("knows who speaks beside an event without an object", () => {
    const [node] = read([{ owner: "Gate Guard", line: "Halt.", next: [1], hasEmptyEvent: true, tags: ["Dialogue.Done"] }, {}]).nodes;
    expect(node).toMatchObject({ owner: "Gate Guard", tags: ["Dialogue.Done"] });
  });

  it("puts a line said after the tag there, even when a shorter way led to it", () => {
    const nodes: NodeFixture[] = [
      { owner: "Gate Guard", line: "Well?", next: [1, 4] },
      { owner: "Gate Guard", line: "First.", next: [2] },
      { owner: "Gate Guard", line: "Second.", next: [3], tags: ["Dialogue.Done"] },
      { owner: "Gate Guard", line: "Third.", next: [4] },
      { owner: "Gate Guard", line: "Farewell.", next: [5] },
      {},
    ];
    expect(linesFor(nodes, "Dialogue.Done")).toEqual(["Well?", "First.", "Second.", "Third.", "Farewell."]);
  });

  it("refuses a dialogue one link of which it cannot read, rather than taking lines for certain", () => {
    const bytes = dialogueAsset("Dlg_Test", GATE);
    // The first link to a node that is not the first one.
    const at = bytes.findIndex((b, i) => b === 0x80 && bytes[i + 1] === 0x0f && bytes[i + 2] === 0x14);
    const withTarget = bytes.slice();
    withTarget[at + 3] = 200;
    expect(() => readDialogue("Dlg_Test", readPackage(withTarget))).toThrow(/missing node/);
    const withCondition = bytes.slice();
    withCondition[at + 7] = 1;
    expect(() => readDialogue("Dlg_Test", readPackage(withCondition))).toThrow(/links not read/);
  });

  it("keeps the names of a dialogue it cannot read", async () => {
    const broken = worldAsset([["Dialogue.Hermit.1stMeet", "Unused"]]);
    const io = Object.assign(filesIo(gameFiles(PAKS, { ...ASSETS, [BROKEN_DIALOGUE]: broken }, TEXTS)), { decompressOodle: copyBlocks });
    const { dialogues, unreadNames } = await loadGameData(io, GAME);
    expect(dialogues).toHaveLength(4);
    expect(unreadNames).toContain("Dialogue.Hermit.1stMeet");
  });
});

describe("Mortal Shell II module", () => {
  it("lists a partie per slot and per New Game+, the game's own copies included", async () => {
    const { io, game } = setup({
      "WorldState_0.sav": NEW_GAME_PLUS,
      "WorldState_Backup_0_0.sav": SECOND,
      "WorldState_Backup_0_1.sav": FIRST,
      "WorldState_1.sav": FIRST,
    });
    expect((await game.listCharacters(io)).map((c) => [c.id, c.name, c.level, c.saveCount])).toEqual([
      ["slot-0", "Game 1", 7, 2],
      ["slot-1", "Game 2", 7, 1],
      ["slot-0-ng1", "Game 1 — New Game+", 7, 1],
    ]);
  });

  it("copies each state once, in the folder of its partie, and waits for a save being written", async () => {
    const { io, game, put, mtimes } = setup({ "WorldState_0.sav": NEW_GAME_PLUS, "WorldState_Backup_0_0.sav": SECOND });
    mtimes.set("WorldState_0.sav", Date.now());
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 1, skipped: 1 });
    put("WorldState_0.sav", NEW_GAME_PLUS);
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 1, skipped: 1 });
    expect([...io.files.keys()].filter((p) => p.startsWith(BACKUP)).sort()).toEqual([
      `${BACKUP}\\slot-0-ng1\\${NEW_GAME_PLUS.savedAtSec}-WorldState_0.sav`,
      `${BACKUP}\\slot-0\\${SECOND.savedAtSec}-WorldState_0.sav`,
    ]);
    // Once the game has replaced its files, the copies alone still tell the first run.
    io.files.delete(`${SAVES}\\WorldState_Backup_0_0.sav`);
    expect((await game.listCharacters(io)).map((c) => c.id)).toEqual(["slot-0", "slot-0-ng1"]);
  });

  it("tells what each state added, with the lines the save confirms", async () => {
    const { io, game } = setup({ "WorldState_0.sav": SECOND, "WorldState_Backup_0_0.sav": FIRST });
    const data = await game.loadCharacter(io, "slot-0", "en");
    expect(data.saves.map((s) => [s.file, s.playtimeSec, s.level, s.location])).toEqual([
      [fileOf(FIRST), 2 * HOUR, 7, "Northern Gate"],
      [fileOf(SECOND), 4 * HOUR, 7, "Still Pond"],
    ]);
    const episodes = buildEpisodes(data);
    expect(episodes).toHaveLength(2);
    // The tag that two dialogues record gives no line.
    expect(formatTranscript(episodes[0].entries)).toBe("Osric\n  Halt.\n  Pass.\n\nThe Hermit\n  Leave me.");
    // Lines already told are not told again.
    expect(formatTranscript(episodes[1].entries)).toBe(
      "Arden (the player's shell) & Osric\n  Arden (the player's shell): Take this.\n  Osric: A gift?",
    );

    const progress = await game.readProgress!(io, "slot-0", data.saves.map((s) => s.file), "en");
    const first = progress.get(fileOf(FIRST))!;
    expect(first.map((i) => i.text)).toEqual([
      "Defeated The Warden",
      "Recorded by the game under the internal label: Hermit › Shared",
      "Obtained the weapon Rusted Glaive",
      "Can now inhabit the shell of Arden (The Lost)",
      'Relived a memory of Arden: "The Oath"',
      "Reached Northern Gate",
      "Deaths of the player since the start of this run: 4",
    ]);
    const known = new Set(first.map((i) => i.id));
    expect(progress.get(fileOf(SECOND))!.filter((i) => !known.has(i.id)).map((i) => i.text)).toEqual([
      "Recorded by the game under the internal label: Bridge Lowered",
      'Relived a memory of Arden: "The Oath" (a later part)',
      "Reached Still Pond",
      "Cleansed Northern Gate",
      "Deaths of the player since the start of this run: 6",
    ]);
  });

  it("tells a New Game+ without what it kept, and the end of the run before", async () => {
    const { io, game } = setup({ "WorldState_0.sav": NEW_GAME_PLUS, "WorldState_Backup_0_0.sav": SECOND, "WorldState_Backup_0_1.sav": FIRST });
    const data = await game.loadCharacter(io, "slot-0-ng1", "en");
    expect(data.saves.map((s) => s.file)).toEqual([fileOf(NEW_GAME_PLUS, "slot-0-ng1")]);
    expect(episodePlaytimeSec(buildEpisodes(data)[0])).toBeCloseTo(0.2 * HOUR);
    expect(buildEpisodes(data).map((e) => e.entries.map((x) => x.key))).toEqual([["Dlg_Gate_Greeting#Dialogue.GateGuard.1stMeet"]]);
    const file = fileOf(NEW_GAME_PLUS, "slot-0-ng1");
    expect((await game.readProgress!(io, "slot-0-ng1", [file], "en")).get(file)!.map((i) => i.text)).toEqual([
      "Deaths of the player since the start of this run: 1",
    ]);

    const before = await game.readProgress!(io, "slot-0", [fileOf(FIRST), fileOf(SECOND)], "en");
    const isFinished = (save: SaveFixture) => before.get(fileOf(save))!.some((i) => i.id === "finished");
    expect([isFinished(FIRST), isFinished(SECOND)]).toEqual([false, true]);
  });

  it("carries nothing over when the run before is not known, and says so", async () => {
    const { io, game } = setup({ "WorldState_0.sav": NEW_GAME_PLUS });
    const data = await game.loadCharacter(io, "slot-0-ng1", "en");
    expect(data.saves[0].playtimeSec).toBe(4.2 * HOUR);
    expect(buildEpisodes(data)[0].entries).toHaveLength(2);
    // The counter also has the hours of the runs before.
    expect(episodePlaytimeSec(buildEpisodes(data)[0])).toBeUndefined();
    const file = fileOf(NEW_GAME_PLUS, "slot-0-ng1");
    const items = (await game.readProgress!(io, "slot-0-ng1", [file], "en")).get(file)!;
    expect(items.map((i) => i.id)).toContain("start-unknown");
    expect(items.map((i) => i.text)).toContain("Deaths of the player, maybe with those of an earlier run: 7");
  });

  it("says that a New Game+ may hold the end of the run before, when that run went on after its last save known", async () => {
    const ng = { ...NEW_GAME_PLUS, savedAtSec: T0 + 12 * HOUR, playtimeSec: 9 * HOUR, deaths: 19, memories: ["TheOath_1", "TheOath_2"] };
    const { io, game } = setup({ "WorldState_0.sav": ng, "WorldState_Backup_0_0.sav": FIRST });
    const data = await game.loadCharacter(io, "slot-0-ng1", "en");
    expect(episodePlaytimeSec(buildEpisodes(data)[0])).toBeUndefined();
    const file = fileOf(ng, "slot-0-ng1");
    expect((await game.readProgress!(io, "slot-0-ng1", [file], "en")).get(file)!.map((i) => i.text)).toEqual([
      // What the last save known already had is still left out.
      'Relived a memory of Arden: "The Oath" (a later part)',
      expect.stringMatching(/^This is a New Game\+ and the end of the run just before is not known/),
      "Deaths of the player, maybe with those of an earlier run: 15",
    ]);
  });

  describe("how much of the run before is known", () => {
    /** Of the first episode of the New Game+: whether its start is known, its playtime, and its deaths. */
    const startOf = async (saves: Record<string, SaveFixture>) => {
      const { io, game } = setup(saves);
      const data = await game.loadCharacter(io, "slot-0-ng1", "en");
      const [episode] = buildEpisodes(data);
      const file = episode.saves[episode.saves.length - 1].file;
      const items = (await game.readProgress!(io, "slot-0-ng1", [file], "en")).get(file)!;
      return {
        isKnown: !items.some((i) => i.id === "start-unknown"),
        playtimeSec: episodePlaytimeSec(episode),
        deaths: items.find((i) => i.id.startsWith("deaths"))?.text.match(/\d+$/)?.[0],
      };
    };
    const after = (sec: number, later = HOUR) => ({ ...NEW_GAME_PLUS, savedAtSec: SECOND.savedAtSec + later, playtimeSec: SECOND.playtimeSec + sec });

    it("counts its end as known up to a quarter of an hour before the New Game+", async () => {
      const gap = (sec: number) => startOf({ "WorldState_0.sav": after(sec), "WorldState_Backup_0_0.sav": SECOND });
      expect(await gap(900)).toEqual({ isKnown: true, playtimeSec: 900, deaths: "1" });
      expect(await gap(901)).toEqual({ isKnown: false, playtimeSec: undefined, deaths: "1" });
    });

    it("does not when its only copy is damaged", async () => {
      const copy = `${BACKUP}\\slot-0\\${SECOND.savedAtSec}-WorldState_0.sav`;
      const { io, game } = setup({ "WorldState_0.sav": after(600) });
      io.files.set(copy, saveFile(SECOND).subarray(0, 200));
      const data = await game.loadCharacter(io, "slot-0-ng1", "en");
      expect(episodePlaytimeSec(buildEpisodes(data)[0])).toBeUndefined();
      const file = data.saves[0].file;
      expect((await game.readProgress!(io, "slot-0-ng1", [file], "en")).get(file)!.map((i) => i.id)).toContain("start-unknown");
    });

    it("gives no playtime when a damaged copy may be its end", async () => {
      const { io, game } = setup({ "WorldState_0.sav": after(600), "WorldState_Backup_0_0.sav": SECOND });
      io.files.set(`${BACKUP}\\slot-0\\${SECOND.savedAtSec + 60}-WorldState_0.sav`, saveFile(SECOND).subarray(0, 200));
      const [episode] = buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en"));
      expect([episode.isUnreadable, episodePlaytimeSec(episode)]).toEqual([undefined, undefined]);
    });

    it("does not when the last save known is of a way the player gave up", async () => {
      const givenUp = { ...SECOND, playtimeSec: SECOND.playtimeSec + 0.5 * HOUR };
      const saves = { "WorldState_0.sav": after(2 * HOUR, 5 * HOUR), "WorldState_Backup_0_1.sav": givenUp };
      expect(await startOf({ ...saves, "WorldState_Backup_0_0.sav": after(600) })).toMatchObject({ isKnown: false, deaths: "7" });
      // An older save leads to it.
      const older = { ...SECOND, savedAtSec: SECOND.savedAtSec - 60 };
      expect(await startOf({ ...saves, "WorldState_Backup_0_0.sav": after(600), "WorldState_Backup_0_2.sav": older })).toMatchObject({ isKnown: true, deaths: "1" });
    });

    it("goes by the last time the New Game+ was begun, when it was given up to go on with the run before", async () => {
      const givenUp = { ...NEW_GAME_PLUS, savedAtSec: FIRST.savedAtSec + HOUR, playtimeSec: FIRST.playtimeSec + 600, deaths: 5, memories: FIRST.memories };
      const again = after(360);
      const { io, game } = setup({ "WorldState_0.sav": again, "WorldState_Backup_0_0.sav": SECOND, "WorldState_Backup_0_1.sav": givenUp, "WorldState_Backup_0_2.sav": FIRST });
      const episodes = buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en"));
      expect(episodePlaytimeSec(episodes[episodes.length - 1])).toBe(360);
      const file = fileOf(again, "slot-0-ng1");
      const texts = (await game.readProgress!(io, "slot-0-ng1", [file], "en")).get(file)!.map((i) => i.text);
      expect(texts).toContain("Deaths of the player since the start of this run: 1");
      // Relived in the run before, after the New Game+ was given up.
      expect(texts.join()).not.toMatch(/The Oath|is not known/);
    });

    it("does not take for its end a save made once the player had gone back to the run before", async () => {
      const goneBack = { ...SECOND, savedAtSec: SECOND.savedAtSec + 5 * HOUR, playtimeSec: SECOND.playtimeSec + 300, deaths: 7 };
      const saves = { "WorldState_0.sav": goneBack, "WorldState_Backup_0_0.sav": after(600), "WorldState_Backup_0_1.sav": SECOND };
      expect(await startOf(saves)).toEqual({ isKnown: true, playtimeSec: 600, deaths: "1" });
    });

    it("still does once the player has gone back to the run before again", async () => {
      const givenUp = { ...NEW_GAME_PLUS, savedAtSec: FIRST.savedAtSec + HOUR, playtimeSec: FIRST.playtimeSec + 600, deaths: 5 };
      const again = after(360);
      const goneBack = { ...SECOND, savedAtSec: SECOND.savedAtSec + 5 * HOUR, playtimeSec: SECOND.playtimeSec + 300, deaths: 7 };
      const damaged = after(900, 6 * HOUR);
      // Begun a third time or not, by a copy that will never be read.
      for (const thirdTime of [[], [damaged]]) {
        const { io, game } = setup({
          "WorldState_0.sav": goneBack,
          "WorldState_Backup_0_0.sav": again,
          "WorldState_Backup_0_1.sav": SECOND,
          "WorldState_Backup_0_2.sav": givenUp,
          "WorldState_Backup_0_3.sav": FIRST,
        });
        for (const save of thirdTime) {
          io.files.set(`${BACKUP}\\slot-0-ng1\\${save.savedAtSec}-WorldState_0.sav`, saveFile(save).subarray(0, 200));
        }
        const file = fileOf(again, "slot-0-ng1");
        const episode = buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en")).find((e) => e.saves.some((s) => s.file === file));
        expect(episodePlaytimeSec(episode!)).toBe(360);
        const deaths = (await game.readProgress!(io, "slot-0-ng1", [file], "en")).get(file)!.find((i) => i.id.startsWith("deaths"));
        expect(deaths?.text).toBe("Deaths of the player since the start of this run: 1");
      }
    });

    it("goes by the first save that leads to the last one", async () => {
      const saves = { "WorldState_0.sav": after(600, 3 * HOUR), "WorldState_Backup_0_0.sav": after(HOUR), "WorldState_Backup_0_1.sav": SECOND };
      expect(await startOf(saves)).toEqual({ isKnown: true, playtimeSec: 600, deaths: "1" });
    });
  });

  it("tells the end of a run even when its last save adds too little for an episode", async () => {
    const reloaded: SaveFixture = { ...SECOND, savedAtSec: SECOND.savedAtSec + 2 * HOUR, playtimeSec: SECOND.playtimeSec + 60 };
    const later = { ...NEW_GAME_PLUS, savedAtSec: NEW_GAME_PLUS.savedAtSec + 3 * HOUR };
    const { io, game } = setup({ "WorldState_0.sav": later, "WorldState_Backup_0_0.sav": reloaded, "WorldState_Backup_0_1.sav": SECOND });
    const episodes = buildEpisodes(await game.loadCharacter(io, "slot-0", "en"));
    expect(episodes.map((e) => e.saves.map((s) => s.file))).toEqual([[fileOf(SECOND)]]);
    expect((await game.readProgress!(io, "slot-0", [fileOf(SECOND)], "en")).get(fileOf(SECOND))!.map((i) => i.id)).toContain("finished");
  });

  it("keeps apart the games started one after the other in a slot", async () => {
    const restarted: SaveFixture = { savedAtSec: T0 + 9 * HOUR, playtimeSec: HOUR, deaths: 1, storyTags: ["Dialogue.Hermit.1stMeet"], places: ["Area_Gate"] };
    const { io, game } = setup({
      "WorldState_0.sav": restarted,
      "WorldState_Backup_0_0.sav": NEW_GAME_PLUS,
      "WorldState_Backup_0_1.sav": SECOND,
    });
    expect((await game.listCharacters(io)).map((c) => [c.id, c.name])).toEqual([
      ["slot-0", "Game 1"],
      ["slot-0-ng1", "Game 1 — New Game+"],
      ["slot-0-game2", "Game 1 (2)"],
    ]);
    const data = await game.loadCharacter(io, "slot-0-game2", "en");
    expect(data.saves.map((s) => [s.file, s.playtimeSec])).toEqual([[fileOf(restarted), HOUR]]);
    // The New Game+ belongs to the first game: this one is not finished.
    const progress = await game.readProgress!(io, "slot-0-game2", [fileOf(restarted)], "en");
    expect(progress.get(fileOf(restarted))!.map((i) => i.id)).not.toContain("finished");
  });

  it("takes a state a little older for a reload, not for another game", async () => {
    const reloaded = { ...SECOND, savedAtSec: SECOND.savedAtSec + 10 * HOUR, playtimeSec: SECOND.playtimeSec - 0.5 * HOUR };
    const { io, game } = setup({ "WorldState_0.sav": reloaded, "WorldState_Backup_0_0.sav": SECOND });
    expect((await game.listCharacters(io)).map((c) => c.id)).toEqual(["slot-0"]);
  });

  it("tells progress with the tags the game took back", async () => {
    const taken: SaveFixture = { ...SECOND, storyTags: ["World.BridgeLowered"] };
    const { io, game } = setup({ "WorldState_0.sav": taken, "WorldState_Backup_0_0.sav": FIRST });
    const progress = await game.readProgress!(io, "slot-0", [fileOf(FIRST), fileOf(taken)], "en");
    expect(progress.get(fileOf(taken))!.map((i) => i.text)).toContain("Defeated The Warden");
  });

  it("makes a copy cut short again, and none of a save replaced meanwhile", async () => {
    const { io, game, put } = setup({ "WorldState_0.sav": SECOND });
    const copy = `${BACKUP}\\slot-0\\${SECOND.savedAtSec}-WorldState_0.sav`;
    io.files.set(copy, saveFile(SECOND).subarray(0, 300));
    // The live file still tells the state its copy does not.
    expect(buildEpisodes(await game.loadCharacter(io, "slot-0", "en")).map((e) => e.isUnreadable)).toEqual([undefined]);
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 1, skipped: 0 });
    expect(io.files.get(copy)).toEqual(saveFile(SECOND));

    io.files.delete(copy);
    // The game writes the next save once this one is listed, before it is read.
    const readBytes = io.readBytes;
    const other = createMortalShell2Module(io, { saveDir: SAVES, gameDir: GAME, backupRoot: BACKUP }, "en");
    io.readBytes = async (path, ...range) => {
      if (path.endsWith("WorldState_0.sav")) put("WorldState_0.sav", NEW_GAME_PLUS);
      return readBytes(path, ...range);
    };
    expect(await other.backup(io, "slot-0")).toMatchObject({ copied: 0, skipped: 1 });
    expect([...io.files.keys()].filter((p) => p.startsWith(BACKUP))).toEqual([]);
  });

  it("makes no copy as the game replaces the save, and both the next time", async () => {
    const { io, game, put } = setup({ "WorldState_0.sav": FIRST });
    const copyFile = io.copyFile;
    // The next save comes between the check and the copy, and the game keeps the one before.
    io.copyFile = async (src, dst, seen) => {
      put("WorldState_0.sav", SECOND);
      put("WorldState_Backup_0_0.sav", FIRST);
      return copyFile(src, dst, seen);
    };
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 0, skipped: 1 });
    io.copyFile = copyFile;
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 2, skipped: 0 });
    for (const save of [FIRST, SECOND]) {
      expect(io.files.get(`${BACKUP}\\slot-0\\${save.savedAtSec}-WorldState_0.sav`)).toEqual(saveFile(save));
    }
  });

  it("leaves a copy in use for the next time, and makes the others", async () => {
    const { io, game } = setup({ "WorldState_0.sav": SECOND, "WorldState_Backup_0_0.sav": FIRST });
    const inUse = `${BACKUP}\\slot-0\\${FIRST.savedAtSec}-WorldState_0.sav`;
    io.files.set(inUse, saveFile(FIRST));
    const { readBytes, copyFile } = io;
    const refuse = (path: string) => {
      if (path === inUse) throw new Error("locked");
    };
    io.readBytes = async (path, ...range) => (refuse(path), readBytes(path, ...range));
    io.copyFile = async (src, dst, seen) => (refuse(dst), copyFile(src, dst, seen));
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 1, skipped: 1 });
  });

  it("reads a copy made again anew, even of the same size and date", async () => {
    const { io, game } = setup({ "WorldState_0.sav": FIRST });
    const copy = `${BACKUP}\\slot-0\\${FIRST.savedAtSec}-WorldState_0.sav`;
    const other = saveFile({ ...FIRST, savedAtSec: FIRST.savedAtSec + 60 });
    expect(other.length).toBe(saveFile(FIRST).length);
    io.files.set(copy, other);
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 1, skipped: 0 });
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 0, skipped: 1 });
    expect(io.files.get(copy)).toEqual(saveFile(FIRST));
  });

  it("goes on when a damaged copy can be read but not replaced, not when none can be made", async () => {
    const { io, game } = setup({ "WorldState_0.sav": SECOND, "WorldState_Backup_0_0.sav": FIRST });
    const copyOf = (save: SaveFixture) => `${BACKUP}\\slot-0\\${save.savedAtSec}-WorldState_0.sav`;
    const copyFile = io.copyFile;
    // Whichever comes first, the other one is copied.
    for (const [locked, other] of [[FIRST, SECOND], [SECOND, FIRST]]) {
      io.files.set(copyOf(locked), saveFile(locked).subarray(0, 300));
      io.files.delete(copyOf(other));
      io.copyFile = async (src, dst, seen) => {
        if (dst === copyOf(locked)) throw new Error("locked");
        return copyFile(src, dst, seen);
      };
      expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 1, skipped: 1 });
      expect(io.files.get(copyOf(other))).toEqual(saveFile(other));
    }
    io.files.delete(copyOf(SECOND));
    await expect(game.backup(io, "slot-0")).rejects.toThrow("locked");
  });

  describe("with a copy it cannot read", () => {
    const THIRD: SaveFixture = { ...SECOND, savedAtSec: SECOND.savedAtSec + HOUR, playtimeSec: SECOND.playtimeSec + HOUR };
    const copyOf = (save: SaveFixture) => `${BACKUP}\\slot-0\\${save.savedAtSec}-WorldState_0.sav`;
    const withCopies = () => {
      const all = setup({ "WorldState_0.sav": THIRD });
      for (const save of [FIRST, SECOND]) all.io.files.set(copyOf(save), saveFile(save));
      return all;
    };

    it("keeps the place of a damaged one, whose episode waits", async () => {
      const { io, game } = withCopies();
      io.files.set(copyOf(FIRST), saveFile(FIRST).subarray(0, 300));
      const data = await game.loadCharacter(io, "slot-0", "en");
      expect(data.saves.map((s) => s.file)).toEqual([FIRST, SECOND, THIRD].map((s) => fileOf(s)));
      // Its hours are estimated: neither its episode nor the next one has a known duration.
      expect(data.saves.map((s) => s.isPlaytimeEstimated)).toEqual([true, undefined, undefined]);
      expect(buildEpisodes(data).map(episodePlaytimeSec)).toEqual([undefined, undefined]);
      expect(buildEpisodes(data).map((e) => [e.id, e.isUnreadable])).toEqual([
        [fileOf(FIRST), true],
        [fileOf(SECOND), true],
      ]);
      expect([...(await game.readProgress!(io, "slot-0", data.saves.map((s) => s.file), "en")).keys()]).toEqual([fileOf(SECOND), fileOf(THIRD)]);
    });

    it("leaves the whole session waiting while a file cannot be read, without cutting it in two", async () => {
      const { io, game } = withCopies();
      const readBytes = io.readBytes;
      io.readBytes = async (path, ...range) => {
        if (path === copyOf(SECOND)) throw new Error("locked");
        return readBytes(path, ...range);
      };
      const data = await game.loadCharacter(io, "slot-0", "en");
      expect(buildEpisodes(data).map((e) => [e.id, e.saves.length, e.isUnreadable ?? false])).toEqual([
        [fileOf(FIRST), 1, false],
        [fileOf(SECOND), 2, true],
      ]);
      io.readBytes = readBytes;
      expect(buildEpisodes(await game.loadCharacter(io, "slot-0", "en")).some((e) => e.isUnreadable)).toBe(false);
    });

    it("leaves a New Game+ waiting while the end of the run before cannot be read", async () => {
      const { io, game } = setup({ "WorldState_0.sav": NEW_GAME_PLUS });
      io.files.set(copyOf(SECOND), saveFile(SECOND));
      const readBytes = io.readBytes;
      io.readBytes = async (path, ...range) => {
        if (path === copyOf(SECOND)) throw new Error("locked");
        return readBytes(path, ...range);
      };
      const episodes = buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en"));
      expect(episodes.map((e) => [e.isUnreadable, episodePlaytimeSec(e)])).toEqual([[true, undefined]]);
    });

    it("leaves a New Game+ begun twice waiting while the first copy of the second time cannot be read", async () => {
      const again = (hours: number, sec: number) => ({ ...NEW_GAME_PLUS, savedAtSec: SECOND.savedAtSec + hours * HOUR, playtimeSec: SECOND.playtimeSec + sec });
      const givenUp = { ...NEW_GAME_PLUS, savedAtSec: FIRST.savedAtSec + HOUR, playtimeSec: FIRST.playtimeSec + 600 };
      const locked = again(1, 360);
      const { io, game } = setup({ "WorldState_0.sav": again(5, 2 * HOUR), "WorldState_Backup_0_0.sav": givenUp });
      const lockedCopy = `${BACKUP}\\slot-0-ng1\\${locked.savedAtSec}-WorldState_0.sav`;
      for (const save of [FIRST, SECOND]) io.files.set(copyOf(save), saveFile(save));
      io.files.set(lockedCopy, saveFile(locked));
      const waiting = async () => buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en")).map((e) => e.isUnreadable ?? false);
      const readBytes = io.readBytes;
      io.readBytes = async (path, ...range) => {
        if (path === lockedCopy) throw new Error("locked");
        return readBytes(path, ...range);
      };
      expect(await waiting()).toEqual([true, true, true]);
      io.readBytes = readBytes;
      expect(await waiting()).toEqual([false, false, false]);
    });

    it("does not wait for a copy of the run before made once the New Game+ was given up", async () => {
      const goneBack = (sec: number) => ({ ...SECOND, savedAtSec: NEW_GAME_PLUS.savedAtSec + sec, playtimeSec: SECOND.playtimeSec + sec });
      const locked = goneBack(600);
      const laterSaves: Record<string, SaveFixture>[] = [{ "WorldState_0.sav": goneBack(1200) }, {}];
      for (const later of laterSaves) {
        const { io, game } = setup({ ...later, "WorldState_Backup_0_0.sav": NEW_GAME_PLUS });
        for (const save of [SECOND, locked]) io.files.set(copyOf(save), saveFile(save));
        const readBytes = io.readBytes;
        io.readBytes = async (path, ...range) => {
          if (path === copyOf(locked)) throw new Error("locked");
          return readBytes(path, ...range);
        };
        const [episode, ...others] = buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en"));
        expect(others).toEqual([]);
        expect([episode.isUnreadable, episodePlaytimeSec(episode)]).toEqual([undefined, NEW_GAME_PLUS.playtimeSec - SECOND.playtimeSec]);
      }
    });

    it("leaves it waiting too when that copy is not the last one, which the player gave up", async () => {
      const { io, game } = setup({ "WorldState_0.sav": NEW_GAME_PLUS });
      const older = { ...SECOND, savedAtSec: SECOND.savedAtSec - 120, deaths: 4 };
      const locked = { ...SECOND, savedAtSec: SECOND.savedAtSec - 60, playtimeSec: SECOND.playtimeSec + 360 };
      const givenUp = { ...SECOND, playtimeSec: NEW_GAME_PLUS.playtimeSec + HOUR };
      for (const save of [older, locked, givenUp]) io.files.set(copyOf(save), saveFile(save));
      const readBytes = io.readBytes;
      io.readBytes = async (path, ...range) => {
        if (path === copyOf(locked)) throw new Error("locked");
        return readBytes(path, ...range);
      };
      expect(buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en")).map((e) => e.isUnreadable)).toEqual([true]);
      io.readBytes = readBytes;
      const [episode] = buildEpisodes(await game.loadCharacter(io, "slot-0-ng1", "en"));
      expect([episode.isUnreadable, episodePlaytimeSec(episode)]).toEqual([undefined, NEW_GAME_PLUS.playtimeSec - locked.playtimeSec]);
    });
  });

  it("reads the archives again once the game was updated", async () => {
    const { io, game, mtimes } = setup({ "WorldState_0.sav": FIRST });
    const texts = async () => formatTranscript(buildEpisodes(await game.loadCharacter(io, "slot-0", "en"))[0].entries);
    expect(await texts()).toContain("Leave me.");
    const updated = { ...ASSETS, [`${CONTENT}/Dialogue/Dialogues/Hermit/Dlg_Hermit_Greeting.uasset`]: dialogueAsset("Dlg_Hermit_Greeting", [{ ...HERMIT[0], line: "Stay." }, {}]) };
    for (const [path, bytes] of Object.entries(gameFiles(PAKS, updated, TEXTS))) io.files.set(path, bytes);
    mtimes.set("pakchunk0-Windows.utoc", 1);
    expect(await texts()).toContain("Stay.");
  });

  it("marks the saves unreadable when the archives cannot be read", async () => {
    const { io, game } = setup({ "WorldState_0.sav": FIRST });
    delete (io as { decompressOodle?: unknown }).decompressOodle;
    const data = await game.loadCharacter(io, "slot-0", "en");
    expect(data.historyBySave.size).toBe(0);
    // So that no episode is written without its conversations.
    expect(buildEpisodes(data).map((e) => e.isUnreadable)).toEqual([true]);
    await expect(game.readProgress!(io, "slot-0", [fileOf(FIRST)], "en")).rejects.toThrow(/Oodle/);
  });

  it("marks as unreadable only the saves with a tag of a dialogue it cannot read", async () => {
    const broken = worldAsset([["Dialogue.GateGuard.GiftGiven", "Unused"]]);
    const saves = { "WorldState_0.sav": SECOND, "WorldState_Backup_0_0.sav": FIRST };
    const { io, game } = setup(saves, { ...ASSETS, [BROKEN_DIALOGUE]: broken });
    const episodes = buildEpisodes(await game.loadCharacter(io, "slot-0", "en"));
    expect(episodes.map((e) => e.isUnreadable ?? false)).toEqual([false, true]);
    // Still in doubt once the game took the tag back: the line was told with an earlier save.
    const later = { ...SECOND, savedAtSec: SECOND.savedAtSec + 5 * HOUR, playtimeSec: SECOND.playtimeSec + HOUR, storyTags: FIRST.storyTags };
    const { io: laterIo, game: laterGame } = setup({ ...saves, "WorldState_0.sav": later, "WorldState_Backup_0_1.sav": SECOND }, { ...ASSETS, [BROKEN_DIALOGUE]: broken });
    expect((await laterGame.loadCharacter(laterIo, "slot-0", "en")).saves.map((s) => s.isDialogueUnreadable ?? false)).toEqual([false, true, true]);
  });

  it("leaves out a save it cannot read, and refuses an unknown partie", async () => {
    const { io, game } = setup({ "WorldState_0.sav": FIRST });
    io.files.set(`${SAVES}\\WorldState_1.sav`, new TextEncoder().encode("half written"));
    expect((await game.listCharacters(io)).map((c) => c.id)).toEqual(["slot-0"]);
    await expect(game.loadCharacter(io, "slot-1")).rejects.toMatchObject({ info: { code: "noSaves" } });
  });
});

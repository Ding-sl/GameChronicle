import { describe, expect, it, vi } from "vitest";
import { loadView } from "../src/core/chronicle";
import { createStarfieldModule } from "../src/core/games/starfield";
import type { Io } from "../src/core/io";
import type { Language } from "../src/core/language";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";
import {
  BACKUPS, base, DATA, F, GAME, gameFiles, ID, line, listed, place, player, quest, save, SAVES, saveName, starfieldEsm, type SaveFixture,
} from "./starfieldFixtures";

const S1 = saveName("Save1", 60, "20260101100000");
const S2 = saveName("Save2", 90, "20260101103000");
const S3 = saveName("Save3", 150, "20260102100000", { level: 5 });
const path = (name: string) => `${SAVES}\\${name}.sfs`;

/** Said by the first save, the second and the third: each one keeps what was said before. */
const SAID1 = [F.greeting, F.askWay, F.way, F.passerBy, F.bark];
const SAID2 = [...SAID1, F.guardLine, F.price, F.askPrice, F.innOrder, F.innReply];
const SAID3 = [...SAID2, F.farewell];
const lines = (ids: number[]) => ids.map((id) => line(base(id)));

const relay = (stages: number[], objectives: [number, number][], flags = 1) =>
  quest({ ref: base(F.relay), flags, stages, objectives, rank: 1, roles: [[2, base(F.station)], [4, 0x800001]] });

const first: SaveFixture = {
  changes: [
    ...lines(SAID1),
    relay([10], [[10, 1]]),
    player([base(F.piloting), base(F.empath), base(F.soldier), base(F.magazine)]),
    place(base(F.station), 10),
    place(base(F.ship), 11),
  ],
  statistics: { "People Killed": 2 },
};
const second: SaveFixture = { ...first, changes: [...first.changes!, ...lines(SAID2.slice(SAID1.length))] };
const third: SaveFixture = {
  level: 5,
  location: "Kreet\u00a0II - Fjell Harbour",
  changes: [
    ...lines(SAID3),
    relay([10, 15, 20, 30, 40], [[10, 3], [20, 1]]),
    quest({ ref: base(F.activity), objectives: [[10, 3], [20, 1]], rank: 2 }),
    quest({ ref: base(F.contract), objectives: [[10, 1]], rank: 3, roles: [[1, 0x800002, base(F.ulf)], [2, base(F.station)]] }),
    quest({ ref: base(F.tutorial), objectives: [[10, 3]], rank: 4 }),
    player([base(F.piloting), base(F.empath), base(F.soldier)]),
    place(base(F.station), 10),
    place(base(F.stationHall), 50),
    place(base(F.orbit), 51),
  ],
  statistics: { "People Killed": 5, "Ships Destroyed": 1, "Times Shot": 9 },
};

const saves = () => ({ [path(S1)]: save(first), [path(S2)]: save(second), [path(S3)]: save(third) });

function setUp(files: Record<string, Uint8Array> = { ...saves(), ...gameFiles() }) {
  const io = filesIo(files);
  return { io, game: createStarfieldModule(io, { gameDir: GAME }) };
}

/** The same files, some of which cannot be read. */
const without = (io: Io, isLocked: (path: string) => boolean): Io => ({
  ...io,
  readBytes: async (file, ...range) => {
    if (isLocked(file)) throw new Error("locked");
    return io.readBytes(file, ...range);
  },
});

const episodesOf = async (io: Io, language: Language = "en") =>
  (await loadView(io, createStarfieldModule(io, { gameDir: GAME }), ID, language)).episodes;
const hashes = async (io: Io, language: Language = "en") => (await episodesOf(io, language)).map((e) => (e.isUnreadable ? "unreadable" : e.sourceHash));

vi.spyOn(console, "warn").mockImplementation(() => undefined);

describe("Starfield", () => {
  it("makes one partie per character, the last played first", async () => {
    const other = saveName("Exitsave0", 5, "20260301100000", { id: "FFFF0001", level: 1 });
    const { io, game } = setUp({ ...saves(), [path(other)]: save({ location: "Vectera - Vectera" }), ...gameFiles() });
    expect(await game.detect(io)).toBe(true);
    expect(await game.listCharacters(io)).toEqual([
      { id: "FFFF0001", name: "Brynja", level: 1, location: "Vectera", lastPlayedMs: Date.UTC(2026, 2, 1, 10), saveCount: 1 },
      { id: ID, name: "Brynja", level: 5, location: "Kreet II - Fjell Harbour", lastPlayedMs: Date.UTC(2026, 0, 2, 10), saveCount: 3 },
    ]);
  });

  it("copies each save once, and makes again a copy cut short", async () => {
    const { io, game } = setUp();
    const backupDir = `${BACKUPS}\\Brynja_${ID}`;
    expect(await game.backup(io, ID)).toEqual({ copied: 3, skipped: 0, backupDir });
    expect(await game.backup(io, ID)).toMatchObject({ copied: 0, skipped: 3 });
    expect(await game.backupFolders(io)).toEqual([backupDir]);
    const before = await hashes(io);
    // The game deletes its old saves: the copies stand for them.
    io.files.delete(path(S1));
    expect(await hashes(io)).toEqual(before);
    io.files.set(`${backupDir}\\${S2}.sfs`, new Uint8Array(3));
    expect(await hashes(io)).toEqual(before);
    replaceAsCopied(io, `${S2}.sfs`);
    expect(await game.backup(io, ID)).toMatchObject({ copied: 0, skipped: 2 });
    expect(await game.backup(io, ID)).toMatchObject({ copied: 1, skipped: 1 });
  });

  it("tells the scenes with a named character, choices with their replies, not the crowd nor the barks", async () => {
    const { io, game } = setUp();
    const { historyBySave } = await game.loadCharacter(io, ID, "en");
    expect(historyBySave.get(S1)).toEqual([
      {
        key: `starfield.esm|${F.relayScene.toString(16)}/starfield.esm|${F.greeting.toString(16)}`,
        gameTime: 0,
        gameDateLabel: "",
        speaker: "Ulf",
        lines: [
          { isPlayer: false, text: "You made it.", hint: "quest: The Lost Relay" },
          { isPlayer: true, text: "Which way?" },
          { isPlayer: false, text: "North." },
        ],
      },
    ]);
    const later = historyBySave.get(S3)!;
    expect(later.map((e) => [e.speaker, e.lines.map((l) => l.text)])).toEqual([
      ["Ulf", ["You made it.", "Which way?", "North."]],
      ["Ulf & Guard", ["What do I earn?", "Ulf: Enough.", "Guard: Move along."]],
      ["Sigrid", ["A coffee.", "Here."]],
      ["Sigrid", ["Safe travels."]],
    ]);
    // Not the internal name of a quest outside the journal.
    expect(later[2].lines[0].hint).toBeUndefined();
  });

  it("keeps the player's answers in a quest even to someone whose name is not found", async () => {
    const answered = { ...first, changes: lines([F.unnamed, F.unnamedReply]) };
    const { io, game } = setUp({ [path(S1)]: save(answered), ...gameFiles() });
    const { historyBySave } = await game.loadCharacter(io, ID, "en");
    expect(historyBySave.get(S1)).toMatchObject([{ speakerId: "Boss", lines: [{ isPlayer: true, text: "Who are you?" }, { text: "Your boss." }] }]);
  });

  it("gives the texts in the writing language, in English where there is none, with the same hashes", async () => {
    const { io, game } = setUp();
    const fr = (await game.loadCharacter(io, ID, "fr")).historyBySave.get(S3)!;
    expect(fr[1].lines.map((l) => l.text)).toEqual(["Combien ?", "Ulf: Enough.", "Garde: Move along."]);
    expect(await hashes(io, "fr")).toEqual(await hashes(io, "en"));
    expect(await hashes(io, "ru")).toEqual(await hashes(io, "en"));
  });

  it("tells the journal, the hero, the places and the counters, what is repeated in one line", async () => {
    const { io, game } = setUp();
    const progress = await game.readProgress!(io, ID, [S2, S3], "en");
    expect(progress.get(S2)).toEqual([
      { id: "background:starfield.esm|302", text: "Background of the hero: Soldier" },
      { id: "trait:starfield.esm|301", text: "Trait of the hero: Empath" },
      { id: "skill:starfield.esm|300", text: "Skill learned: Piloting" },
      { id: "log:starfield.esm|500/10", text: 'Journal entry, quest "The Lost Relay"', detail: "I must find Fjell Station." },
      { id: "place:starfield.esm|200", text: "Place entered for the first time: Fjell Station" },
      { id: "counters:0/0/0/0/0/0>2/0/0/0/0/0", text: "Counted by the game during the session: people killed 2" },
    ]);
    const before = new Set(progress.get(S2)!.map((i) => i.id));
    // Two stages with the same entry count once; those with several entries are left out.
    expect(progress.get(S3)!.filter((i) => !before.has(i.id))).toEqual([
      { id: "log:starfield.esm|500/40", text: 'Journal entry, quest "The Lost Relay"', detail: "The relay is mine." },
      { id: "activity:starfield.esm|700/10", text: "Activity done: Talk to the barkeeper" },
      { id: "place:starfield.esm|203", text: "Place entered for the first time: Fjell Orbit" },
      { id: "counters:2/0/0/0/0/0>5/0/1/0/0/0", text: "Counted by the game during the session: people killed 3, ships destroyed 1" },
    ]);
    const quests = (await game.readJournals!(io, ID, [S3], "fr")).get(S3);
    expect(quests).toEqual([
      { id: "starfield.esm|500", name: "Le Relais perdu", status: "active", objectives: ["Report to …"], language: "fr" },
      { id: "activities", name: "Activités", status: "active", objectives: ["Visit the mine"], language: "fr" },
      { id: "contracts", name: "Contrats en cours", status: "active", objectives: ["Kill Ulf on Station Fjell"], language: "fr" },
    ]);
  });

  it("says which quests are completed, and which failed", async () => {
    const done = { ...first, changes: [relay([40], [[10, 3]], 2)] };
    const failed = { ...first, changes: [relay([10], [[10, 5]])] };
    const { io, game } = setUp({ [path(S1)]: save(failed), [path(S3)]: save(done), ...gameFiles() });
    const journals = await game.readJournals!(io, ID, [S1, S3], "en");
    expect(journals.get(S1)).toMatchObject([{ status: "ended", objectives: [] }]);
    expect(journals.get(S3)).toMatchObject([{ status: "completed", objectives: [] }]);
  });

  it("drops an abandoned branch when an older save is loaded", async () => {
    const reloaded = saveName("Save4", 70, "20260103100000");
    const { io } = setUp({ ...saves(), [path(reloaded)]: save(first), ...gameFiles() });
    const episodes = await episodesOf(io);
    expect(episodes.map((e) => e.saves.map((s) => s.file))).toEqual([[S1], [reloaded]]);
    expect(episodes[1].entries).toEqual([]);
  });
});

describe("Starfield after the Unity", () => {
  const U1 = saveName("Save5", 20, "20260110100000", { universe: 1, level: 5 });
  const U2 = saveName("Save6", 80, "20260111100000", { universe: 1, level: 6 });

  it("goes on with the same playthrough when the story starts over, and tells again what is played again", async () => {
    const { io } = setUp();
    const before = await hashes(io);
    io.files.set(path(U1), save({ ...first, changes: [...lines([F.greeting]), relay([10], [[10, 1]])] }));
    io.files.set(path(U2), save(second));
    const episodes = await episodesOf(io);
    expect(episodes.map((e) => e.sourceHash).slice(0, before.length)).toEqual(before);
    const [passage, next] = episodes.slice(before.length);
    expect(passage.entries.map((e) => e.key)).toEqual([expect.stringMatching(/^universe1\//)]);
    expect(passage.progressNew!.map((i) => i.id)).toEqual(expect.arrayContaining(["universe:1", "universe1/log:starfield.esm|500/10"]));
    expect(next.entries.flatMap((e) => e.lines.map((l) => l.text))).toContain("Which way?");
    // The hours of the new universe come after those of the first.
    expect(passage.playtimeEndSec).toBe((150 + 20) * 60);
    expect(next.playtimeEndSec).toBe((150 + 80) * 60);
  });

  it("tells nothing twice when the lines and the quests are carried over", async () => {
    const { io } = setUp();
    const before = await hashes(io);
    io.files.set(path(U1), save({ ...third, changes: [...third.changes!, ...lines([F.unnamed])] }));
    const episodes = await episodesOf(io);
    expect(episodes.map((e) => e.sourceHash).slice(0, before.length)).toEqual(before);
    const passage = episodes[before.length];
    expect(passage.entries.flatMap((e) => e.lines.map((l) => l.text))).toEqual(["Who are you?"]);
    expect(passage.progressNew!.map((i) => i.id)).toEqual(["universe:1"]);
  });
});

describe("what cannot be read of Starfield", () => {
  it("leaves alone the episodes of a save the game holds, and tells them once it can", async () => {
    const whole = await hashes(setUp().io);
    const { io } = setUp();
    expect(await hashes(without(io, (p) => p.includes(S3)))).toEqual([whole[0], "unreadable"]);
    expect(await hashes(io)).toEqual(whole);
    const other = setUp().io;
    // Any save of a session may order its dialogue.
    expect(await hashes(without(other, (p) => p.includes(S1)))).toEqual(["unreadable", "unreadable"]);
    expect(await hashes(other)).toEqual(whole);
  });

  it("does without a damaged save in the middle of a session", async () => {
    const { io } = setUp();
    io.files.set(path(S1), save(first).subarray(0, 200));
    const [episode, next] = await episodesOf(io);
    expect([episode.isUnreadable, next.isUnreadable]).toEqual([undefined, undefined]);
    expect(episode.entries.flatMap((e) => e.lines)).toHaveLength(8);
  });

  it("writes nothing without the game's files, nor when one of them cannot be read", async () => {
    const { io } = setUp(saves());
    expect(await hashes(io)).toEqual(["unreadable", "unreadable"]);
    const whole = setUp().io;
    expect(await hashes(without(whole, (p) => p.endsWith(".ba2")))).toEqual(["unreadable", "unreadable"]);
    // A failure is not kept.
    expect(await hashes(whole)).not.toContain("unreadable");
  });

  it("needs neither the game nor a mod once their texts are known", async () => {
    const modded: SaveFixture = { ...third, medium: ["Fjell.esm", "Gone.esm"], formIds: [0xfd000030, 0xfd010001], changes: [...third.changes!, line(listed(1)), line(listed(2))] };
    const { io } = setUp({ ...saves(), [path(S3)]: save(modded), ...gameFiles() });
    const known = await hashes(io);
    expect((await episodesOf(io))[1].entries.flatMap((e) => e.lines.map((l) => l.text))).toContain("Come with me.");
    io.files.delete(`${DATA}\\Fjell.esm`);
    expect(await hashes(io)).toEqual(known);
    for (const file of Object.keys(gameFiles())) io.files.delete(file);
    expect(await hashes(io)).toEqual(known);
  });

  it("reads again the files a game update replaced", async () => {
    const { io, game } = setUp();
    await game.loadCharacter(io, ID, "en");
    const { esm, archive } = starfieldEsm();
    const renamed = Buffer.from(archive).toString("latin1").replaceAll("You made it.", "You did it!!");
    io.files.set(`${DATA}\\Starfield.esm`, esm);
    io.files.set(`${DATA}\\Starfield - Localization.ba2`, Uint8Array.from(Buffer.from(renamed, "latin1")));
    const listDir = io.listDir.bind(io);
    io.listDir = async (dir) => (await listDir(dir)).map((e) => (e.name.endsWith(".ba2") ? { ...e, mtimeMs: 5 } : e));
    const { historyBySave } = await game.loadCharacter(io, ID, "en");
    expect(historyBySave.get(S1)![0].lines[0].text).toBe("You did it!!");
    // A line the update took away was said all the same.
    const known = await hashes(io);
    const without = Buffer.from(archive).toString("latin1").replaceAll("You made it.", "\0".repeat(12));
    io.files.set(`${DATA}\\Starfield - Localization.ba2`, Uint8Array.from([...Buffer.from(without, "latin1"), 0]));
    expect(await hashes(io)).toEqual(known);
  });
});

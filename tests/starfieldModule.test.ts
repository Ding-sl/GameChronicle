import { describe, expect, it, vi } from "vitest";
import { loadView } from "../src/core/chronicle";
import { createStarfieldModule } from "../src/core/games/starfield";
import { GameTexts } from "../src/core/games/starfield/gameTexts";
import type { Io } from "../src/core/io";
import type { Language } from "../src/core/language";
import { withWarnings, type Warning } from "../src/core/warnings";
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

  it("tells whole, once the player answers, a conversation begun before", async () => {
    const begun = { ...first, changes: lines([F.greeting, F.innReply]) };
    const answered = { ...third, changes: lines([F.greeting, F.innReply, F.innOrder]) };
    const { io, game } = setUp({ [path(S1)]: save(begun), ...gameFiles() });
    const [before] = await hashes(io);
    io.files.set(path(S3), save(answered));
    const { historyBySave } = await game.loadCharacter(io, ID, "en");
    expect(historyBySave.get(S1)!.map((e) => e.speaker)).toEqual(["Ulf"]);
    expect(historyBySave.get(S3)!.map((e) => [e.speaker, e.lines.map((l) => l.text)])).toEqual([
      ["Ulf", ["You made it."]],
      ["Sigrid", ["A coffee.", "Here."]],
    ]);
    // It is told where the answer comes: the episode before does not change.
    const episodes = await episodesOf(io);
    expect(episodes[0].sourceHash).toBe(before);
    expect(episodes[1].entries.map((e) => e.speaker)).toEqual(["Sigrid"]);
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
    const stopped = { ...first, changes: [relay([10], [[10, 1]], 0)] };
    const { io, game } = setUp({ [path(S1)]: save(failed), [path(S2)]: save(stopped), [path(S3)]: save(done), ...gameFiles() });
    const journals = await game.readJournals!(io, ID, [S1, S2, S3], "en");
    expect(journals.get(S2)).toMatchObject([{ status: "ended", objectives: [] }]);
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

  /** The passage, its session's last save, where all was played again, and another session. */
  const again = saveName("Save6", 50, "20260110103000", { universe: 1, level: 6 });
  const later = saveName("Save7", 110, "20260111100000", { universe: 1, level: 6 });
  function replay(io: ReturnType<typeof setUp>["io"]) {
    io.files.set(path(U1), save({ ...first, changes: [...lines([F.greeting]), relay([10], [[10, 1]])], statistics: { "People Killed": 6 } }));
    io.files.set(path(again), save({ ...third, statistics: { "People Killed": 8, "Ships Destroyed": 1 } }));
    io.files.set(path(later), save({ ...third, changes: [...third.changes!, ...lines([F.unnamed])] }));
  }

  it("counts the hours again when the Unity is gone through again from an older save", async () => {
    const at = (n: number, minutes: number, day: string, universe: number) => saveName(`Save${n}`, minutes, `202601${day}100000`, { universe });
    const names = [at(1, 200, "01", 0), at(2, 10, "02", 1), at(3, 150, "03", 0), at(4, 20, "04", 1), at(5, 30, "05", 1), at(6, 5, "06", 2)];
    const { io, game } = setUp({ ...Object.fromEntries(names.map((name) => [path(name), save(first)])), ...gameFiles() });
    const { saves: found } = await game.loadCharacter(io, ID, "en");
    expect(found.map((s) => s.playtimeSec! / 60)).toEqual([200, 210, 150, 170, 180, 185]);
    expect((await episodesOf(io)).map((e) => e.saves[0].file)).toEqual(names.slice(2));
  });

  it("sees that the story started over even when all was played again by the end of the session", async () => {
    const { io } = setUp();
    const before = await hashes(io);
    replay(io);
    const episodes = await episodesOf(io);
    expect(episodes.map((e) => e.sourceHash).slice(0, before.length)).toEqual(before);
    const [passage, next] = episodes.slice(before.length);
    expect(passage.saves.map((s) => s.file)).toEqual([U1, again]);
    expect(passage.progressNew!.map((i) => i.id)).toEqual([
      "universe:1",
      "universe1/log:starfield.esm|500/10",
      "universe1/log:starfield.esm|500/40",
      "universe1/activity:starfield.esm|700/10",
      "counters:5/0/1/0/0/0>8/0/1/0/0/0",
    ]);
    // Counted between the ends of the sessions, not from the first save of the universe.
    expect(passage.progressNew!.at(-1)!.text).toBe("Counted by the game during the session: people killed 3");
    expect(next.progressNew!.filter((i) => /log:/.test(i.id))).toEqual([]);
  });

  it("tells nothing of a new universe before the saves around the passage can be read", async () => {
    const { io } = setUp();
    const before = await hashes(io);
    replay(io);
    const whole = await hashes(io);
    const fresh = setUp().io;
    replay(fresh);
    expect(await hashes(without(fresh, (p) => p.includes(U1)))).toEqual([...before, "unreadable", "unreadable"]);
    expect(await hashes(fresh)).toEqual(whole);
    const other = setUp().io;
    replay(other);
    expect(await hashes(without(other, (p) => p.includes(S3)))).toEqual([before[0], "unreadable", "unreadable", "unreadable"]);
    expect(await hashes(other)).toEqual(whole);
  });

  it("looks at the next save when the first one of a universe is damaged", async () => {
    const { io } = setUp();
    const before = await hashes(io);
    io.files.set(path(U1), save(first).subarray(0, 200));
    io.files.set(path(again), save({ ...first, changes: [...lines([F.greeting]), relay([10], [[10, 1]])] }));
    const episodes = await episodesOf(io);
    expect(episodes.map((e) => e.sourceHash).slice(0, before.length)).toEqual(before);
    expect(episodes[before.length].progressNew!.map((i) => i.id)).toContain("universe1/log:starfield.esm|500/10");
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

  /** Texts of the game changed by an update. */
  const update = (io: ReturnType<typeof setUp>["io"], changed: Record<string, string>) => {
    for (const [file, bytes] of Object.entries(gameFiles((s) => changed[s] ?? s))) io.files.set(file, bytes);
  };

  it("keeps what it knew when the game goes after an update read in part", async () => {
    const { io, game } = setUp();
    const known = await hashes(io);
    update(io, { Piloting: "Flying ships" });
    await game.loadCharacter(io, ID, "en");
    for (const file of Object.keys(gameFiles())) io.files.delete(file);
    expect(await hashes(io)).toEqual(known);
    // The rest is read from the update once the game is back.
    update(io, { Piloting: "Flying ships" });
    expect(await hashes(io)).toEqual(known);
    const progress = await game.readProgress!(io, ID, [S3], "en");
    expect(progress.get(S3)).toContainEqual({ id: "skill:starfield.esm|300", text: "Skill learned: Flying ships" });
  });

  it("keeps the journal entries, objectives and names a game update took away", async () => {
    const { io, game } = setUp();
    const known = await hashes(io);
    update(io, {
      "The relay is <b>mine</b>.": "", "I must find <Alias=Target>.": "", "Talk to the barkeeper": "", "The Lost Relay": "", Ulf: "", "Fjell Station": "",
      "Ulf lied to me.": "Ulf lied to us all.",
    });
    expect(await hashes(io)).toEqual(known);
    const progress = await game.readProgress!(io, ID, [S3], "en");
    expect(progress.get(S3)).toContainEqual({ id: "log:starfield.esm|500/40", text: 'Journal entry, quest "The Lost Relay"', detail: "The relay is mine." });
  });

  it("keeps the id of an entry two stages lead to, when an update leaves it to the second one", async () => {
    const { io, game } = setUp();
    const shared = { ...third, changes: [relay([15], [[10, 1]])] };
    io.files.set(path(S3), save(shared));
    const logs = async () => (await game.readProgress!(io, ID, [S3], "en")).get(S3)!.filter((i) => i.id.startsWith("log:"));
    const known = await logs();
    expect(known.map((i) => i.id)).toEqual(["log:starfield.esm|500/10"]);
    let seen = 0;
    const files = gameFiles((s) => (s === "I must find <Alias=Target>." && seen++ % 2 === 0 ? "" : s));
    for (const [file, bytes] of Object.entries(files)) io.files.set(file, bytes);
    expect(await logs()).toEqual(known);
  });

  const withMod = (): Record<string, Uint8Array> => ({
    ...saves(),
    [path(S3)]: save({ ...third, medium: ["Fjell.esm"], formIds: [0xfd000030], changes: [...third.changes!, line(listed(1))] }),
    ...gameFiles(),
  });
  const said = async (io: Io, language: Language) => (await episodesOf(io, language)).flatMap((e) => e.entries.flatMap((x) => x.lines.map((l) => l.text)));

  it("keeps what a mod gone since said when the writing language changes", async () => {
    const { io } = setUp(withMod());
    const known = await hashes(io, "en");
    io.files.delete(`${DATA}\\Fjell.esm`);
    expect(await hashes(io, "fr")).toEqual(known);
    expect(await said(io, "fr")).toEqual(expect.arrayContaining(["Come with me.", "Te voilà."]));
    // Nor does it need the game, in a language never used before.
    for (const file of Object.keys(gameFiles())) io.files.delete(file);
    expect(await hashes(io, "es")).toEqual(known);
    expect(await hashes(io, "fr")).toEqual(known);
    // Once they are back, the texts are those of the language.
    for (const [file, bytes] of Object.entries(gameFiles())) io.files.set(file, bytes);
    expect(await hashes(io, "fr")).toEqual(known);
    expect(await said(io, "fr")).toEqual(expect.arrayContaining(["Come with me.", "Te voilà."]));
  });

  it("keeps what an update took away, under the same ids, when the writing language changes", async () => {
    const { io, game } = setUp();
    io.files.set(path(S3), save({ ...third, changes: [...lines(SAID3), relay([15, 40], [[10, 1]])] }));
    const known = await hashes(io, "en");
    let seen = 0;
    const files = gameFiles((s) => (s === "The relay is <b>mine</b>." || s === "You made it." || (s === "I must find <Alias=Target>." && seen++ % 2 === 0) ? "" : s));
    for (const [file, bytes] of Object.entries(files)) io.files.set(file, bytes);
    expect(await hashes(io, "fr")).toEqual(known);
    expect(await hashes(io, "en")).toEqual(known);
    const logs = (await game.readProgress!(io, ID, [S3], "fr")).get(S3)!.filter((i) => i.id.startsWith("log:"));
    expect(logs.map((i) => i.detail)).toEqual(["Je dois trouver Station Fjell.", "The relay is mine."]);
  });

  it("goes on from the caches made before the languages shared what they know", async () => {
    const { io } = setUp(withMod());
    const known = await hashes(io, "en");
    const shared = "A:\\cache\\starfield-forms.json";
    for (const file of [...io.files.keys()]) if (file === shared || file === `${DATA}\\Fjell.esm`) io.files.delete(file);
    expect(await hashes(io, "fr")).toEqual(known);
    io.files.set(shared, new Uint8Array(5));
    expect(await hashes(io, "fr")).toEqual(known);
    expect(await hashes(io, "en")).toEqual(known);
  });

  it("looks up a great many lines already known at once", async () => {
    const count = 200_000;
    const known = Object.fromEntries(Array.from({ length: count }, (_, i) => [i.toString(16), null]));
    const plugins = { "starfield.esm": { signature: "", lines: known, quests: {}, names: {}, perks: {} } };
    const io = filesIo({ "A:\\cache\\starfield-texts-en.json": JSON.stringify({ version: 1, plugins, removed: [] }) });
    const texts = await GameTexts.open(io, null, "en");
    const start = performance.now();
    await texts.find("lines", Object.keys(known).map((id) => `starfield.esm|${id}`));
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("no longer takes for removed a mod installed again", async () => {
    const { io } = setUp(withMod());
    const mod = `${DATA}\\Fjell.esm`;
    const fjell = io.files.get(mod)!;
    io.files.delete(mod);
    expect(await hashes(io)).not.toContain("unreadable");
    io.files.set(mod, fjell);
    expect(await said(io, "en")).toContain("Come with me.");
    for (const file of Object.keys(gameFiles())) io.files.delete(file);
    const later = saveName("Save4", 180, "20260103100000", { level: 5 });
    io.files.set(path(later), save({ ...third, medium: ["Fjell.esm"], formIds: [0xfd000030, 0xfd000031], changes: [...third.changes!, line(listed(1)), line(listed(2))] }));
    expect((await hashes(io)).at(-1)).toBe("unreadable");
  });

  it.each([
    ["Starfield quests read in part: the order of the conversations may be wrong", quest({ ref: base(0x500), objectives: [[10, 1]], rank: 5, extra: [1] })],
    ["Starfield places read in part", place(base(F.ship), 12, 10, [9])],
  ])("warns each time, not only the first: %s", async (message, change) => {
    const { io, game } = setUp({ ...saves(), [path(S3)]: save({ ...third, changes: [...third.changes!, change] }), ...gameFiles() });
    for (const _time of ["from the save", "from the app's data"]) {
      const warnings: Warning[] = [];
      await withWarnings((w) => warnings.push(w), async () => {
        const { saves: read } = await game.loadCharacter(io, ID, "en");
        expect(read.some((s) => s.isDialogueUnreadable)).toBe(false);
        await game.readProgress!(io, ID, [S3], "en");
      });
      const partly = warnings.filter((w) => w.message === message);
      expect(partly.map((w) => w.subject)).toEqual([S3]);
      expect(String(partly[0].error)).not.toContain(ID);
    }
  });

  it("names no plugin nor archive in what the diagnostics copy, only on screen", async () => {
    const modded: SaveFixture = { ...third, medium: ["Fjell.esm"], formIds: [0xfd000030], changes: [...third.changes!, line(listed(1))] };
    const fjell = gameFiles()[`${DATA}\\Fjell.esm`];
    const localized = Uint8Array.from(fjell);
    localized[8] |= 0x80;
    const badGroup = Uint8Array.from(fjell);
    const at = Buffer.from(fjell).indexOf("GRUP");
    badGroup.fill(0, at + 4, at + 8);
    const badInside = Uint8Array.from(fjell);
    badInside.fill(0xff, at + 24 + 4, at + 24 + 8);
    const damaged: Record<string, Record<string, Uint8Array>> = {
      "not a plugin": { "Fjell.esm": Uint8Array.from(Array(40).fill(1)) },
      "header cut short": { "Fjell.esm": fjell.subarray(0, 30) },
      "groups cut short": { "Fjell.esm": fjell.subarray(0, fjell.length - 5) },
      "group without a size": { "Fjell.esm": badGroup },
      "record too long": { "Fjell.esm": badInside },
      "archive cut short": { "Fjell.esm": localized, "Fjell - Main.ba2": new Uint8Array(3) },
    };
    for (const files of Object.values(damaged)) {
      const { io, game } = setUp({ ...saves(), [path(S3)]: save(modded), ...gameFiles() });
      for (const [name, bytes] of Object.entries(files)) io.files.set(`${DATA}\\${name}`, bytes);
      const warnings: Warning[] = [];
      await withWarnings((w) => warnings.push(w), () => game.loadCharacter(io, ID, "en"));
      expect(warnings.map((w) => w.subject)).toContain("fjell.esm");
      for (const { message, error } of warnings) expect(`${message} ${String(error)}`).not.toMatch(/fjell/i);
    }
  });
});

import { describe, expect, it } from "vitest";
import { loadView } from "../src/core/chronicle";
import { planCleanUp } from "../src/core/cleanup";
import type { Io } from "../src/core/io";
import { episodePlaytimeSec } from "../src/core/timeline";
import { createKingdomCome2Module } from "../src/core/games/kingdomcome2";
import { BACKUPS, GAME, gameFiles, save, SAVES, SCRIPTS, zip, type SaveFixture } from "./kingdomCome2Fixtures";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";

const T0 = 1_700_000_000;
const TALK = "valley/bell1/talk";
const FIND = "valley/bell1/find";
const HANG = "valley/bell1/hang";
const first: SaveFixture = {
  time: T0,
  hours: 1,
  location: "location_mill",
  played: { [TALK]: { seq1: 1000 }, "valley/bell1/shout": { seq1: 1100 }, haggle: { seq1: 1200 } },
  logs: { [FIND]: { Started: 1300 } },
};
/** The first line was played again, which moves its time. */
const second: SaveFixture = {
  time: T0 + 3600,
  hours: 2,
  played: {
    [TALK]: { seq1: 9000, seq2: 2000, silent: 2100 },
    "valley/bell1/smith": { seq1: 2200 },
    "lastStand/pray": { seq1: 2300 },
  },
  logs: { [FIND]: { Started: 1300, hint: 1800, Completed: 1900 }, [HANG]: { Started: 1900 }, "lastStand/hold": { Started: 2250 } },
};

const path = (name: string, playline = 0) => `${SAVES}\\playline${playline}\\${name}.whs`;
const saves = () => ({ [path("autosave001")]: save(first), [path("save002")]: save(second) });
const ID1 = `autosave001_${T0}`;
const ID2 = `save002_${T0 + 3600}`;

/** The same files, some of which cannot be read. */
const without = (io: Io, isLocked: (path: string) => boolean): Io => ({
  ...io,
  readBytes: async (file, ...range) => {
    if (isLocked(file)) throw new Error("locked");
    return io.readBytes(file, ...range);
  },
});

function setUp(files: Record<string, Uint8Array> = { ...saves(), ...gameFiles() }, language: "en" | "fr" = "en") {
  const io = filesIo(files);
  return { io, game: createKingdomCome2Module(io, { gameDir: GAME }, language) };
}

describe("Kingdom Come: Deliverance II", () => {
  it("makes one partie per playthrough folder, the last played first", async () => {
    const { io, game } = setUp({ ...saves(), [path("exit", 1)]: save({ time: T0 + 9000, hours: 0.5 }), ...gameFiles() });
    expect(await game.detect(io)).toBe(true);
    expect(await game.listCharacters(io)).toEqual([
      { id: "playline1", name: "Henry — game 2", location: undefined, lastPlayedMs: (T0 + 9000) * 1000, saveCount: 1 },
      { id: "playline0", name: "Henry — game 1", location: undefined, lastPlayedMs: (T0 + 3600) * 1000, saveCount: 2 },
    ]);
    expect(await game.installDir?.(io)).toBe(`${GAME}\\Bin\\Build`);
  });

  it("copies each save once, and keeps those the game has replaced since", async () => {
    const { io, game } = setUp();
    expect(await game.backup(io, "playline0")).toEqual({ copied: 2, skipped: 0, backupDir: `${BACKUPS}\\playline0` });
    expect(await game.backup(io, "playline0")).toMatchObject({ copied: 0, skipped: 2 });
    io.files.set(path("autosave001"), save({ time: T0 + 7200, hours: 3 }));
    expect(await game.backup(io, "playline0")).toMatchObject({ copied: 1, skipped: 1 });
    const { saves: found } = await game.loadCharacter(io, "playline0", "en");
    expect(found.map((s) => s.file)).toEqual([ID1, ID2, `autosave001_${T0 + 7200}`]);
    expect(found.map((s) => s.playtimeSec)).toEqual([3600, 7200, 10_800]);
    expect(found.map((s) => s.location)).toEqual(["Old Mill", undefined, undefined]);
  });

  it("cleans up the copies of an abandoned branch and of a session that only loaded a save, once the game dropped them", async () => {
    const DAY = 24 * 3600;
    const { io, game } = setUp({
      ...saves(),
      [path("autosave002")]: save({ ...first, time: T0 + 1800, hours: 3 }), // then the player went back
      [path("autosave003")]: save({ ...second, time: T0 + DAY, hours: 2.01 }),
      [path("save004")]: save({ ...second, time: T0 + 2 * DAY, hours: 4 }),
      [path("autosave005")]: save({ ...second, time: T0 + 2 * DAY + 60, hours: 6 }), // abandoned too, in the last session
      [path("save006")]: save({ ...second, time: T0 + 2 * DAY + 3600, hours: 5 }),
      ...gameFiles(),
    });
    await game.backup(io, "playline0");
    expect((await planCleanUp(io, () => game, "en")).files.size).toBe(0);
    for (const file of [...io.files.keys()].filter((p) => p.startsWith(SAVES) && !p.endsWith("save006.whs"))) {
      if (!file.endsWith("autosave002.whs")) io.files.delete(file);
    }
    // While the game's own cannot be read, it may be the one of the copy.
    const isLocked = (p: string) => p === path("autosave002");
    const fresh = createKingdomCome2Module(io, { gameDir: GAME }, "en");
    expect(await planCleanUp(without(io, isLocked), () => fresh, "en")).toEqual({ files: new Map(), isIncomplete: true });
    await expect(fresh.unneededCopies!(without(io, isLocked), "playline0", "en")).rejects.toThrow("cannot be identified");
    io.files.delete(path("autosave002"));
    const plan = await planCleanUp(io, () => game, "en");
    expect(plan.isIncomplete).toBe(false);
    expect([...plan.files.keys()]).toEqual([
      `${BACKUPS}\\playline0\\autosave002_${T0 + 1800}.whs`,
      `${BACKUPS}\\playline0\\autosave003_${T0 + DAY}.whs`,
    ]);
  });

  it("checks the copies in the language of the chronicles, the only one the game may have", async () => {
    const DAY = 24 * 3600;
    const { io, game } = setUp({
      [path("autosave001")]: save(first),
      [path("autosave002")]: save({ ...first, time: T0 + 1800, hours: 3 }), // then the player went back
      [path("save002")]: save(second),
      [path("save004")]: save({ ...second, time: T0 + DAY, hours: 4 }),
      ...gameFiles(),
    }, "fr");
    await game.backup(io, "playline0");
    io.files.delete(path("autosave002"));
    io.files.delete(`${GAME}\\Localization\\English_xml.pak`);
    const plan = await planCleanUp(io, () => createKingdomCome2Module(io, { gameDir: GAME }, "fr"), "fr");
    expect(plan.isIncomplete).toBe(false);
    expect([...plan.files.keys()]).toEqual([`${BACKUPS}\\playline0\\autosave002_${T0 + 1800}.whs`]);
  });

  it("tells the conversations with their speakers, not the lines called out nor the generic ones", async () => {
    const { io, game } = setUp();
    const { historyBySave } = await game.loadCharacter(io, "playline0", "en");
    expect(historyBySave.get(ID1)).toEqual([
      {
        key: `${TALK}/seq1`,
        gameTime: 1000,
        gameDateLabel: "",
        speaker: "Brynja",
        lines: [
          { isPlayer: false, text: "The bell is gone & nobody saw it.", hint: "quest: The Lost Bell" },
          { isPlayer: true, text: "I will find it." },
        ],
      },
    ]);
    const later = historyBySave.get(ID2)!;
    // Played again, the first line keeps the time it was first heard at.
    expect(later.map((e) => [e.key, e.gameTime])).toEqual([
      [`${TALK}/seq1`, 1000],
      [`${TALK}/seq2`, 2000],
      ["valley/bell1/smith/seq1", 2200],
      ["lastStand/pray/seq1", 2300],
    ]);
    expect(later[1]).toMatchObject({
      speaker: "Brynja & NPC WATCHMAN",
      lines: [{ text: "Brynja: You found it!" }, { text: "NPC WATCHMAN: About time." }],
    });
    // Named again: an episode may start with the second save.
    expect(later[1].lines[0].hint).toBe("quest: The Lost Bell");
    expect(later[2].lines[0].hint).toBeUndefined();
    expect(later[2].speaker).toBe("Ulf");
    expect(later[3]).toMatchObject({
      speaker: "The player alone",
      lines: [{ isPlayer: true, hint: "quest: Last Stand · the player plays Godwin, not Henry" }],
    });
  });

  it("gives the texts in the writing language, the English one where there is none, with the same keys", async () => {
    const { io, game } = setUp();
    const en = (await game.loadCharacter(io, "playline0", "en")).historyBySave.get(ID2)!;
    const fr = (await game.loadCharacter(io, "playline0", "fr")).historyBySave.get(ID2)!;
    expect(fr.map((e) => e.key)).toEqual(en.map((e) => e.key));
    expect(fr[1].lines.map((l) => l.text)).toEqual(["Brynja: Tu l'as retrouvée !", "NPC WATCHMAN: About time."]);
  });

  it("names the places of the episodes in the writing language, those of the list in the interface's", async () => {
    const { io, game } = setUp({ [path("save001")]: save(first), ...gameFiles() });
    const { character, saves: found } = await game.loadCharacter(io, "playline0", "fr");
    expect([character.location, found[0].location]).toEqual(["Old Mill", "Vieux Moulin"]);
  });

  it("names a role by the character called after it", async () => {
    const news = save({ time: T0, hours: 1, played: { [TALK]: { seq3: 1000 } } });
    const { io, game } = setUp({ [path("save001")]: news, ...gameFiles() });
    const { historyBySave } = await game.loadCharacter(io, "playline0", "en");
    expect(historyBySave.get(`save001_${T0}`)![0].speaker).toBe("Herald");
  });

  it("keeps the entry of an objective given again", async () => {
    const again = save({ time: T0, hours: 1, logs: { [HANG]: { Canceled: 1900, Started: 2500 } } });
    const { io, game } = setUp({ [path("save001")]: again, ...gameFiles() });
    const progress = await game.readProgress!(io, "playline0", [`save001_${T0}`], "en");
    expect(progress.get(`save001_${T0}`)!.map((item) => item.detail)).toEqual(["Now to hang it again."]);
  });

  it("gives the journal entries, without the request of an objective that is over", async () => {
    const { io, game } = setUp();
    const progress = await game.readProgress!(io, "playline0", [ID1, ID2], "en");
    expect(progress.get(ID1)).toEqual([
      {
        id: `log:${FIND}/Started`,
        text: 'Journal entry, quest "The Lost Bell", new objective "Find the bell"',
        detail: "I must find the bell.",
      },
    ]);
    expect(progress.get(ID2)!.map((item) => item.text)).toEqual([
      'Journal entry, quest "The Lost Bell"',
      'Journal entry, quest "The Lost Bell", objective completed "Find the bell"',
      'Journal entry, quest "The Lost Bell", new objective "Hang the bell"',
      'Journal entry, quest "Last Stand" (played as Father Godwin, not Henry), new objective "Hold on"',
    ]);
  });

  it("lists the quests with their open objectives, and how they ended", async () => {
    const done = save({ ...second, time: T0 + 7200, completed: ["lostBell"], failed: ["zoufalaObranaZaBohutu"] });
    const { io, game } = setUp({ ...saves(), [path("save003")]: done, ...gameFiles() });
    const id3 = `save003_${T0 + 7200}`;
    const journals = await game.readJournals!(io, "playline0", [ID2, id3], "fr");
    expect(journals.get(ID2)).toEqual([
      { id: "lostBell", name: "La cloche perdue", status: "active", objectives: ["Remettre la cloche"], language: "fr" },
      { id: "zoufalaObranaZaBohutu", name: "Dernier rempart", status: "active", objectives: ["Tenir bon"], language: "fr" },
    ]);
    expect(journals.get(id3)!.map((q) => [q.status, q.objectives])).toEqual([["completed", []], ["ended", []]]);
  });

  it("marks the dialogue as unreadable when the game is not there, and still opens the chronicle", async () => {
    const { io, game } = setUp(saves());
    const { saves: found, historyBySave } = await game.loadCharacter(io, "playline0", "en");
    expect(found.map((s) => s.isDialogueUnreadable)).toEqual([true, true]);
    expect(historyBySave.size).toBe(0);
    await expect(loadView(io, game, "playline0")).resolves.toBeDefined();
  });

  it("marks only the save it cannot read", async () => {
    const broken = save(second);
    const { io, game } = setUp({ ...saves(), [path("save002")]: broken.subarray(0, broken.length - 1200), ...gameFiles() });
    const { saves: found } = await game.loadCharacter(io, "playline0", "en");
    expect(found.map((s) => s.isDialogueUnreadable)).toEqual([undefined, true]);
    expect((await game.readProgress!(io, "playline0", [ID1, ID2], "en")).has(ID2)).toBe(false);
  });

  it("makes a copy that was cut short again, and reads the live save meanwhile", async () => {
    const copy = `${BACKUPS}\\playline0\\${ID2}.whs`;
    const { io, game } = setUp({ ...saves(), ...gameFiles(), [copy]: save(second).subarray(0, 600) });
    const { saves: found } = await game.loadCharacter(io, "playline0", "en");
    expect(found.map((s) => s.isDialogueUnreadable)).toEqual([undefined, undefined]);
    expect(await game.backup(io, "playline0")).toMatchObject({ copied: 2 });
    expect(io.files.get(copy)).toEqual(save(second));
  });

  it("copies a save it does not understand, under the time of its file", async () => {
    const { io, game } = setUp({ [path("save009")]: new Uint8Array(50).fill(7), ...gameFiles() });
    expect(await game.backup(io, "playline0")).toMatchObject({ copied: 1 });
    expect(io.files.has(`${BACKUPS}\\playline0\\save009_0.unknown.whs`)).toBe(true);
    expect(await game.backup(io, "playline0")).toMatchObject({ copied: 0, skipped: 1 });
    expect(await game.listCharacters(io)).toEqual([]);
  });

  it("makes no copy of a save the game replaces meanwhile", async () => {
    const { io, game } = setUp();
    replaceAsCopied(io, "save002.whs");
    expect(await game.backup(io, "playline0")).toMatchObject({ copied: 1, skipped: 1 });
    expect(io.files.has(`${BACKUPS}\\playline0\\${ID2}.whs`)).toBe(false);
    expect(await game.backup(io, "playline0")).toMatchObject({ copied: 1, skipped: 1 });
  });

  it("goes on copying when one save cannot be read", async () => {
    const { io, game } = setUp();
    expect(await game.backup(without(io, (p) => p === path("save002")), "playline0")).toMatchObject({ copied: 1, skipped: 1 });
  });

  it("leaves an episode alone while one of its copies cannot be read", async () => {
    const soonAfter = save({ ...second, time: T0 + 600, hours: 1.1 });
    const { io, game } = setUp({ [path("autosave001")]: save(first), [path("save002")]: soonAfter, ...gameFiles() });
    await game.backup(io, "playline0");
    for (const name of ["autosave001", "save002"]) io.files.delete(path(name));
    const isFirst = (p: string) => p.includes(ID1);
    // Before anything is known of the save, then once its description is.
    for (const known of [false, true]) {
      const fresh = createKingdomCome2Module(io, { gameDir: GAME }, "en");
      if (known) await fresh.listCharacters(io);
      const { episodes } = await loadView(without(io, isFirst), fresh, "playline0");
      expect(episodes.map((e) => [e.id, e.isUnreadable])).toEqual([[ID1, true]]);
    }
    const { episodes } = await loadView(io, game, "playline0");
    expect(episodes.map((e) => [e.id, e.isUnreadable])).toEqual([[ID1, undefined]]);
  });

  it("keeps a session whole while a save in the middle of it cannot be read", async () => {
    const session = [1, 2, 3].map((hour) => save({ ...first, time: T0 + hour * 3600, hours: hour }));
    const files = Object.fromEntries(session.map((file, i) => [`${BACKUPS}\\playline0\\save00${i}_${T0 + (i + 1) * 3600}.whs`, file]));
    const { io } = setUp({ ...files, ...gameFiles() });
    const isMiddle = (p: string) => p.includes("save001");
    for (const known of [false, true]) {
      const { game } = setUp();
      if (known) await game.listCharacters(io);
      const { episodes } = await loadView(without(io, isMiddle), game, "playline0");
      expect(episodes.map((e) => [e.id, e.saves.length, e.isUnreadable])).toEqual([[`save000_${T0 + 3600}`, 3, true]]);
    }
  });

  it("keeps the episode of a copy that got damaged, once the game has deleted the save", async () => {
    const { io, game } = setUp();
    await game.backup(io, "playline0");
    io.files.delete(path("autosave001"));
    const before = await loadView(io, game, "playline0");
    io.files.set(`${BACKUPS}\\playline0\\${ID1}.whs`, save(first).subarray(0, 40));
    const after = await loadView(io, setUp().game, "playline0");
    expect(after.episodes.map((e) => e.id)).toEqual(before.episodes.map((e) => e.id));
  });

  it("does not join a last save it cannot read to a session of another day", async () => {
    const DAY = 25 * 3600;
    const copies = {
      [`${BACKUPS}\\playline0\\save001_${T0}.whs`]: save(first),
      [`${BACKUPS}\\playline0\\save002_${T0 + DAY}.whs`]: save({ ...second, time: T0 + DAY }).subarray(0, 40),
    };
    const { io, game } = setUp({ ...copies, ...gameFiles() });
    const { episodes } = await loadView(io, game, "playline0");
    expect(episodes.map((e) => [e.id, e.isUnreadable])).toEqual([[`save001_${T0}`, undefined], [`save002_${T0 + DAY}`, true]]);
    // The hours of the damaged one are an estimate: they keep its place, and give no duration.
    expect(episodes.map(episodePlaytimeSec)).toEqual([3600, undefined]);
  });

  it("says that an objective is over when its last entry has no text", async () => {
    const dropped = save({ time: T0, hours: 1, logs: { [HANG]: { Started: 1900, Canceled: 2500 } } });
    const { io, game } = setUp({ [path("save001")]: dropped, ...gameFiles() });
    const progress = await game.readProgress!(io, "playline0", [`save001_${T0}`], "en");
    expect(progress.get(`save001_${T0}`)!.map((item) => item.text)).toEqual([
      'Journal entry, quest "The Lost Bell", objective given, over since "Hang the bell"',
    ]);
  });

  it("reads the archives again once the game has been updated, even without a failure", async () => {
    const { io, game } = setUp({ ...saves(), ...gameFiles() });
    const scripts = `${GAME}\\Data\\Scripts.pak`;
    const updated = io.files.get(scripts)!;
    const talk = "Quests/Final/Barbora/valley/bell/talkToBrynja.xml";
    io.files.set(scripts, zip({ ...SCRIPTS, [talk]: SCRIPTS[talk].replace('Name="seq2"', 'Name="later"') }));
    const keys = async () => (await game.loadCharacter(io, "playline0", "en")).historyBySave.get(ID2)!.map((e) => e.key);
    expect(await keys()).not.toContain(`${TALK}/seq2`);
    io.files.set(scripts, updated);
    expect(await keys()).toContain(`${TALK}/seq2`);
  });

  it("orders the dialogue without the saves of an abandoned branch", async () => {
    const played = (times: Record<string, number>, time: number, hours: number) => save({ time, hours, played: { [TALK]: times } });
    const { io, game } = setUp({
      [path("save001")]: played({ seq1: 100, seq2: 200 }, T0, 3),
      [path("save002")]: played({ seq2: 150, seq1: 250 }, T0 + 600, 2),
      ...gameFiles(),
    });
    const { episodes } = await loadView(io, game, "playline0");
    expect(episodes.map((e) => e.entries.map((x) => x.key))).toEqual([[`${TALK}/seq2`, `${TALK}/seq1`]]);
  });

  describe("when the game has forgotten an encounter", () => {
    const ENCOUNTER = "valley/eventPlaces/peddler";
    const SHOUT = "valley/bell1/shout";
    const DAY = 24 * 3600;
    const SMITH = "valley/bell1/smith";
    const met = { [TALK]: { seq1: 100 }, [ENCOUNTER]: { seq1: 200 } };
    const start: SaveFixture = { time: T0, hours: 1, played: { [TALK]: { seq1: 100 } } };
    const copyOf = (s: SaveFixture) => `${BACKUPS}\\playline0\\save_${s.time}.whs`;
    const told = async (playthrough: SaveFixture[], locked?: SaveFixture) => {
      const { io, game } = setUp({ ...Object.fromEntries(playthrough.map((s) => [copyOf(s), save(s)])), ...gameFiles() });
      const { episodes } = await loadView(without(io, (p) => locked !== undefined && p === copyOf(locked)), game, "playline0");
      return episodes.map((e) => ({ keys: e.entries.map((x) => x.key), hash: e.sourceHash, isUnreadable: e.isUnreadable }));
    };
    /** The lines told of saves made ten minutes apart in one session. */
    const toldInOneSession = async (...playthrough: Pick<SaveFixture, "played" | "logs">[]) => {
      const episodes = await told([start, ...playthrough.map((s, i) => ({ ...s, time: T0 + 600 * (i + 1), hours: 1.1 + i / 10 }))]);
      expect(episodes).toHaveLength(1);
      return episodes[0].keys;
    };

    it("keeps it in the episode that told it, which does not change", async () => {
      const day = { time: T0, hours: 1, played: met };
      const [before] = await told([day]);
      const after = await told([day, { time: T0 + DAY, hours: 2, played: { [TALK]: { seq1: 300, seq2: 400 } } }]);
      expect(after.map((e) => e.keys)).toEqual([[`${TALK}/seq1`, `${ENCOUNTER}/seq1`], [`${TALK}/seq2`]]);
      expect(after[0].hash).toBe(before.hash);
    });

    it("tells it when only a save in the middle of a session has it, several saves later too", async () => {
      const keys = await toldInOneSession(
        { played: met },
        { played: { [TALK]: { seq1: 100 } } },
        { played: { [TALK]: { seq1: 100, seq2: 500 } } },
      );
      expect(keys).toEqual([`${TALK}/seq1`, `${ENCOUNTER}/seq1`, `${TALK}/seq2`]);
    });

    it("tells it past a branch given up since, and when an older save was only looked at", async () => {
      const goneOn = { ...met, [SMITH]: { seq1: 300 } };
      const later = { played: { [TALK]: { seq1: 100, seq2: 600 }, [SMITH]: { seq1: 300 } } };
      const all = [`${TALK}/seq1`, `${ENCOUNTER}/seq1`, `${SMITH}/seq1`, `${TALK}/seq2`];
      expect(await toldInOneSession({ played: goneOn }, { played: { ...goneOn, "lastStand/pray": { seq1: 400 } } }, later)).toEqual(all);
      expect(await toldInOneSession({ played: goneOn }, { played: { [TALK]: { seq1: 100 } } }, later)).toEqual(all);
    });

    it("tells those of two branches that share what came after them", async () => {
      const onTheRoad = "valley/eventPlaces/herald";
      const shared = { [TALK]: { seq1: 100 }, [SMITH]: { seq1: 300 } };
      const keys = await toldInOneSession(
        { played: { ...shared, [ENCOUNTER]: { seq1: 200, seq2: 250 } } },
        { played: { ...shared, [ENCOUNTER]: { seq2: 250 }, [onTheRoad]: { seq1: 150 } } },
        { played: { [TALK]: { seq1: 100, seq2: 600 }, [SMITH]: { seq1: 300 } } },
      );
      const encounters = [`${onTheRoad}/seq1`, `${ENCOUNTER}/seq1`, `${ENCOUNTER}/seq2`];
      expect(keys).toEqual([`${TALK}/seq1`, ...encounters, `${SMITH}/seq1`, `${TALK}/seq2`]);
    });

    it("tells it when the save also has a line the game dated weeks ahead, played again since", async () => {
      const ahead = { "lastStand/pray": { seq1: 2_000_000_000 } };
      const keys = await toldInOneSession(
        { played: { ...met, ...ahead, [SMITH]: { seq1: 300 } } },
        { played: { [TALK]: { seq1: 100, seq2: 600 }, [SMITH]: { seq1: 300 }, "lastStand/pray": { seq1: 500 } } },
      );
      expect(keys).toContain(`${ENCOUNTER}/seq1`);
    });

    it("tells it when a journal entry of the encounter left with it", async () => {
      const keys = await toldInOneSession({ played: met, logs: { [ENCOUNTER]: { Started: 150 } } }, { played: { [TALK]: { seq1: 100, seq2: 500 } } });
      expect(keys).toEqual([`${TALK}/seq1`, `${ENCOUNTER}/seq1`, `${TALK}/seq2`]);
    });

    it("leaves out that of a branch given up, where something else was lost or dated later", async () => {
      const goneOn = { played: { [TALK]: { seq1: 100, seq2: 500 } } };
      for (const givenUp of [
        { played: { ...met, [SMITH]: { seq1: 250 } } },
        { played: met, logs: { [FIND]: { Started: 250 } } },
        { played: { ...met, [TALK]: { seq1: 100, seq2: 600 } } },
      ]) {
        expect(await toldInOneSession(givenUp, goneOn)).toEqual([`${TALK}/seq1`, `${TALK}/seq2`]);
      }
    });

    it("leaves out that of a branch given up whose other scenes were played again", async () => {
      // Each time, the save that goes on has something from before the end of the branch that the branch did not have.
      const ahead = { "lastStand/pray": { seq1: 2_000_000_000 } };
      for (const extra of [{}, ahead]) {
        const begun = { played: { [TALK]: { seq1: 100 }, ...extra } };
        const givenUp = { ...begun.played, [ENCOUNTER]: { seq1: 350 }, [SMITH]: { seq1: 300 } };
        for (const time of [320, 340]) {
          expect(await toldInOneSession(begun, { played: givenUp }, { played: { ...begun.played, [SMITH]: { seq1: time } } })).not.toContain(`${ENCOUNTER}/seq1`);
        }
        const logs = (time: number) => ({ logs: { [FIND]: { Started: time } } });
        for (const time of [290, 320]) {
          const branch = { played: { ...begun.played, [ENCOUNTER]: { seq1: 350 } }, ...logs(300) };
          expect(await toldInOneSession(begun, branch, { ...begun, ...logs(time) })).not.toContain(`${ENCOUNTER}/seq1`);
        }
      }
    });

    it("leaves out that of a branch given up, even once another save has forgotten it", async () => {
      const givenUp = { played: { ...met, [ENCOUNTER]: { seq1: 200, seq2: 300 } } };
      expect(await toldInOneSession(givenUp)).toContain(`${ENCOUNTER}/seq2`);
      const keys = await toldInOneSession(
        givenUp,
        { played: { [TALK]: { seq1: 100 } } },
        { played: { ...met, [ENCOUNTER]: { seq1: 150 } } },
      );
      expect(keys).toEqual([`${TALK}/seq1`, `${ENCOUNTER}/seq1`]);
    });

    it("leaves out that of an older save only looked at, before going back to the newer one", async () => {
      const onTheRoad = "valley/eventPlaces/herald";
      const others: NonNullable<SaveFixture["played"]>[] = [{ [SMITH]: { seq1: 300 } }, { [onTheRoad]: { seq1: 120 } }];
      for (const other of others) {
        const goneOn = { [TALK]: { seq1: 100 }, ...other };
        const keys = await toldInOneSession(
          { played: goneOn },
          { played: { [TALK]: { seq1: 100 }, [ENCOUNTER]: { seq1: 150 } } },
          { played: { ...goneOn, [TALK]: { seq1: 100, seq2: 600 } } },
        );
        expect(keys).not.toContain(`${ENCOUNTER}/seq1`);
      }
    });

    it("leaves out that of a branch given up, where the same encounter was met again later", async () => {
      const onTheRoad = "valley/eventPlaces/herald";
      expect(
        await toldInOneSession(
          { played: met },
          { played: { [TALK]: { seq1: 100 }, [onTheRoad]: { seq1: 250 }, [ENCOUNTER]: { seq1: 400 } } },
          { played: { [TALK]: { seq1: 100 }, [SMITH]: { seq1: 300 } } },
        ),
      ).toEqual([`${TALK}/seq1`, `${ENCOUNTER}/seq1`, `${SMITH}/seq1`]);
      const shared = { [TALK]: { seq1: 100 }, [SMITH]: { seq1: 300 } };
      const keys = await toldInOneSession(
        { played: { ...shared, [ENCOUNTER]: { seq1: 200, seq2: 310 }, "lastStand/pray": { seq1: 305 } } },
        { played: { ...shared, [onTheRoad]: { seq1: 320 }, [ENCOUNTER]: { seq1: 400 } } },
        { played: shared },
        { played: { ...shared, [ENCOUNTER]: { seq1: 350 } } },
      );
      expect(keys).toEqual([`${TALK}/seq1`, `${ENCOUNTER}/seq1`, `${SMITH}/seq1`]);
    });

    it("goes on from the latest of the saves that share as much", async () => {
      const keys = await toldInOneSession(
        { played: { ...met, [SMITH]: { seq1: 300 } } },
        { played: { [TALK]: { seq1: 100 } } },
        { played: { [TALK]: { seq1: 100 }, [SMITH]: { seq1: 400 } } },
      );
      expect(keys).toEqual([`${TALK}/seq1`, `${SMITH}/seq1`]);
    });

    it("keeps the order of two lines dated the same", async () => {
      const day = { time: T0, hours: 1, played: { [ENCOUNTER]: { seq1: 100 }, [TALK]: { seq1: 100 } } };
      const [before] = await told([day]);
      const [after] = await told([day, { time: T0 + DAY, hours: 2, played: { [TALK]: { seq1: 100, seq2: 400 } } }]);
      expect(before.keys).toHaveLength(2);
      expect(after).toEqual(before);
    });

    it("does not wait for a save before it that cannot be read", async () => {
      const playthrough: SaveFixture[] = [
        { time: T0, hours: 1, played: { [TALK]: { seq1: 100 } } },
        { time: T0 + DAY, hours: 2, played: { [TALK]: { seq1: 100, seq2: 200 } } },
        { time: T0 + 2 * DAY, hours: 3, played: { [TALK]: { seq1: 100, seq2: 200 }, [ENCOUNTER]: { seq1: 300 } } },
        { time: T0 + 3 * DAY, hours: 4, played: { [TALK]: { seq1: 100, seq2: 200 }, [SMITH]: { seq1: 400 } } },
      ];
      const episodes = await told(playthrough, playthrough[0]);
      expect(episodes.map((e) => Boolean(e.isUnreadable))).toEqual([true, true, false, false]);
      expect(episodes[2].keys).toEqual([`${ENCOUNTER}/seq1`]);
    });

    it("lets its episode wait while a later save cannot be read, which may be the one to tell that it was given up", async () => {
      const playthrough: SaveFixture[] = [
        { time: T0, hours: 1, played: { [TALK]: { seq1: 100 }, [SMITH]: { seq1: 300 }, [ENCOUNTER]: { seq1: 350 } } },
        { time: T0 + DAY, hours: 2, played: { [TALK]: { seq1: 100, seq2: 400 } } },
        { time: T0 + 2 * DAY, hours: 3, played: { [TALK]: { seq1: 100, seq2: 400 }, [SMITH]: { seq1: 500 } } },
      ];
      const all = await told(playthrough);
      const withoutSecond = await told(playthrough, playthrough[1]);
      expect(all[0]).toMatchObject({ keys: [`${TALK}/seq1`, `${SMITH}/seq1`] });
      expect(all.some((e) => e.isUnreadable)).toBe(false);
      expect(withoutSecond.map((e) => e.isUnreadable ?? false)).toEqual([true, true, true]);
      // Without an encounter to tell, or still in the newest save, it does not.
      const withEncounter: SaveFixture["played"] = { [TALK]: { seq1: 100 }, [ENCOUNTER]: { seq1: 50 } };
      const settled: [SaveFixture["played"], SaveFixture["played"]][] = [
        [{ [TALK]: { seq1: 100 }, [SMITH]: { seq1: 300 } }, { [TALK]: { seq1: 100, seq2: 400 } }],
        [withEncounter, withEncounter],
      ];
      for (const [first, newest] of settled) {
        const saves = [{ ...playthrough[0], played: first }, playthrough[1], { ...playthrough[2], played: newest }];
        expect((await told(saves, saves[1])).map((e) => e.isUnreadable ?? false)[0]).toBe(false);
      }
    });

    it("does not bring back anything else that is missing", async () => {
      const keys = await toldInOneSession(
        { played: { [TALK]: { seq1: 100, seq2: 200 }, [SHOUT]: { seq1: 150 } } },
        { played: { [TALK]: { seq1: 100 } } },
      );
      expect(keys).toEqual([`${TALK}/seq1`]);
    });
  });

  it("finds a dialogue in the innermost definitions, whatever the name of its file", async () => {
    const outer = SCRIPTS["Quests/Final/Barbora/valley/bell/talkToBrynja.xml"].replaceAll("talkToBrynja", "talkToSmith");
    const scripts = {
      ...SCRIPTS,
      "Quests/Final/Barbora/valley/bell.xml": SCRIPTS["Quests/Final/Barbora/valley/bell.xml"].replace(
        "<Definitions>",
        '<Definitions><Definition File="bell\\talkToSmith.xml" />',
      ),
      "Quests/Final/Barbora/valley/bell/talkToSmith.xml": outer,
    };
    const { io, game } = setUp({ ...saves(), ...gameFiles(), [`${GAME}\\Data\\Scripts.pak`]: zip(scripts) });
    const { historyBySave } = await game.loadCharacter(io, "playline0", "en");
    expect(historyBySave.get(ID2)![2].lines[0].text).toBe("I can mend it.");
  });

  it("looks the journal's texts up once for all the saves", async () => {
    const { io, game } = setUp();
    let reads = 0;
    const counting: Io = { ...io, readBytes: (file, ...range) => ((reads += file.includes("Localization") ? 1 : 0), io.readBytes(file, ...range)) };
    await game.readProgress!(counting, "playline0", [ID1], "en");
    const forOne = reads;
    reads = 0;
    await setUp().game.readProgress!(counting, "playline0", [ID1, ID2], "en");
    expect(reads).toBe(forOne);
  });

  it("opens the game's archives again after an update", async () => {
    const { io, game } = setUp();
    const scripts = `${GAME}\\Data\\Scripts.pak`;
    // The listing gives the new archive; what was read of the former one no longer stands.
    const good = io.files.get(scripts)!;
    io.files.set(scripts, good.slice().fill(0, 0, 2000));
    expect((await game.loadCharacter(io, "playline0", "en")).historyBySave.size).toBe(0);
    io.files.set(scripts, good);
    expect((await game.loadCharacter(io, "playline0", "en")).historyBySave.size).toBe(2);
  });

  it("does with a script it cannot read, as long as nothing needs it", async () => {
    const dir = "Quests/Final/Barbora/valley/bell/";
    const broken = { ...SCRIPTS, [`${dir}shout.xml`]: "<Database><Skald></Database>" };
    const { io, game } = setUp({ [path("save001")]: save({ ...second, played: { "valley/bell1/smith": { seq1: 5 } } }), ...gameFiles(),
      [`${GAME}\\Data\\Scripts.pak`]: zip(broken) });
    expect((await game.loadCharacter(io, "playline0", "en")).historyBySave.get(ID2.replace("save002", "save001"))).toHaveLength(1);
  });

  it("does without the role rules", async () => {
    const files = gameFiles();
    delete files[`${GAME}\\Data\\IPL_GameData.pak`];
    const { io, game } = setUp({ ...saves(), ...files });
    const { historyBySave } = await game.loadCharacter(io, "playline0", "en");
    expect(historyBySave.get(ID2)![2]).toMatchObject({ speakerId: "SMITH" });
  });

  it("reads no folder but those of the playthroughs", async () => {
    const { io, game } = setUp();
    await expect(game.loadCharacter(io, "..\\elsewhere", "en")).rejects.toMatchObject({ info: { code: "noSaves" } });
  });
});

import { describe, expect, it } from "vitest";
import { loadView } from "../src/core/chronicle";
import { createBaldursGate3Module } from "../src/core/games/baldursgate3";
import { fittingEntries } from "../src/core/games/baldursgate3/story";
import type { Io } from "../src/core/io";
import { formatTranscript } from "../src/core/prompts";
import type { DialogueEntry } from "../src/core/types";
import { withWarnings, type Warning } from "../src/core/warnings";
import {
  BACKUPS, CAMPAIGN, GAME, gameFiles, GUSTAV, LAEZEL, LAEZEL_IN_TEAM, lsf, meta, pak, pakParts, partyJson, QUESTS, RAGZLIN_DEFEATED, recentSave, save, saveId, savePath, SMITH, T0,
  type SaveFixture, type TalkFixture,
} from "./baldursGate3Fixtures";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";

const DAY = 24 * 3600;
const talk: TalkFixture = {
  file: "MILL_Ulf",
  at: 60,
  region: "r_valley",
  lines: [
    { text: "t_lost", by: "n_ulf", template: SMITH },
    { text: "t_find", by: "n_brynja", isPlayer: true },
    { text: "", roll: { isSuccess: true, ability: 6, skill: 3 } },
    { text: "t_look", by: "n_brynja", isPlayer: true },
    { text: "t_thanks", by: "made_up_while_playing", template: LAEZEL, listener: 1 },
  ],
};
const shout: TalkFixture = { file: "MILL_Baker", at: 70, lines: [{ text: "t_shout", by: "n_ulf" }] };
const bridge: TalkFixture = { file: "MILL_BridgeFalls", at: 80, day: 1, lines: [{ text: "t_bridge", by: "n_narrator", isNarrator: true }] };
const first: SaveFixture = { time: T0, minutes: 10, talks: [talk, shout], quests: { MILL_Bell: { steps: ["Ask"], objective: "FindBell" } } };
const second: SaveFixture = {
  time: T0 + DAY,
  minutes: 70,
  place: "MILL_Tower",
  talks: [talk, shout, bridge],
  party: [{ Origin: "Generic", Level: 4, Classes: [{ Main: "Bard", Sub: "LoreCollege" }] }, { Origin: "Laezel", Level: 4 }, { Origin: "", Level: 1 }],
  quests: {
    MILL_Bell: { steps: ["Ask", "Seen", "Hidden", "Done"], isClosed: true },
    MILL_Ghost: { steps: ["One"] },
    HIDDEN_Count: { steps: ["One"] },
    ORI_Avatar_Laezel: { steps: ["One"] },
  },
  flags: [LAEZEL_IN_TEAM, RAGZLIN_DEFEATED],
};
const ID1 = saveId("AutoSave_1", first);
const ID2 = saveId("QuickSave_2", second);
const copyPath = (id: string) => `${BACKUPS}\\${CAMPAIGN}\\${id}.lsv`;
const saves = () => ({ [savePath("AutoSave_1")]: save(first), [savePath("QuickSave_2")]: save(second) });

const without = (io: Io, isLocked: (path: string) => boolean): Io => ({
  ...io,
  readBytes: async (file, ...range) => {
    if (isLocked(file)) throw new Error("locked");
    return io.readBytes(file, ...range);
  },
});

function setUp(files: Record<string, Uint8Array> = { ...saves(), ...gameFiles() }, language: "en" | "fr" = "en", saveDir = "") {
  const io = filesIo(files);
  return { io, game: createBaldursGate3Module(io, { gameDir: GAME, saveDir }, language) };
}
const again = (io: Io) => createBaldursGate3Module(io, { gameDir: GAME }, "en");
const episodesOf = async (io: Io, game = again(io)) => (await loadView(io, game, CAMPAIGN)).episodes;
const CACHE = `A:\\cache\\baldurs-gate-3-stories-${CAMPAIGN}.read.json`;
const hashes = async (io: Io) => (await episodesOf(io)).map((e) => [e.id, e.sourceHash]);

describe("Baldur's Gate 3", () => {
  it("makes one partie per campaign, the last played first", async () => {
    const other = { ...first, campaign: CAMPAIGN.replace(/a$/, "b"), hero: "Astrid", time: T0 + 5 * DAY };
    const { io, game } = setUp({ ...saves(), [savePath("Other")]: save(other), ...gameFiles() });
    expect(await game.detect(io)).toBe(true);
    expect(await game.listCharacters(io)).toEqual([
      { id: other.campaign, name: "Astrid", level: 3, location: "Old Mill", lastPlayedMs: (T0 + 5 * DAY) * 1000, saveCount: 1 },
      { id: CAMPAIGN, name: "Brynja", level: 4, location: "Bell Tower", lastPlayedMs: (T0 + DAY) * 1000, saveCount: 2 },
    ]);
    expect(await game.installDir?.(io)).toBe(`${GAME}\\bin`);
  });

  it.each([
    ["the profiles", "D:\\Profiles", "D:\\Profiles\\Public\\Savegames\\Story"],
    ["one profile", "D:\\Profiles\\Public", "D:\\Profiles\\Public\\Savegames\\Story"],
    ["the saves themselves", "D:\\Somewhere\\Story", "D:\\Somewhere\\Story"],
    ["Steam's cloud folder", "D:\\userdata\\1\\1086940\\remote", "D:\\userdata\\1\\1086940\\remote\\_SAVE_Public\\Savegames\\Story"],
  ])("finds the saves from the folder of %s", async (_, saveDir, story) => {
    const { io, game } = setUp({ [savePath("AutoSave_1", story)]: save(first) }, "en", saveDir);
    expect((await game.listCharacters(io)).map((c) => c.name)).toEqual(["Brynja"]);
  });

  it("tells the conversations the player answers in and the great scenes, not what they only hear", async () => {
    const { io, game } = setUp();
    const { historyBySave } = await game.loadCharacter(io, CAMPAIGN, "en");
    const told = {
      key: "MILL_Ulf.lsj:60:0",
      gameTime: 60,
      gameDateLabel: "Day 1",
      location: "The Valley",
      speaker: "Ulf & Lae'zel",
      lines: [
        { isPlayer: false, text: "Ulf: The bell is gone. Nobody saw it." },
        { isPlayer: true, text: "I will find it, or my name is not Brynja. (Dice roll, Persuasion: success)" },
        { isPlayer: true, text: "(Look under the bell tower.)" },
        { isPlayer: false, text: "Lae'zel: You are tired, friend." },
      ],
    };
    expect(historyBySave.get(ID1)).toEqual([told]);
    expect(historyBySave.get(ID2)).toEqual([
      told,
      { key: "MILL_BridgeFalls.lsj:80:0", gameTime: 80, gameDateLabel: "Day 2", location: undefined, speaker: "Narrator", lines: [{ isPlayer: false, text: "The bridge falls." }] },
    ]);
  });

  it("says when a companion speaks the answer the player chose, unless they are the hero", async () => {
    const lines: TalkFixture["lines"] = [
      { text: "t_lost", by: "n_ulf", template: SMITH },
      { text: "t_find", by: "made_up_while_playing", template: LAEZEL, isPlayer: true },
      { text: "", roll: { isSuccess: false, ability: 6, skill: 3 } },
      { text: "t_look", by: "n_brynja", isPlayer: true },
    ];
    const party = [{ Origin: "Laezel", Level: 4 }, { Origin: "Generic", Level: 4 }];
    const told = async (played: Partial<SaveFixture>) => {
      const { io, game } = setUp({ [savePath("A")]: save({ ...first, talks: [{ ...talk, lines }], ...played }), ...gameFiles() });
      const [{ speaker, lines: said, key }] = (await episodesOf(io, game))[0].entries;
      return { speaker, key, said: said.map((l) => [l.isPlayer, l.text]) };
    };
    const answer = "I will find it, or my name is not";
    expect(await told({ party })).toEqual({
      speaker: "Ulf",
      key: "MILL_Ulf.lsj:60:0",
      said: [
        [false, "The bell is gone. Nobody saw it."],
        [true, `(spoken by Lae'zel) ${answer} Brynja. (Dice roll, Persuasion: failure)`],
        [true, "(Look under the bell tower.)"],
      ],
    });
    const asLaezel = await told({ hero: "Lae'zel", party: [party[0]] });
    expect(asLaezel.said.slice(1)).toEqual([
      [true, `${answer} Lae'zel. (Dice roll, Persuasion: failure)`],
      [true, "(Look under the bell tower.)"],
    ]);
  });

  it("gives the texts in the writing language, to a man or a woman, with the same keys", async () => {
    const { io, game } = setUp();
    const { historyBySave, saves: found, character } = await game.loadCharacter(io, CAMPAIGN, "fr");
    const [entry] = historyBySave.get(ID1)!;
    expect(entry.lines[0].text).toBe("Ulf: La cloche a disparu.");
    expect(entry.lines[3].text).toBe("Lae'zel: Tu es fatiguée, l'amie.");
    expect(entry.location).toBe("La vallée");
    expect(found.map((s) => s.location)).toEqual(["Vieux Moulin", "Bell Tower"]);
    // The list follows the language of the interface.
    expect(character.location).toBe("Bell Tower");
    const french = (await loadView(io, game, CAMPAIGN, "fr")).episodes.map((e) => e.sourceHash);
    expect(french).toEqual((await hashes(io)).map(([, hash]) => hash));
  });

  it("gives the journal, the companions, the enemies, the class and the difficulty", async () => {
    const { io, game } = setUp();
    const progress = await game.readProgress!(io, CAMPAIGN, [ID1, ID2], "en");
    expect(progress.get(ID1)).toEqual([
      { id: "quest:MILL_Bell/Ask", text: 'Journal entry, quest "The Lost Bell"', detail: "Ulf lost his bell." },
      { id: "class:Bard/LoreCollege", text: "The player's class: Bard (College of Lore)" },
      { id: "difficulty:difficultymedium", text: "Difficulty of the game: Balanced" },
    ]);
    expect(progress.get(ID2)!.map((p) => [p.id, p.text])).toEqual([
      ["quest:MILL_Bell/Ask", 'Journal entry, quest "The Found Bell"'],
      ["quest:MILL_Bell/Seen", 'Journal entry, quest "The Found Bell"'],
      ["quest:MILL_Bell/Done", 'Journal entry, quest "The Found Bell"'],
      ["quest:MILL_Ghost/One", 'Journal entry, quest "The Mill"'],
      ["companion:Laezel", "Lae'zel is one of the player's companions"],
      ["enemy:Ragzlin", "Enemy defeated for good: The Bell Eater"],
      ["party:Laezel", "With the player at the end: Lae'zel"],
      ["class:Bard/LoreCollege", "The player's class: Bard (College of Lore)"],
      ["difficulty:difficultymedium", "Difficulty of the game: Balanced"],
    ]);
  });

  it("tells the quests of an origin character only when they are the hero", async () => {
    const asLaezel = { ...second, hero: "Lae'zel", party: [{ Origin: "Laezel", Level: 4 }], difficulty: ["DifficultyMedium", "RulesetHonour"] };
    const { io, game } = setUp({ [savePath("QuickSave_2")]: save(asLaezel), ...gameFiles() });
    const ids = (await game.readProgress!(io, CAMPAIGN, [ID2], "en")).get(ID2)!.map((p) => p.id);
    expect(ids).toContain("quest:ORI_Avatar_Laezel/One");
    expect(ids).toContain("difficulty:rulesethonour");
    expect(ids.filter((id) => /^(companion|party):/.test(id))).toEqual([]);
  });

  it.each([
    ["a character the player made, who has the name of a companion", "Laezel", "Generic", "Laezel"],
    ["the Dark Urge", "Brynja", "DarkUrge", "Laezel"],
    ["an origin character", "Gale", "Gale", "Laezel"],
    ["an origin character whose name is written otherwise", "Lae'zel", "Laezel", "Gale"],
  ])("finds the hero wherever they stand in the party: %s", async (_who, hero, origin, companion) => {
    const played: SaveFixture = {
      ...second,
      hero,
      party: [{ Origin: companion, Level: 2 }, { Origin: origin, Level: 4, Classes: [{ Main: "Bard" }] }],
      quests: { ORI_Avatar_Laezel: { steps: ["One"] } },
      flags: [],
    };
    const { io, game } = setUp({ [savePath("QuickSave_2")]: save(played), ...gameFiles() });
    const { character, saves: [found] } = await game.loadCharacter(io, CAMPAIGN, "en");
    expect([character.level, found.level]).toEqual([4, 4]);
    const ids = (await game.readProgress!(io, CAMPAIGN, [ID2], "en")).get(ID2)!.map((p) => p.id);
    const isLaezel = origin === "Laezel";
    expect(ids).toEqual([isLaezel ? "quest:ORI_Avatar_Laezel/One" : "party:Laezel", "class:Bard/", "difficulty:difficultymedium"]);
    expect((await game.readJournals!(io, CAMPAIGN, [ID2], "en")).get(ID2)!.map((q) => q.id)).toEqual(isLaezel ? ["ORI_Avatar_Laezel"] : []);
  });

  it("lists the quests of the journal with their objective", async () => {
    const { io, game } = setUp();
    const journals = await game.readJournals!(io, CAMPAIGN, [ID1, ID2], "fr");
    expect(journals.get(ID1)).toEqual([
      { id: "MILL_Bell", name: "La cloche perdue", status: "active", objectives: ["Trouver la cloche."], language: "fr" },
    ]);
    expect(journals.get(ID2)!.map((q) => [q.id, q.name, q.status])).toEqual([["MILL_Bell", "The Found Bell", "completed"], ["MILL_Ghost", "The Mill", "active"]]);
  });

  it("sums up the journal of a playthrough that is discovered late", async () => {
    const steps = Array.from({ length: 200 }, (_, i) => `Step${i}`);
    const names = ["MILL_Bell", "MILL_Ghost"];
    const lateQuests = QUESTS.replace(/<node id="QuestStep"><attribute id="ID" type="FixedString" value="(?:Seen|One)" \/>/g, (node) =>
      `${steps.map((s) => `<node id="QuestStep"><attribute id="ID" type="FixedString" value="${s}" /><attribute id="Description" type="TranslatedString" handle="s_ask" version="1" /></node>`).join("")}${node}`);
    const late = { ...first, quests: Object.fromEntries(names.map((name) => [name, { steps }])) };
    const later = { ...late, time: T0 + DAY, minutes: 70, quests: { ...late.quests, MILL_Bell: { steps: [...steps, "Ask", "Done"] } } };
    const files = {
      ...gameFiles(),
      [`${GAME}\\Data\\Gustav.pak`]: pak({ ...GUSTAV, "Mods/Gustav/Story/Journal/quest_prototypes.lsx": lateQuests }),
      [savePath("AutoSave_1")]: save(late),
      [savePath("QuickSave_2")]: save(later),
    };
    const { io, game } = setUp(files);
    const [past, next] = (await loadView(io, game, CAMPAIGN)).episodes.map((e) => e.progressNew!.filter((p) => p.id.startsWith("quest:")).map((p) => p.id));
    expect(past).toHaveLength(250);
    for (const name of names) expect(past).toContain(`quest:${name}/Step199`);
    expect(next).toEqual(["quest:MILL_Bell/Ask", "quest:MILL_Bell/Done"]);
  });

  it("copies the saves the story needs, once", async () => {
    const minor = { ...first, time: T0 - 300, minutes: 5, talks: [talk] };
    const { io, game } = setUp({ ...saves(), [savePath("Minor")]: save(minor), ...gameFiles() });
    const before = await hashes(io);
    expect(await game.backup(io, CAMPAIGN)).toEqual({ copied: 2, skipped: 1, backupDir: `${BACKUPS}\\${CAMPAIGN}` });
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 0, skipped: 3 });
    expect([...io.files.keys()].filter((p) => p.startsWith(BACKUPS)).sort()).toEqual([copyPath(ID1), copyPath(ID2)]);
    expect(io.files.get(copyPath(ID2))).toEqual(save(second));
    for (const name of ["AutoSave_1", "QuickSave_2", "Minor"]) io.files.delete(savePath(name));
    expect(await hashes(io)).toEqual(before);
    expect((await again(io).listCharacters(io)).map((c) => c.id)).toEqual([CAMPAIGN]);
  });

  it("keeps the story whole while the game writes over its only save (Honour mode)", async () => {
    const io = filesIo(gameFiles());
    const live = savePath("HonourMode");
    const written: (string | number)[][] = [];
    // A conversation every ten minutes, an evening a day; the log keeps the last three.
    const talks = Array.from({ length: 12 }, (_, i): TalkFixture => ({ ...talk, at: (i + 1) * 600 - 60 }));
    for (let i = 2; i <= 12; i += 2) {
      const evening = Math.floor((i - 1) / 4);
      io.files.set(live, save({ ...first, time: T0 + evening * DAY + i * 600, minutes: i * 10, talks: talks.slice(Math.max(0, i - 3), i) }));
      await again(io).backup(io, CAMPAIGN);
      const episodes = (await episodesOf(io)).map((e) => [e.id, e.sourceHash]);
      expect(episodes.slice(0, written.length)).toEqual(written);
      if (i % 4 === 0) written.push(episodes[episodes.length - 1]);
    }
    const told = (await episodesOf(io)).flatMap((e) => e.entries.map((entry) => entry.gameTime));
    expect(told).toEqual(talks.map((t) => t.at));
  });

  it("follows the player who goes back to an older save", async () => {
    const lost = { ...talk, file: "MILL_Lost", at: 1500 };
    const files = {
      [savePath("A")]: save({ ...first, minutes: 20, talks: [talk] }),
      [savePath("B")]: save({ ...first, time: T0 + 900, minutes: 30, talks: [talk, lost] }),
      [savePath("C")]: save({ ...first, time: T0 + 1500, minutes: 28, talks: [talk, { ...lost, file: "MILL_Kept", at: 1600 }] }),
    };
    const { io, game } = setUp({ ...files, ...gameFiles() });
    // The oldest says nothing more than the others; the abandoned branch may still be taken up again.
    expect((await game.backup(io, CAMPAIGN)).copied).toBe(2);
    const [episode, ...others] = await episodesOf(io);
    expect(others).toEqual([]);
    expect(episode.entries.map((e) => e.key)).toEqual(["MILL_Ulf.lsj:60:0", "MILL_Kept.lsj:1600:0"]);
  });

  it("reads the saves of the recent versions of the game", async () => {
    const { io } = setUp();
    const recent = filesIo({ [savePath("AutoSave_1")]: recentSave(first), [savePath("QuickSave_2")]: recentSave(second), ...gameFiles() });
    expect(await hashes(recent)).toEqual(await hashes(io));
  });

  it("marks the dialogue as unreadable when the game is not there, and still opens the chronicle", async () => {
    const { io, game } = setUp(saves());
    const { saves: found, historyBySave, character } = await game.loadCharacter(io, CAMPAIGN, "en");
    expect(character.name).toBe("Brynja");
    expect(found.map((s) => s.isDialogueUnreadable)).toEqual([true, true]);
    expect(historyBySave.size).toBe(0);
    await expect(loadView(io, game, CAMPAIGN)).resolves.toBeDefined();
  });

  it.each(["Gustav.pak", "GustavX.pak", "Shared.pak", "Localization\\English.pak"])("tells nothing rather than less while %s is missing or damaged", async (archive) => {
    const path = `${GAME}\\Data\\${archive}`;
    const { io, game } = setUp();
    const good = io.files.get(path)!;
    for (const damage of [() => io.files.set(path, good.slice(0, good.length - 40)), () => io.files.delete(path)]) {
      damage();
      expect((await game.loadCharacter(io, CAMPAIGN, "en")).historyBySave.size).toBe(0);
    }
    io.files.set(path, good);
    expect((await game.loadCharacter(io, CAMPAIGN, "en")).historyBySave.size).toBe(2);
  });

  it("takes the texts of an update of the game, even while the app is open", async () => {
    const { io, game } = setUp();
    const titles = async () => (await game.readJournals!(io, CAMPAIGN, [ID1], "en")).get(ID1)!.map((q) => q.name);
    expect(await titles()).toEqual(["The Lost Bell"]);
    const patch = { "Mods/Gustav/Story/Journal/quest_prototypes.lsx": QUESTS.replaceAll("q_bell", "q_mill") };
    io.files.set(`${GAME}\\Data\\Patch1.pak`, pak(patch, { priority: 20 }));
    expect(await titles()).toEqual(["The Mill"]);
    // Of two updates with the same priority, the latest wins.
    for (const [number, title] of [["9", "q_bell"], ["10", "q_mill"]]) {
      const quests = { "Mods/Gustav/Story/Journal/quest_prototypes.lsx": QUESTS.replaceAll("q_bell", title) };
      io.files.set(`${GAME}\\Data\\Patch2_HotFix${number}.pak`, pak(quests, { priority: 30 }));
    }
    expect(await titles()).toEqual(["The Mill"]);
  });

  it("opens an update in several parts once, and those whose name only looks like a part", async () => {
    const { io, game } = setUp();
    const quests = "Mods/Gustav/Story/Journal/quest_prototypes.lsx";
    const update = (title: string) => ({ [quests]: QUESTS.replaceAll("q_bell", title), "readme.txt": "" });
    const [main, next] = pakParts(update("q_mill"), { priority: 20, inNextPart: [quests] });
    io.files.set(`${GAME}\\Data\\Patch8.pak`, main);
    io.files.set(`${GAME}\\Data\\Patch8_1.pak`, next);
    const titles = async () => (await game.readJournals!(io, CAMPAIGN, [ID1], "en")).get(ID1)!.map((q) => q.name);
    expect(await titles()).toEqual(["The Mill"]);
    for (const name of ["Patch8_2.pak", "Patch8_HotFix10.pak"]) {
      io.files.set(`${GAME}\\Data\\${name}`, pak(update("q_bell2"), { priority: 30 }));
      expect(await titles()).toEqual(["The Found Bell"]);
      io.files.delete(`${GAME}\\Data\\${name}`);
      expect(await titles()).toEqual(["The Mill"]);
    }
    // The second part holds a file that is needed.
    io.files.delete(`${GAME}\\Data\\Patch8_1.pak`);
    await expect(titles()).rejects.toThrow();
  });

  it("tells the end of a conversation cut by a save in the session it is held in", async () => {
    const begun = { ...talk, lines: talk.lines.slice(0, 2) };
    const evening = (minutes: number, time: number, lines: TalkFixture["lines"]) => save({ ...first, minutes, time, talks: [{ ...talk, lines }] });
    const { io, game } = setUp({ [savePath("A")]: evening(10, T0, begun.lines), ...gameFiles() });
    const [written] = await episodesOf(io, game);
    // Further on in the same session, then another day.
    io.files.set(savePath("B"), evening(12, T0 + 120, talk.lines.slice(0, 4)));
    const [sameEvening] = await episodesOf(io, game);
    expect(sameEvening.entries.map((e) => [e.key, e.lines.length])).toEqual([["MILL_Ulf.lsj:60:0", 3]]);
    expect(sameEvening.sourceHash).not.toBe(written.sourceHash);
    io.files.set(savePath("C"), evening(20, T0 + DAY, talk.lines));
    const [before, after] = await episodesOf(io, game);
    expect(before).toEqual({ ...sameEvening, endRealMs: before.endRealMs });
    expect(after.entries).toEqual([
      expect.objectContaining({ key: "MILL_Ulf.lsj:60:0+4", speaker: "Lae'zel", gameTime: 60, lines: [{ isPlayer: false, text: "You are tired, friend." }] }),
    ]);
  });

  it("tells the answer the player went back to change, in the session where they did", async () => {
    const [asked, find, dice, look, thanks] = talk.lines;
    const evening = (minutes: number, time: number, lines: TalkFixture["lines"]) => save({ ...first, minutes, time, talks: [{ ...talk, lines }] });
    const files = { [savePath("A")]: evening(10, T0, [asked, find, dice, look]), ...gameFiles() };
    const told = async (io: Io, game = again(io)) => (await episodesOf(io, game)).map((e) => e.entries.map((x) => [x.key, x.lines.map((l) => l.text)]));

    // As long as before, and longer; in the same session, the last save alone is right.
    const { io } = setUp(files);
    const [[[, before]]] = (await told(io)) as [[[string, string[]]]];
    io.files.set(savePath("B"), evening(12, T0 + 120, [asked, look, dice, find]));
    const [[[key, after]]] = (await told(io)) as [[[string, string[]]]];
    expect(key).toBe("MILL_Ulf.lsj:60:0");
    expect(after).not.toEqual(before);
    expect(after[0]).toBe(before[0]);

    // Another day, the episode of the first one stays, and each change has a key of its own.
    const { io: later } = setUp(files);
    const [written] = await episodesOf(later);
    later.files.set(savePath("B"), evening(20, T0 + DAY, [asked, look, dice, find]));
    later.files.set(savePath("C"), evening(30, T0 + 2 * DAY, [asked, find, dice, look, thanks]));
    const episodes = await episodesOf(later);
    expect(episodes[0].entries).toEqual(written.entries);
    expect(episodes.map((e) => e.entries.map((x) => x.key))).toEqual([["MILL_Ulf.lsj:60:0"], ["MILL_Ulf.lsj:60:0+1"], ["MILL_Ulf.lsj:60:0+1~2"]]);
  });

  it("tells a conversation from its start in the session where the player answers at last", async () => {
    const evening = (minutes: number, time: number, count: number) =>
      save({ ...first, minutes, time, talks: [{ ...talk, lines: talk.lines.slice(0, count) }] });
    const { io, game } = setUp({ [savePath("A")]: evening(10, T0, 1), [savePath("B")]: evening(20, T0 + DAY, 2), ...gameFiles() });
    expect((await episodesOf(io, game)).map((e) => e.entries.map((x) => [x.key, x.lines.length]))).toEqual([[], [["MILL_Ulf.lsj:60:0", 2]]]);
  });

  it("never gives the hero's name to somebody whose name is not found", async () => {
    const lines: TalkFixture["lines"] = [
      { text: "t_lost", by: "n_nobody" }, { text: "t_thanks", by: "n_nothing", template: SMITH }, { text: "t_think", by: "n_void", isNarrator: true }, { text: "t_find", by: "n_brynja", isPlayer: true },
    ];
    const { io, game } = setUp({ [savePath("A")]: save({ ...first, talks: [{ ...talk, lines }, { ...talk, at: 65, lines: [lines[0], lines[3]] }] }), ...gameFiles() });
    const [two, one] = (await episodesOf(io, game))[0].entries;
    expect(two.speaker).toBe("NPC");
    expect(two.lines.map((l) => l.text)).toEqual([
      "NPC: The bell is gone. Nobody saw it.", "NPC: You are tired, friend.", "Narrator: Something moves in the dark.", "I will find it, or my name is not Brynja.",
    ]);
    expect([one.speaker, one.lines[0].text]).toEqual(["NPC", "The bell is gone. Nobody saw it."]);
  });

  it("does not give what the narrator says to somebody without a name", async () => {
    const lines: TalkFixture["lines"] = [
      { text: "t_lost", by: "" }, { text: "t_think", by: "", isNarrator: true }, { text: "t_thanks", by: "" }, { text: "t_find", by: "n_brynja", isPlayer: true },
    ];
    const { io, game } = setUp({ [savePath("A")]: save({ ...first, talks: [{ ...talk, lines }] }), ...gameFiles() });
    expect((await episodesOf(io, game))[0].entries[0].lines.map((l) => l.text)).toEqual([
      "The bell is gone. Nobody saw it.", "Narrator: Something moves in the dark.", "You are tired, friend.", "I will find it, or my name is not Brynja.",
    ]);
  });

  it("makes a copy that was damaged again, even of the same size, while the game has the save", async () => {
    const { io, game } = setUp();
    await game.backup(io, CAMPAIGN);
    io.files.set(copyPath(ID2), new Uint8Array(save(second).length).fill(7));
    expect((await episodesOf(io)).map((e) => e.isUnreadable)).toEqual([undefined, undefined]);
    expect(await again(io).backup(io, CAMPAIGN)).toMatchObject({ copied: 1 });
    expect(io.files.get(copyPath(ID2))).toEqual(save(second));
    expect(await again(io).backup(io, CAMPAIGN)).toMatchObject({ copied: 0 });
  });

  it("makes a copy that was cut short again, and reads the live save meanwhile", async () => {
    const { io, game } = setUp({ ...saves(), ...gameFiles(), [copyPath(ID2)]: save(second).subarray(0, 600) });
    expect((await game.loadCharacter(io, CAMPAIGN, "en")).saves.map((s) => s.isDialogueUnreadable)).toEqual([undefined, undefined]);
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 2 });
    expect(io.files.get(copyPath(ID2))).toEqual(save(second));
  });

  it("copies the save the story is told from, even just written, and not the one it did without", async () => {
    // The same conversations in the same place: only the last one is needed.
    const { io } = setUp({ [savePath("A")]: save(first), [savePath("B")]: save({ ...first, time: T0 + 120, minutes: 12 }), ...gameFiles() });
    const [{ listDir }, justNow] = [{ ...io }, Date.now() - 2_000];
    io.listDir = async (dir) => (await listDir(dir)).map((e) => ({ ...e, mtimeMs: e.name === "B.lsv" ? justNow : T0 * 1000 }));
    const [shown] = await episodesOf(io);
    await again(io).backup(io, CAMPAIGN);
    const [told] = await episodesOf(io);
    expect([told.id, told.sourceHash]).toEqual([shown.id, shown.sourceHash]);
    expect([...io.files.keys()].filter((p) => p.startsWith(BACKUPS)).map((p) => p.split("\\").pop()!.split("_")[0])).toEqual(["B"]);
  });

  it("never puts together the description of a save and the story of the one that replaces it", async () => {
    const { io, game } = setUp({ [savePath("QuickSave_2")]: save(first), ...gameFiles() });
    await game.listCharacters(io); // its description is known
    io.files.set(savePath("QuickSave_2"), save(second));
    // Its folder was listed just before.
    const stale: Io = { ...io, listDir: async (dir) => (await io.listDir(dir)).map((e) => (e.isDir ? e : { ...e, size: save(first).length })) };
    await expect(episodesOf(stale, game)).rejects.toMatchObject({ info: { code: "noSaves" } });
    expect((await episodesOf(io)).map((e) => e.id)).toEqual([ID2]);
  });

  it("copies a save whose story it does not understand", async () => {
    const strange = pak({ "meta.lsf": new Uint8Array(100), "Globals.lsf": new Uint8Array(100) });
    const { io, game } = setUp({ ...saves(), [savePath("Strange")]: strange, ...gameFiles() });
    // Not even the campaign it belongs to is known.
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 2, skipped: 0 });
    const half = { ...first, time: T0 + 99, minutes: 12 };
    io.files.set(savePath("Half"), pak({ "meta.lsf": lsf(meta(half)), "SaveInfo.json": partyJson(half), "Globals.lsf": new Uint8Array(100) }));
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 1 });
    expect(io.files.has(copyPath(`Half_${half.time}.unknown`))).toBe(true);
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 0 });
    expect((await episodesOf(io)).map((e) => e.id)).toEqual([ID1, ID2]);
  });

  describe("stories kept on disk", () => {
    const MORE_THAN_ITS_DESCRIPTION = save(first).length * 0.75;
    /** The saves whose story was read: the description of each is read every time. */
    const storiesRead = async (io: Io, use: () => Promise<unknown>) => {
      const sizes = new Map<string, number>();
      const { readBytes } = io;
      io.readBytes = async (path, ...range) => {
        const bytes = await readBytes(path, ...range);
        if (path.endsWith(".lsv")) sizes.set(path, (sizes.get(path) ?? 0) + bytes.length);
        return bytes;
      };
      await use().finally(() => void (io.readBytes = readBytes));
      return [...sizes].flatMap(([path, size]) => (size > MORE_THAN_ITS_DESCRIPTION ? [path] : []));
    };

    it("give the same story after a restart, without reading the saves again", async () => {
      const { io, game } = setUp();
      await game.backup(io, CAMPAIGN);
      const view = async () => {
        const { episodes } = await loadView(io, again(io), CAMPAIGN);
        return episodes.map(({ id, sourceHash, entries, progressNew }) => ({ id, sourceHash, entries, progressNew }));
      };
      let before: unknown;
      expect(await storiesRead(io, async () => (before = await view()))).toHaveLength(4);
      let after: unknown;
      expect(await storiesRead(io, async () => (after = await view()))).toEqual([]);
      expect(after).toEqual(before);
      io.files.delete(CACHE);
      expect(await view()).toEqual(before);
    });

    it("are read again once the save is another one, even of the same date and size", async () => {
      const { io } = setUp({ [savePath("QuickSave_2")]: save(second), ...gameFiles() });
      await episodesOf(io);
      const talks = second.talks!.map((t) => ({ ...t, at: t.at + 1 }));
      const other = save({ ...second, talks });
      expect(other.length).toBe(save(second).length);
      io.files.set(savePath("QuickSave_2"), other);
      const known = await hashes(io);
      io.files.delete(CACHE);
      expect(known).toEqual(await hashes(io));
    });

    it("are read again when the file was written since, were it to start the same", async () => {
      const { io } = setUp();
      await episodesOf(io);
      const path = savePath("QuickSave_2");
      const damaged = save(second);
      const listAt = new DataView(damaged.buffer).getUint32(8, true);
      io.files.set(path, damaged.fill(0, listAt - 50, listAt));
      expect(await storiesRead(io, () => episodesOf(io))).toEqual([]);
      const { listDir } = io;
      io.listDir = async (dir) => (await listDir(dir)).map((e) => (e.name === "QuickSave_2.lsv" ? { ...e, mtimeMs: 1 } : e));
      expect(await storiesRead(io, () => episodesOf(io))).toContain(path);
    });

    it("are made again when they are damaged or of another version", async () => {
      const { io } = setUp();
      const expected = await hashes(io);
      const whole = await io.readText(CACHE);
      const others = [["{", 1], ['{"version":"1","content":{}}', 1], [whole!.replace('"stories":{', '"stories":{},"former":{'), 1], [whole!.replace('"version":"1"', '"version":"0"'), 0]] as const;
      for (const [damaged, warned] of others) {
        await io.writeText(CACHE, damaged);
        const warnings: Warning[] = [];
        expect(await withWarnings((w) => warnings.push(w), () => hashes(io))).toEqual(expected);
        expect(warnings.map((w) => w.area)).toEqual(Array.from({ length: warned }, () => "cache"));
        expect(await io.readText(CACHE)).toBe(whole);
      }
    });

    it("do not stop the story when they cannot be written", async () => {
      const { io } = setUp();
      const expected = await hashes(io);
      io.files.delete(CACHE);
      const full: Io = { ...io, writeText: (path, text) => (path === CACHE ? Promise.reject(new Error("disk full")) : io.writeText(path, text)) };
      const warnings: Warning[] = [];
      expect(await withWarnings((w) => warnings.push(w), () => hashes(full))).toEqual(expected);
      expect(warnings.map((w) => w.message)).toEqual(["Cache not written"]);
    });
  });

  it("makes no copy of a save the game replaces meanwhile", async () => {
    const { io, game } = setUp();
    replaceAsCopied(io, "QuickSave_2.lsv");
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 1, skipped: 1 });
    expect(io.files.has(copyPath(ID2))).toBe(false);
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 1, skipped: 1 });
  });

  it("goes on copying when one save cannot be read, and copies it later", async () => {
    const { io, game } = setUp();
    expect(await game.backup(without(io, (p) => p === savePath("QuickSave_2")), CAMPAIGN)).toMatchObject({ copied: 1 });
    expect(await game.backup(io, CAMPAIGN)).toMatchObject({ copied: 1 });
  });

  it("leaves an episode alone while one of its copies cannot be read, or got damaged", async () => {
    const soonAfter = { ...second, time: T0 + 600, minutes: 20 };
    const id2 = saveId("QuickSave_2", soonAfter);
    const { io, game } = setUp({ [savePath("AutoSave_1")]: save(first), [savePath("QuickSave_2")]: save(soonAfter), ...gameFiles() });
    await game.backup(io, CAMPAIGN);
    for (const name of ["AutoSave_1", "QuickSave_2"]) io.files.delete(savePath(name));
    const before = await episodesOf(io);
    expect(before.map((e) => [e.id, e.saves.length, e.isUnreadable])).toEqual([[ID1, 2, undefined]]);
    for (const id of [ID1, id2]) {
      const episodes = await episodesOf(without(io, (p) => p === copyPath(id)), again(io));
      expect(episodes.map((e) => [e.id, e.saves.length, e.isUnreadable])).toEqual([[ID1, 2, true]]);
      const good = io.files.get(copyPath(id))!;
      io.files.set(copyPath(id), good.subarray(0, 100));
      expect((await episodesOf(io)).map((e) => [e.id, e.saves.length])).toEqual([[ID1, 2]]);
      io.files.set(copyPath(id), good);
    }
    expect((await episodesOf(io))[0].sourceHash).toBe(before[0].sourceHash);
  });

  it("leaves an episode alone while a damaged copy in the middle may hold conversations of its own", async () => {
    const at = (i: number): TalkFixture => ({ ...talk, at: i * 60 });
    const evening = (i: number, talks: TalkFixture[]) => ({ ...first, time: T0 + i * 60, minutes: i, talks });
    const damaged = async (logs: TalkFixture[][]) => {
      const fixtures = logs.map((talks, i) => evening((i + 1) * 5, talks));
      const files = fixtures.map((fixture, i) => [copyPath(saveId(`S${i}`, fixture)), save(fixture)] as const);
      const { io } = setUp({ ...Object.fromEntries(files), ...gameFiles() });
      const [whole] = await episodesOf(io);
      io.files.set(files[1][0], new Uint8Array(100));
      const [episode] = await episodesOf(io);
      expect(episode.saves).toHaveLength(3);
      return [episode.isUnreadable, episode.sourceHash === whole.sourceHash];
    };
    // The log of the last save does not go back to the first one's: something was said in between.
    expect(await damaged([[at(1)], [at(2)], [at(3)]])).toEqual([true, false]);
    // It does: the damaged copy had nothing of its own.
    expect(await damaged([[at(1)], [at(1), at(2)], [at(1), at(2), at(3)]])).toEqual([undefined, true]);
  });

  it("finds the copies of a campaign whatever the case of its id and of its folder", async () => {
    const upper = CAMPAIGN.toUpperCase();
    const { io, game } = setUp({ [savePath("AutoSave_1")]: save({ ...first, campaign: upper }), [savePath("QuickSave_2")]: save(second), ...gameFiles() });
    expect((await game.listCharacters(io)).map((c) => [c.id, c.saveCount])).toEqual([[CAMPAIGN, 2]]);
    await game.backup(io, CAMPAIGN);
    for (const name of ["AutoSave_1", "QuickSave_2"]) io.files.delete(savePath(name));
    const before = await hashes(io);
    expect(before.map(([id]) => id)).toEqual([ID1, ID2]);
    for (const id of [ID1, ID2]) {
      io.files.set(copyPath(id).replace(CAMPAIGN, upper), io.files.get(copyPath(id))!);
      io.files.delete(copyPath(id));
    }
    const fresh = again(io);
    expect((await fresh.listCharacters(io)).map((c) => [c.id, c.saveCount])).toEqual([[CAMPAIGN, 2]]);
    expect(await fresh.backupFolders!(io)).toEqual([`${BACKUPS}\\${CAMPAIGN}`]);
    expect(await hashes(io)).toEqual(before);
  });

  it("leaves the last episode alone while the newest save, not copied yet, cannot be read", async () => {
    const soonAfter = { ...second, time: T0 + 600, minutes: 20 };
    const { io, game } = setUp({ [savePath("AutoSave_1")]: save(first), ...gameFiles() });
    await game.backup(io, CAMPAIGN);
    io.files.set(savePath("QuickSave_2"), save(soonAfter));
    // Files are done a few seconds after the time written in the save.
    const dated: Io = { ...io, listDir: async (dir) =>
      (await io.listDir(dir)).map((e) => ({ ...e, mtimeMs: (e.name === "QuickSave_2.lsv" ? soonAfter.time : first.time) * 1000 + 4000 })) };
    expect((await episodesOf(dated)).map((e) => [e.id, e.saves.length, e.isUnreadable])).toEqual([[ID1, 2, undefined]]);
    const isNewest = (p: string) => p === savePath("QuickSave_2");
    expect((await episodesOf(without(dated, isNewest))).map((e) => [e.id, e.isUnreadable])).toEqual([[ID1, true]]);
    // Its description may be read, and not its story.
    const known = again(io);
    await known.listCharacters(dated);
    io.files.delete(CACHE);
    expect((await episodesOf(without(dated, isNewest), known)).map((e) => [e.id, e.isUnreadable])).toEqual([[ID1, true]]);
    // Then its own time tells that it is newer, however soon after the last one it was made.
    io.files.set(savePath("QuickSave_2"), save({ ...soonAfter, time: T0 + 30 }));
    const soon: Io = { ...io, listDir: async (dir) => (await io.listDir(dir)).map((e) => ({ ...e, mtimeMs: (T0 + 34) * 1000 })) };
    const knownToo = again(io);
    await knownToo.listCharacters(soon);
    expect((await episodesOf(without(soon, isNewest), knownToo)).map((e) => e.isUnreadable)).toEqual([true]);
    // The game may still be writing one that is not understood; later on, it is told without it.
    io.files.set(savePath("QuickSave_2"), save(soonAfter).slice(0, 200));
    const states = async (ageMs: number) => {
      const aged: Io = { ...dated, listDir: async (dir) =>
        (await dated.listDir(dir)).map((e) => (e.name === "QuickSave_2.lsv" ? { ...e, mtimeMs: Date.now() - ageMs } : e)) };
      return (await episodesOf(aged)).map((e) => e.isUnreadable);
    };
    expect(await states(2_000)).toEqual([true]);
    expect(await states(60_000)).toEqual([undefined]);
    io.files.set(savePath("QuickSave_2"), save(soonAfter));
    // One that is copied, or older, holds nothing back.
    const isOldest = (p: string) => p === savePath("AutoSave_1");
    expect((await episodesOf(without(dated, isOldest))).map((e) => e.isUnreadable)).toEqual([undefined]);
    await again(io).backup(io, CAMPAIGN);
    expect((await episodesOf(without(dated, isNewest))).map((e) => [e.saves.length, e.isUnreadable])).toEqual([[2, undefined]]);
  });

  it("does without a save whose folder the game removes meanwhile", async () => {
    const { io, game } = setUp();
    const gone = savePath("QuickSave_2").replace(/\\[^\\]*$/, "");
    const removing: Io = { ...io, listDir: async (dir) => (dir === gone ? Promise.reject(new Error("not found")) : io.listDir(dir)) };
    expect(await game.backup(removing, CAMPAIGN)).toMatchObject({ copied: 1 });
    expect((await game.listCharacters(removing)).map((c) => c.saveCount)).toEqual([1]);
  });

  it("does not take back the saves it did without while a copy cannot be read", async () => {
    const at = (minutes: number, time: number, place: string): SaveFixture => ({ ...first, minutes, time, place });
    // The tower is first seen in S1; S2 says nothing more and is not copied.
    const played = [at(10, T0, "MILL_Yard"), at(20, T0 + 600, "MILL_Tower"), at(30, T0 + 1200, "MILL_Yard"), at(40, T0 + DAY, "MILL_Yard"), at(50, T0 + DAY + 600, "MILL_Tower"), at(60, T0 + DAY + 1200, "MILL_Yard")];
    const { io, game } = setUp({ ...Object.fromEntries(played.map((fixture, i) => [savePath(`S${i}`), save(fixture)])), ...gameFiles() });
    await game.backup(io, CAMPAIGN);
    const copies = () => [...io.files.keys()].filter((p) => p.startsWith(BACKUPS)).sort();
    const kept = copies();
    const tower = copyPath(saveId("S1", played[1]));
    expect(kept).toContain(tower);
    expect(kept).not.toContain(copyPath(saveId("S4", played[4])));
    const before = await hashes(io);
    // The game erases the save of the tower.
    io.files.delete(savePath("S1"));
    const good = io.files.get(tower)!;
    const locked = without(io, (p) => p === tower);
    await again(io).backup(locked, CAMPAIGN);
    expect((await hashes(locked))[1]).toEqual(before[1]);
    io.files.set(tower, new Uint8Array(100));
    await again(io).backup(io, CAMPAIGN);
    expect((await hashes(io))[1]).toEqual(before[1]);
    io.files.set(tower, good);
    expect(copies()).toEqual(kept);
    expect(await hashes(io)).toEqual(before);
    // What is played since is still copied.
    io.files.set(tower, new Uint8Array(100));
    const next = at(70, T0 + 2 * DAY, "MILL_Yard");
    io.files.set(savePath("S6"), save(next));
    expect((await again(io).backup(io, CAMPAIGN)).copied).toBe(1);
  });

  it("reads no folder but those of the campaigns", async () => {
    const { io, game } = setUp();
    await expect(game.loadCharacter(io, "..\\elsewhere", "en")).rejects.toMatchObject({ info: { code: "noSaves" } });
  });
});

describe("a long episode of Baldur's Gate 3", () => {
  const entry = (key: string, words: number): DialogueEntry => ({
    key, gameTime: 0, gameDateLabel: "Day 1", speaker: "Ulf",
    lines: [{ isPlayer: false, text: `Begin ${"word ".repeat(words)}end.` }, { isPlayer: true, text: `Answer ${"mine ".repeat(50)}` }],
  });

  it("is left as it is when it fits", () => {
    const entries = [entry("a", 500), entry("b", 10)];
    expect(fittingEntries(entries, 60_000)).toEqual(entries);
  });

  it("fits even when a repeated conversation, counted once, is no longer the same as the one before", () => {
    // The prompt leaves out a conversation that repeats the one before.
    const entries = [entry("a", 400), entry("b", 400), entry("c", 400), entry("d", 300)];
    const whole = formatTranscript(entries, Infinity).length;
    for (let max = 1500; max < whole; max += 100) {
      const size = formatTranscript(fittingEntries(entries, max), Infinity).length;
      expect(size, `within ${max}`).toBeLessThanOrEqual(max);
    }
  });

  it("has its longest conversations cut to their first and last words, never the answers", () => {
    const entries = [entry("a", 1000), entry("b", 10), entry("c", 300)];
    const whole = formatTranscript(entries, Infinity).length;
    const [a, b, c] = fittingEntries(entries, whole - 3000);
    expect([b, c]).toEqual([entries[1], entries[2]]);
    expect(a.lines[1]).toEqual(entries[0].lines[1]);
    expect(a.lines[0].text).toMatch(/^Begin .*word \[…\] word.*end\.$/);
    expect(formatTranscript([a, b, c], Infinity).length).toBeLessThanOrEqual(whole - 3000);
  });

  /** Many short lines, which cutting each of them down leaves as they are. */
  const chatter = (key: string, count: number): DialogueEntry => ({
    key, gameTime: 0, gameDateLabel: "Day 1", speaker: "Ulf",
    lines: Array.from({ length: count }, (_, i) => ({ isPlayer: i % 2 === 1, text: `${key} says ${i}, and not much more.` })),
  });

  it("keeps the beginning and the end of conversations made of many short lines", () => {
    const entries = [chatter("a", 60), chatter("b", 8), chatter("c", 40)];
    const whole = formatTranscript(entries, Infinity).length;
    const [a, b, c] = fittingEntries(entries, whole - 1000);
    expect([b, c]).toEqual([entries[1], entries[2]]);
    expect(a.lines).toEqual([...entries[0].lines.slice(0, 10), { isPlayer: false, text: "[…]" }, ...entries[0].lines.slice(-10)]);
  });

  it("always fits, down to leaving out the shortest conversations", () => {
    const entries = Array.from({ length: 30 }, (_, i) => chatter(`talk ${i}`, 4 + (i % 3)));
    const whole = formatTranscript(entries, Infinity).length;
    for (let max = 0; max < whole; max += 250) {
      const fitted = fittingEntries(entries, max);
      expect(formatTranscript(fitted, Infinity).length, `within ${max}`).toBeLessThanOrEqual(max);
      // Which ones have no lines depends on the texts, hence on the language: the episode has them all.
      expect(fitted.map((e) => e.key)).toEqual(entries.map((e) => e.key));
    }
    const told = fittingEntries(entries, 1000).map((e) => e.lines.length);
    expect(told.every((count) => count === 0 || count > 4)).toBe(true);
    expect(told.some((count) => count > 0)).toBe(true);
    expect(formatTranscript(fittingEntries(entries, 0), Infinity)).toBe("");
    // Nor is the name of who spoke given alone.
    expect(formatTranscript([entries[0], { ...entries[1], lines: [] }, entries[2]])).toBe(formatTranscript([entries[0], entries[2]]));
  });

  it("leaves out of the text what it has no room for, and keeps its end", async () => {
    const lines: TalkFixture["lines"] = [{ text: "t_lost", by: "n_ulf" }, { text: "t_find", by: "n_brynja", isPlayer: true }];
    const talks = Array.from({ length: 900 }, (_, i): TalkFixture => ({ ...talk, file: `T${i}`, at: i, lines: i % 2 ? lines : [...lines].reverse() }));
    const { io, game } = setUp({ [savePath("A")]: save({ ...first, talks: [...talks, { ...talk, file: "End", at: 950 }] }), ...gameFiles() });
    const [{ entries }] = await episodesOf(io, game);
    expect(entries.length).toBe(901);
    expect(entries.filter((e) => e.lines.length === 0).length).toBeGreaterThan(0);
    expect(entries.at(-1)?.key).toBe("End.lsj:950:0");
    expect(entries.at(-1)?.lines.length).toBeGreaterThan(0);
    expect(formatTranscript(entries)).not.toContain("transcript truncated");
  });
});

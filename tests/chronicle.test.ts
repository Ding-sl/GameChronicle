import { describe, expect, it } from "vitest";
import { correctEpisode, countEpisodesToWrite, isKeptCorrection, loadView, restoreEpisodeVersion, withChronicle, withEpisodeNote, UpdateCancelled, updateChronicle, type Progress } from "../src/core/chronicle";
import type { Io } from "../src/core/io";
import { LANGUAGES, type Localized } from "../src/core/language";
import { CHAPTER_SCHEMA, EPISODE_SCHEMA, STATUS_SCHEMA } from "../src/core/prompts";
import { loadChronicle, saveChronicle, saveDismissed, saveNotes, saveTodos, sha256 } from "../src/core/store";
import { dismissThread } from "../src/core/threads";
import type { CharacterData, Death, DialogueEntry, GameModule } from "../src/core/types";

const MIN = 60_000;

function memoryIo(runClaude: Io["runClaude"]): Io {
  const files = new Map<string, string>();
  return {
    homeDir: "H:",
    dataDir: "D:",
    listDir: async () => [],
    readBytes: async () => new Uint8Array(),
    readText: async (p) => files.get(p) ?? null,
    writeText: async (p, t) => void files.set(p, t),
    copyFile: async () => true,
    exists: async (p) => files.has(p),
    runClaude,
  };
}

const data: CharacterData = {
  character: { id: "C", name: "Hero", level: 1, location: "Here", lastPlayedMs: 0, saveCount: 2 },
  saves: [
    { file: "A", realTimeMs: 0, playtimeSec: 600, level: 1, location: "Here" },
    { file: "B", realTimeMs: 300 * MIN, playtimeSec: 1200, level: 2, location: "There" },
  ],
  historyBySave: new Map(),
};

const game: GameModule = {
  id: "test",
  name: "Test",
  tagline: Object.fromEntries(LANGUAGES.map((l) => [l, ""])) as Localized,
  settingFields: [],
  resolveFolders: async () => ({}),
  detect: async () => true,
  listCharacters: async () => [data.character],
  backup: async () => ({ copied: 0, skipped: 0, backupDir: "" }),
  backupFolders: async () => [],
  loadCharacter: async () => data,
};

/** Options shared by every update below. */
const base = { writer: { service: "claude", model: "m" }, language: "en", onProgress: () => {} } as const;

const answer = (title: string) =>
  ({ title, summary: "…", whereNow: "ici", openThreads: [] }) as unknown;

describe("updateChronicle", () => {
  it("writes every episode then the status", async () => {
    const io = memoryIo(async () => answer("v1"));
    const view = await updateChronicle(io, game, "C", { ...base, full: false });
    expect(view.episodes.map((e) => e.text?.title)).toEqual(["v1", "v1"]);
    expect(view.chronicle.status?.whereNow).toBe("ici");
  });

  it("reports what was written and how long it took", async () => {
    const io = memoryIo(async () => answer("v1"));
    const events: Progress[] = [];
    await updateChronicle(io, game, "C", { ...base, full: false, onProgress: (p) => events.push(p) });
    const done = events.at(-1);
    expect(done).toMatchObject({ step: "done", written: 2, wroteStatus: true });
    expect(done?.step === "done" && done.durationMs).toBeGreaterThanOrEqual(0);
    const again: Progress[] = [];
    await updateChronicle(io, game, "C", { ...base, full: false, onProgress: (p) => again.push(p) });
    expect(again.at(-1)).toMatchObject({ step: "done", written: 0, wroteStatus: false });
  });

  it("counts the episodes left to write, which a copy of the saves leaves as they are", async () => {
    const io = memoryIo(async () => answer("v1"));
    const toWrite = async () => countEpisodesToWrite((await loadView(io, game, "C")).episodes);
    expect(await toWrite()).toBe(2);
    await updateChronicle(io, game, "C", { ...base, full: false, isBackupOnly: true });
    expect(await toWrite()).toBe(2);
    await updateChronicle(io, game, "C", { ...base, full: false });
    expect(await toWrite()).toBe(0);
  });

  it("counts an episode whose note changed, as a reload would", async () => {
    const io = memoryIo(async () => answer("v1"));
    const view = await updateChronicle(io, game, "C", { ...base, full: false });
    const edited = await withEpisodeNote(view.episodes[0], "sold the claw");
    expect(countEpisodesToWrite([edited, view.episodes[1]])).toBe(1);
    await saveNotes(io, "test", "C", { [edited.id]: "sold the claw" });
    expect((await loadView(io, game, "C", "en")).episodes[0].sourceHash).toBe(edited.sourceHash);
    expect((await withEpisodeNote(edited, "")).isOutdated).toBe(false);
  });

  it("keeps the previous text of a rewritten episode, with the model that wrote it", async () => {
    let title = "v1";
    const io = memoryIo(async () => answer(title));
    await updateChronicle(io, game, "C", { ...base, full: false });
    title = "v2";
    const view = await updateChronicle(io, game, "C", { ...base, full: true, writer: { service: "claude", model: "opus" } });
    expect(view.episodes.map((e) => e.text?.model)).toEqual(["opus", "opus"]);
    expect(Object.values(view.chronicle.history ?? {}).map((h) => h.map((v) => `${v.title}/${v.model}`))).toEqual([
      ["v1/m"],
      ["v1/m"],
    ]);
  });

  it("puts an earlier version back until the episode changes", async () => {
    let title = "v1";
    const io = memoryIo(async () => answer(title));
    await updateChronicle(io, game, "C", { ...base, full: false });
    title = "v2";
    const view = await updateChronicle(io, game, "C", { ...base, full: true });
    const chronicle = await restoreEpisodeVersion(io, "test", "C", view.episodes[0], 0);
    expect(chronicle.episodes[view.episodes[0].id].title).toBe("v1");
    const after = await updateChronicle(io, game, "C", { ...base, full: false });
    expect(after.episodes.map((e) => e.text?.title)).toEqual(["v1", "v2"]);
    expect(after.episodes[0].isOutdated).toBe(false);
  });

  it("writes in the chosen language and records it with each text", async () => {
    const prompts: string[] = [];
    const io = memoryIo(async (request) => {
      prompts.push(`${request.systemPrompt}\n${request.prompt}`);
      return answer("v1");
    });
    const view = await updateChronicle(io, game, "C", { ...base, full: false, language: "pt-BR" });
    expect(prompts).toHaveLength(3);
    for (const prompt of prompts) expect(prompt).toContain("Brazilian Portuguese");
    expect(view.episodes.map((e) => e.text?.language)).toEqual(["pt-BR", "pt-BR"]);
    expect(view.chronicle.status?.language).toBe("pt-BR");
  });

  it("leaves existing texts alone when only the writing language changes", async () => {
    let calls = 0;
    const io = memoryIo(async () => {
      calls++;
      return answer("v1");
    });
    await updateChronicle(io, game, "C", { ...base, full: false, language: "fr" });
    const before = calls;
    const view = await updateChronicle(io, game, "C", { ...base, full: false, language: "ru" });
    expect(calls).toBe(before);
    expect(view.episodes.map((e) => e.text?.language)).toEqual(["fr", "fr"]);
  });

  it("shows the to-do list but never rewrites it", async () => {
    const io = memoryIo(async () => answer("v1"));
    const todos = [{ id: "t1", text: "Rapporter la griffe d'or", episodeId: "A", createdAt: "2026-12-09T20:00:00.000Z" }];
    await saveTodos(io, "test", "C", todos);
    const before = await io.readText("D:\\test\\C\\todos.json");
    const view = await updateChronicle(io, game, "C", { ...base, full: true });
    expect(view.todos).toEqual(todos);
    expect(await io.readText("D:\\test\\C\\todos.json")).toBe(before);
  });

  it("recalls the removed threads without rewriting for them, and forgets them on a full rewrite", async () => {
    const prompts: string[] = [];
    const io = memoryIo(async (request) => {
      prompts.push(request.prompt);
      return { title: "t", summary: "…", whereNow: "ici", openThreads: ["Sell the claw"] };
    });
    await updateChronicle(io, game, "C", { ...base, full: false });
    const removed = dismissThread([], { text: "Sell the claw" });
    await saveDismissed(io, "test", "C", removed);
    const count = prompts.length;
    await updateChronicle(io, game, "C", { ...base, full: false });
    expect(prompts).toHaveLength(count);

    await saveNotes(io, "test", "C", { A: "sold the claw" });
    const updated = await updateChronicle(io, game, "C", { ...base, full: false });
    expect(prompts.at(-1)).toContain("LEADS THE PLAYER REMOVED");
    expect(updated.dismissed).toEqual(removed);
    // Given again all the same, though nothing was played since.
    expect(updated.chronicle.status?.openThreads).toEqual([]);

    const rewritten = await updateChronicle(io, game, "C", { ...base, full: true });
    expect(prompts.at(-1)).not.toContain("LEADS THE PLAYER REMOVED");
    expect(rewritten.dismissed).toEqual([]);
  });

  it("keeps the removed threads when a full rewrite is stopped", async () => {
    const controller = new AbortController();
    const io = memoryIo(async () => {
      controller.abort();
      return answer("v1");
    });
    const removed = dismissThread([], { text: "Sell the claw" });
    await saveDismissed(io, "test", "C", removed);
    const stopped = updateChronicle(io, game, "C", { ...base, full: true, signal: controller.signal });
    await expect(stopped).rejects.toBeInstanceOf(UpdateCancelled);
    expect((await loadView(io, game, "C")).dismissed).toEqual(removed);
  });

  it("keeps the removed threads when stopped while the status is being saved", async () => {
    const controller = new AbortController();
    const io = memoryIo(async () => answer("v1"));
    await saveDismissed(io, "test", "C", dismissThread([], { text: "Sell the claw" }));
    const writeText = io.writeText;
    io.writeText = async (path, text) => {
      await writeText(path, text);
      if (path.endsWith("chronicle.json") && text.includes('"status"')) controller.abort();
    };
    const stopped = updateChronicle(io, game, "C", { ...base, full: true, signal: controller.signal });
    await expect(stopped).rejects.toBeInstanceOf(UpdateCancelled);
    const view = await loadView(io, game, "C");
    expect(view.dismissed).toHaveLength(1);
    expect(view.chronicle.status).toBeUndefined();
  });

  it("keeps at most 3 open threads when the quest journal is known", async () => {
    const withJournal: GameModule = {
      ...game,
      readJournals: async (_io, _id, files) =>
        new Map(files.map((f) => [f, [{ id: "Q", name: "Quest", status: "active" as const, objectives: [] }]])),
    };
    const threads = ["1", "2", "3", "4", "5"];
    const io = memoryIo(async () => ({ title: "t", summary: "…", whereNow: "ici", openThreads: threads }));
    const view = await updateChronicle(io, withJournal, "C", { ...base, full: false });
    expect(view.chronicle.status?.openThreads).toEqual(["1", "2", "3"]);
  });

  it("gives each episode the progress that appeared during it, in the writing language", async () => {
    const languages: string[] = [];
    let quest = "started";
    const withProgress: GameModule = {
      ...game,
      readProgress: async (_io, _id, files, language) => {
        languages.push(language);
        return new Map(files.map((f) => [f, [
          { id: "intro", text: "Quest completed: «Intro»" },
          ...(f === "B" ? [{ id: `main:${quest}`, text: `Quest ${quest}: «Main»`, detail: "Game text", isOngoing: true }] : []),
        ]]));
      },
    };
    const prompts: { prompt: string; systemPrompt: string }[] = [];
    const io = memoryIo(async (request) => {
      prompts.push(request);
      return answer("t");
    });
    const view = await updateChronicle(io, withProgress, "C", { ...base, full: false, language: "fr" });
    expect(languages.every((l) => l === "fr")).toBe(true);
    expect(view.episodes.map((e) => e.progressNew?.map((p) => p.id))).toEqual([["intro"], ["main:started"]]);
    expect(prompts[0].systemPrompt).toContain("game's progress");
    expect(prompts[0].prompt).toContain("GAME PROGRESS DURING THIS EPISODE");
    expect(prompts[1].prompt).toContain("- Quest started: «Main»\n  Game text: Game text");
    expect(prompts[1].prompt).not.toContain("«Intro»");
    expect(prompts[2].prompt).toContain("QUESTS UNDER WAY AT THE LAST SAVE");

    // New progress in a save makes its episode outdated; nothing else.
    quest = "completed";
    const again = await updateChronicle(io, withProgress, "C", { ...base, full: false, language: "fr" });
    expect(prompts.length).toBe(5);
    expect(again.episodes[1].text?.title).toBe("t");
  });

  it("keeps the prompts of games without progress unchanged", async () => {
    const prompts: string[] = [];
    const io = memoryIo(async (request) => {
      prompts.push(request.systemPrompt);
      return answer("t");
    });
    await updateChronicle(io, game, "C", { ...base, full: false });
    expect(prompts[0]).toContain("Your material is a transcript of dialogue extracted from the saves.");
    expect(prompts[0]).not.toContain("game's progress");
  });

  it("restores the previous chronicle when stopped mid-way", async () => {
    let title = "v1";
    let calls = 0;
    const abort = new AbortController();
    const io = memoryIo(async () => {
      calls++;
      if (calls === 4) abort.abort(); // second episode of the full rewrite
      return answer(title);
    });
    await updateChronicle(io, game, "C", { ...base, full: false });
    title = "v2";
    await expect(
      updateChronicle(io, game, "C", { ...base, full: true, signal: abort.signal }),
    ).rejects.toBeInstanceOf(UpdateCancelled);
    const restored = await loadChronicle(io, "test", "C");
    expect(Object.values(restored.episodes).map((e) => e.title)).toEqual(["v1", "v1"]);
  });
});

describe("chapters", () => {
  /** One save per session, five hours apart: one episode per save. */
  const sessions = (count: number): CharacterData => ({
    ...data,
    saves: Array.from({ length: count }, (_, i) => ({
      file: `S${String(i + 1).padStart(2, "0")}`,
      realTimeMs: i * 300 * MIN,
      playtimeSec: (i + 1) * 600,
      level: 1,
      location: "Here",
    })),
  });
  const gameWith = (count: number): GameModule => ({ ...game, loadCharacter: async () => sessions(count) });

  it("sums up a chapter once an episode follows it, and tells it in its place afterwards", async () => {
    const calls: { kind: string; prompt: string }[] = [];
    const io = memoryIo(async (request) => {
      const kind = request.jsonSchema === CHAPTER_SCHEMA ? "chapter" : request.jsonSchema === STATUS_SCHEMA ? "status" : "episode";
      calls.push({ kind, prompt: request.prompt });
      return answer(kind === "chapter" ? "Chapitre" : "e");
    });
    const view = await updateChronicle(io, gameWith(12), "C", { ...base, full: false });
    expect(calls.map((c) => c.kind)).toEqual([
      ...Array(10).fill("episode"),
      "chapter",
      "episode",
      "episode",
      "status",
    ]);
    expect(view.chronicle.chapters?.["1"]).toMatchObject({ title: "Chapitre", model: "m" });
    const episode11 = calls[11].prompt;
    expect(episode11).toContain("Chapter 1 (episodes 1 to 10) — Chapitre");
    expect(episode11).not.toContain("Episode 3 —");
    expect(calls[13].prompt).toContain("Chapter 1 (episodes 1 to 10)");

    calls.length = 0;
    await updateChronicle(io, gameWith(12), "C", { ...base, full: false });
    expect(calls).toEqual([]);
  });

  it("leaves the chapter in progress without a summary", async () => {
    const kinds: unknown[] = [];
    const io = memoryIo(async (request) => {
      kinds.push(request.jsonSchema);
      return answer("e");
    });
    const view = await updateChronicle(io, gameWith(10), "C", { ...base, full: false });
    expect(kinds).not.toContain(CHAPTER_SCHEMA);
    expect(view.chronicle.chapters).toBeUndefined();
  });

  it("keeps the chapters while the game's files are missing, with a session too short to be told", async () => {
    let isMissing = false;
    // Two whole chapters: the second would hold other episodes.
    const { saves } = sessions(24);
    const SHORT = saves[4].file;
    const EPISODES = 23;
    const line: DialogueEntry = { key: "hello", gameTime: 1, gameDateLabel: "", lines: [{ isPlayer: false, text: "Hello." }] };
    const gameOf = (entries: DialogueEntry[]): GameModule => ({
      ...game,
      loadCharacter: async () => ({
        ...data,
        saves: saves.map((s, i) => ({
          ...s,
          playtimeSec: i < 4 ? s.playtimeSec! : s.playtimeSec! - 570,
          ...(isMissing ? { isDialogueUnreadable: true } : {}),
        })),
        historyBySave: isMissing ? new Map() : new Map(saves.slice(4).map((s) => [s.file, entries])),
      }),
    });
    const silent = gameOf([]);
    let calls = 0;
    const io = memoryIo(async () => (calls++, answer("e")));
    await updateChronicle(io, silent, "C", { ...base, full: false });
    expect(calls).toBe(EPISODES + 2 + 1);
    for (isMissing of [true, false]) {
      const view = await updateChronicle(io, silent, "C", { ...base, full: false });
      expect(view.episodes.map((e) => e.number)).toEqual(Array.from({ length: EPISODES }, (_, i) => i + 1));
      expect(view.episodes.every((e) => e.id !== SHORT && e.text)).toBe(true);
    }
    expect(calls).toBe(EPISODES + 2 + 1);

    // A note is not hidden.
    isMissing = true;
    await saveNotes(io, game.id, "C", { [SHORT]: "I lost my way." });
    expect((await loadView(io, silent, "C")).episodes.map((e) => e.id)).toContain(SHORT);
    await saveNotes(io, game.id, "C", {});

    // Nor is an episode told for its dialogue.
    isMissing = false;
    const talking = gameOf([line]);
    await updateChronicle(io, talking, "C", { ...base, full: false });
    const told = calls;
    isMissing = true;
    const view = await updateChronicle(io, talking, "C", { ...base, full: false });
    expect(view.episodes).toHaveLength(EPISODES + 1);
    expect(view.episodes[4]).toMatchObject({ id: SHORT, number: 5, text: { title: "e" }, isOutdated: false });
    expect(calls).toBe(told);
  });

  it("keeps the text of an episode whose last lines may be given up, and writes it when it only has a note", async () => {
    const line = (key: string): DialogueEntry => ({ key, gameTime: 1, gameDateLabel: "", lines: [{ isPlayer: false, text: key }] });
    const [talk, smith] = [line("talk"), line("smith")];
    let isNewestRead = true;
    const reloaded: GameModule = {
      ...game,
      loadCharacter: async () => ({
        ...data,
        // "smith" is missing from the newest save: it was given up by loading the first one.
        saves: [...data.saves, { ...data.saves[1], file: "D", realTimeMs: 600 * MIN, playtimeSec: 1800, ...(isNewestRead ? {} : { isDialogueUnreadable: true }) }],
        historyBySave: new Map(Object.entries({ A: [talk], B: [talk, smith], ...(isNewestRead && { D: [talk] }) })),
      }),
    };
    const titles = async (io: Io) => (await updateChronicle(io, reloaded, "C", { ...base, full: false })).episodes.map((e) => e.text?.title);
    let title = "v1";
    const io = memoryIo(async () => answer(title));
    await titles(io);
    title = "v2";
    isNewestRead = false;
    expect(await titles(io)).toEqual(["v1", "v1", "v1"]);

    const noted = memoryIo(async () => answer(title));
    await saveNotes(noted, game.id, "C", { B: "I sold the claw." });
    expect(await titles(noted)).toEqual(["v2", "v2", undefined]);
  });

  it("writes nothing when the only session is too short to be told", async () => {
    for (const isDialogueUnreadable of [true, false]) {
      const short: GameModule = {
        ...game,
        loadCharacter: async () => ({ ...data, saves: [{ ...data.saves[0], playtimeSec: 60, isDialogueUnreadable }] }),
      };
      let calls = 0;
      const io = memoryIo(async () => (calls++, answer("e")));
      for (const full of [false, true]) {
        const view = await updateChronicle(io, short, "C", { ...base, full });
        expect(view.episodes).toEqual([]);
        expect(view.chronicle.status).toBeUndefined();
      }
      expect(calls).toBe(0);
    }
  });
});

it("shows a text restored and a note typed while the saves are being read", async () => {
  let title = "v1";
  const io = memoryIo(async () => answer(title));
  await updateChronicle(io, game, "C", { ...base, full: true });
  title = "v2";
  const before = await updateChronicle(io, game, "C", { ...base, full: true });
  const notes = { B: "Brynja lied." };
  const slow: GameModule = {
    ...game,
    readDeaths: async () => {
      await restoreEpisodeVersion(io, "test", "C", before.episodes[0], 0);
      await saveNotes(io, "test", "C", notes);
      return new Map();
    },
  };
  const view = await loadView(io, slow, "C");
  expect(view.episodes.map((e) => e.text?.title)).toEqual(["v1", "v2"]);
  expect(view.notes).toEqual(notes);
});

describe("unreadable material", () => {
  /** A game with progress whose saves in `unreadable` cannot be read, or none ("all"). */
  function progressGame(saves = data.saves) {
    const state = { unreadable: new Set<string>(), saves };
    const progress: GameModule = {
      ...game,
      loadCharacter: async () => ({ ...data, saves: state.saves }),
      readProgress: async (_io, _id, files) => {
        if (state.unreadable.has("all")) throw new Error("unknown layout");
        return new Map(
          files.filter((f) => !state.unreadable.has(f)).map((f) => {
            const rank = state.saves.findIndex((s) => s.file === f);
            return [f, state.saves.slice(0, rank + 1).map((s) => ({ id: s.file, text: `Mission ${s.file}` }))];
          }),
        );
      },
    };
    return { state, progress };
  }
  /** Counts the calls; each answer is numbered. */
  function countingIo() {
    const prompts: string[] = [];
    const io = memoryIo(async (request) => {
      prompts.push(request.prompt);
      return answer(`v${prompts.length}`);
    });
    return { io, prompts };
  }
  const session = (file: string, rank: number) => ({
    file,
    realTimeMs: rank * 300 * MIN,
    playtimeSec: (rank + 1) * 600,
    level: 1,
    location: "Here",
  });
  const updated = { ...base, full: false };

  it("rewrites nothing, and shows the texts as up to date", async () => {
    const { state, progress } = progressGame();
    const { io, prompts } = countingIo();
    await updateChronicle(io, progress, "C", updated);
    const before = await loadChronicle(io, "test", "C");
    const calls = prompts.length;
    for (const unreadable of ["all", "A", "B"]) {
      state.unreadable = new Set([unreadable]);
      const view = await updateChronicle(io, progress, "C", updated);
      expect(view.episodes.some((e) => e.isUnreadable)).toBe(true);
      expect(view.episodes.map((e) => e.isOutdated)).toEqual([false, false]);
      expect(view.isStatusOutdated).toBe(false);
    }
    state.unreadable = new Set();
    const view = await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(calls);
    expect(view.episodes.some((e) => e.isUnreadable)).toBe(false);
    expect(await loadChronicle(io, "test", "C")).toEqual(before);
  });

  it("does not count the whole game as new when the save before the episode is unreadable", async () => {
    const { state, progress } = progressGame();
    state.unreadable = new Set(["A"]);
    const { io } = countingIo();
    const view = await loadView(io, progress, "C");
    expect(view.episodes.map((e) => [e.isUnreadable, e.progressNew])).toEqual([[true, undefined], [true, undefined]]);
  });

  it("does not count an episode that cannot be read among those left to write", async () => {
    const { state, progress } = progressGame();
    state.unreadable = new Set(["all"]);
    const { io } = countingIo();
    expect(countEpisodesToWrite((await loadView(io, progress, "C")).episodes)).toBe(0);
  });

  it("waits to write a new episode, and the status, until its facts can be read", async () => {
    const { state, progress } = progressGame([session("A", 0)]);
    const { io, prompts } = countingIo();
    await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(2);
    state.saves = [session("A", 0), session("B", 1)];
    state.unreadable = new Set(["B"]);
    const waiting = await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(2);
    expect(waiting.episodes[1].text).toBeUndefined();

    state.unreadable = new Set();
    const view = await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(4);
    expect(prompts[2]).toContain("- Mission B");
    expect(view.episodes[1].text?.title).toBe("v3");
  });

  it("applies a note once the episode can be read again", async () => {
    const { state, progress } = progressGame();
    const { io, prompts } = countingIo();
    await updateChronicle(io, progress, "C", updated);
    const calls = prompts.length;
    await saveNotes(io, "test", "C", { A: "Brynja a menti." });
    state.unreadable = new Set(["all"]);
    await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(calls);
    state.unreadable = new Set();
    await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(calls + 2); // the episode and the status
  });

  it("goes on with the next episodes, and comes back to the one that waited", async () => {
    const saves = ["A", "B", "C", "D"].map(session);
    const { state, progress } = progressGame(saves);
    state.unreadable = new Set(["B"]);
    const { io, prompts } = countingIo();
    const view = await updateChronicle(io, progress, "C", updated);
    // B, and C which is told against it, wait.
    expect(view.episodes.map((e) => e.text !== undefined)).toEqual([true, false, false, true]);
    expect(view.chronicle.status).toBeDefined();
    const calls = prompts.length;
    await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(calls);
    state.unreadable = new Set();
    const after = await updateChronicle(io, progress, "C", updated);
    expect(after.episodes.every((e) => e.text)).toBe(true);
    expect(after.episodes[3].text).toEqual(view.episodes[3].text);
  });

  it("keeps the unreadable episodes when everything is regenerated", async () => {
    const { state, progress } = progressGame(["A", "B", "C"].map(session));
    const { io } = countingIo();
    const before = await updateChronicle(io, progress, "C", updated);
    state.unreadable = new Set(["C"]);
    const view = await updateChronicle(io, progress, "C", { ...base, full: true });
    const changed = view.episodes.map((e, i) => e.text?.title !== before.episodes[i].text?.title);
    expect(changed).toEqual([true, true, false]);
    expect(view.chronicle.status).toEqual(before.chronicle.status);
  });

  it("holds the summary of a chapter with an episode left to write", async () => {
    const saves = Array.from({ length: 11 }, (_, i) => session(`S${String(i + 1).padStart(2, "0")}`, i));
    const { state, progress } = progressGame(saves);
    state.unreadable = new Set(["S05"]);
    const { io } = countingIo();
    expect((await updateChronicle(io, progress, "C", updated)).chronicle.chapters).toBeUndefined();
    state.unreadable = new Set();
    expect((await updateChronicle(io, progress, "C", updated)).chronicle.chapters?.["1"]).toBeDefined();
  });

  it("does not make a version restored meanwhile look outdated", async () => {
    const { state, progress } = progressGame();
    const { io, prompts } = countingIo();
    await updateChronicle(io, progress, "C", updated);
    await updateChronicle(io, progress, "C", { ...base, full: true });
    state.unreadable = new Set(["all"]);
    const view = await loadView(io, progress, "C");
    await restoreEpisodeVersion(io, "test", "C", view.episodes[0], 0);
    state.unreadable = new Set();
    const calls = prompts.length;
    const after = await updateChronicle(io, progress, "C", updated);
    expect(prompts).toHaveLength(calls);
    expect(after.episodes[0].text?.title).toBe("v1");
  });

  it("protects the episodes whose dialogue cannot be read", async () => {
    const entry = { key: "k", gameTime: 1, gameDateLabel: "", lines: [{ text: "Hello", isPlayer: false }] };
    let isReadable = true;
    const talking: GameModule = {
      ...game,
      loadCharacter: async () =>
        isReadable
          ? { ...data, historyBySave: new Map([["B", [entry]]]) }
          : { ...data, saves: data.saves.map((s) => ({ ...s, isDialogueUnreadable: true })) },
    };
    const { io, prompts } = countingIo();
    await updateChronicle(io, talking, "C", updated);
    const calls = prompts.length;
    isReadable = false;
    const view = await updateChronicle(io, talking, "C", updated);
    expect(prompts).toHaveLength(calls);
    expect(view.episodes.map((e) => e.isUnreadable)).toEqual([true, true]);
  });
});

describe("corrections", () => {
  const mine = { title: "Mine", summary: "You struck him down." };

  /** A chronicle of `count` episodes, and every call made since. */
  async function begun(count = 2) {
    const calls: { schema: object; prompt: string }[] = [];
    const io = memoryIo(async ({ jsonSchema, prompt }) => {
      calls.push({ schema: jsonSchema, prompt });
      return answer(`by the model ${calls.length}`);
    });
    const saves = Array.from({ length: count }, (_, i) => ({
      file: `S${i}`, realTimeMs: i * 300 * MIN, playtimeSec: (i + 1) * 600, level: 1, location: "Here",
    }));
    const played: GameModule = { ...game, loadCharacter: async () => ({ ...data, saves: [...saves] }) };
    const view = await updateChronicle(io, played, "C", { ...base, full: false });
    calls.length = 0;
    /** Corrects an episode, from the text it had at first. */
    const correct = async (index: number, text = mine) => {
      const { id, text: first } = view.episodes[index];
      return correctEpisode(io, "test", "C", id, { ...text, source: first! });
    };
    const update = (options: { full?: boolean; isCorrectionOnly?: boolean; signal?: AbortSignal; onProgress?: (p: Progress) => void } = {}) =>
      updateChronicle(io, played, "C", { ...base, full: false, ...options });
    return { io, played, saves, view, calls, correct, update };
  }

  it("saves the player's text and keeps the one it replaces", async () => {
    const { view, correct } = await begun();
    const next = withChronicle(view, (await correct(1, { title: " Mine ", summary: "You struck him down.\n" }))!);
    expect(next.episodes[1].text).toMatchObject({ ...mine, correction: mine });
    expect(next.episodes[1].text?.model).toBeUndefined();
    expect(next.episodes[1].isOutdated).toBe(false);
    expect(next.chronicle.history?.[view.episodes[1].id]).toHaveLength(1);
  });

  it("changes nothing for the same text, and refuses an empty one", async () => {
    const { view, correct } = await begun();
    const { title, summary } = view.episodes[0].text!;
    expect(await correct(0, { title, summary })).toBeNull();
    await expect(correct(0, { title: "Mine", summary: "  " })).rejects.toThrow();
  });

  it("rewrites the status alone, from the corrected text, without copying the saves", async () => {
    const { view, calls, correct, update } = await begun();
    await correct(1);
    const events: Progress[] = [];
    const after = await update({ isCorrectionOnly: true, onProgress: (p) => events.push(p) });
    expect(calls.map((c) => c.schema)).toEqual([STATUS_SCHEMA]);
    expect(calls[0].prompt).toContain("You struck him down.\n(The player corrected this episode");
    expect(events.map((p) => p.step)).toEqual(["status", "done"]);
    expect(events.at(-1)).toMatchObject({ written: 0, wroteStatus: true, backup: undefined });
    expect(after.episodes[0].text).toEqual(view.episodes[0].text);
    calls.length = 0;
    await update();
    expect(calls).toEqual([]);
  });

  it("leaves the episodes waiting to be written alone", async () => {
    const { calls, saves, correct, update } = await begun();
    saves.push({ file: "new", realTimeMs: 900 * MIN, playtimeSec: 9000, level: 1, location: "Here" });
    await correct(0);
    const after = await update({ isCorrectionOnly: true });
    expect(calls.map((c) => c.schema)).toEqual([STATUS_SCHEMA]);
    expect(countEpisodesToWrite(after.episodes)).toBe(1);
  });

  it("rewrites the summary of the corrected episode's chapter, and no other", async () => {
    const { calls, correct, update } = await begun(21);
    await correct(3);
    await update({ isCorrectionOnly: true });
    expect(calls.map((c) => c.schema)).toEqual([CHAPTER_SCHEMA, STATUS_SCHEMA]);
    expect(calls[0].prompt).toContain("CHAPTER 1 TO SUM UP");
    expect(calls[0].prompt).toContain("You struck him down.");
  });

  it("keeps the correction when stopped", async () => {
    const { io, played, correct, update } = await begun();
    await correct(0);
    const abort = new AbortController();
    abort.abort();
    await expect(update({ isCorrectionOnly: true, signal: abort.signal })).rejects.toBeInstanceOf(UpdateCancelled);
    const view = await loadView(io, played, "C", "en");
    expect(view.episodes[0].text).toMatchObject(mine);
    expect(view.isStatusOutdated).toBe(true);
  });

  it("keeps the player's text word for word when everything is regenerated", async () => {
    const { view, calls, correct, update } = await begun();
    await correct(0);
    const after = await update({ full: true });
    expect(calls.filter((c) => c.schema === EPISODE_SCHEMA)).toHaveLength(1);
    expect(after.episodes[0].text).toMatchObject(mine);
    expect(isKeptCorrection(after.episodes[0])).toBe(true);
    expect(after.episodes[1].text?.title).not.toBe(view.episodes[1].text?.title);
  });

  it("keeps it too when only the prompt version has changed", async () => {
    const { io, played, view, calls, update } = await begun();
    const chronicle = await loadChronicle(io, "test", "C");
    // Both texts as an older version of the app would have left them.
    for (const ep of view.episodes) {
      const sourceHash = await sha256(JSON.stringify({ v: 5, saves: ep.saves.map((s) => s.file), entries: [], note: "" }));
      chronicle.episodes[ep.id] = { ...chronicle.episodes[ep.id], sourceHash, promptVersion: 5 };
    }
    await saveChronicle(io, "test", "C", chronicle);
    const { id } = view.episodes[0];
    await correctEpisode(io, "test", "C", id, { ...mine, source: chronicle.episodes[id] });
    expect((await loadView(io, played, "C", "en")).episodes.map((e) => e.isOutdated)).toEqual([false, true]);
    expect((await update()).episodes[0].text).toMatchObject(mine);
    expect(calls.filter((c) => c.schema === EPISODE_SCHEMA)).toHaveLength(1);
  });

  it("completes the episode from the player's text once it has been played further", async () => {
    const { calls, saves, correct, update } = await begun();
    await correct(1);
    saves.push({ file: "later", realTimeMs: 305 * MIN, playtimeSec: 1500, level: 1, location: "Here" });
    const after = await update();
    const written = calls.filter((c) => c.schema === EPISODE_SCHEMA);
    expect(written).toHaveLength(1);
    expect(written[0].prompt).toContain("Player's version: Mine\nYou struck him down.");
    expect(after.episodes[1].text).toMatchObject({ title: "by the model 1", correction: mine });
    expect(after.chronicle.history?.[after.episodes[1].id][0]).toMatchObject({ ...mine, correction: mine });
    // Its facts hold for the texts written later too.
    calls.length = 0;
    await update({ full: true });
    expect(calls.filter((c) => c.prompt.includes("Player's version: Mine"))).toHaveLength(1);
  });

  it("still tells a session played before the correction and not written yet", async () => {
    const { saves, io, played, correct } = await begun();
    saves.push({ file: "later", realTimeMs: 305 * MIN, playtimeSec: 1500, level: 1, location: "Here" });
    const before = await loadView(io, played, "C", "en");
    expect(before.episodes[1].isOutdated).toBe(true);
    const next = withChronicle(before, (await correct(1))!);
    expect(next.episodes[1].isOutdated).toBe(true);
  });

  it("tells again a session that an update told while the player was typing", async () => {
    const { calls, saves, correct, update } = await begun();
    saves.push({ file: "later", realTimeMs: 305 * MIN, playtimeSec: 1500, level: 1, location: "Here" });
    const updated = await update();
    expect(updated.episodes[1].isOutdated).toBe(false);
    // Typed from the text of before that update.
    expect(withChronicle(updated, (await correct(1))!).episodes[1].isOutdated).toBe(true);
    const corrected = await update({ isCorrectionOnly: true });
    expect(countEpisodesToWrite(corrected.episodes)).toBe(1);
    calls.length = 0;
    expect((await update()).episodes[1].isOutdated).toBe(false);
    expect(calls[0].prompt).toContain("Player's version: Mine");
  });

  it("stays in the language of the text corrected, whatever an update wrote since", async () => {
    const { correct, io, played } = await begun();
    await updateChronicle(io, played, "C", { ...base, full: true, language: "fr" });
    expect((await correct(0))!.episodes).toMatchObject({ S0: { ...mine, language: "en" } });
  });

  it("rewrites it from the player's text when its note changes", async () => {
    const { view, correct } = await begun();
    const corrected = withChronicle(view, (await correct(0))!).episodes[0];
    const noted = await withEpisodeNote(corrected, "he was a thief");
    expect(noted.isOutdated).toBe(true);
    expect((await withEpisodeNote(noted, "")).isOutdated).toBe(false);
  });

  it("drops the correction when a version from before it is put back", async () => {
    const { io, played, view, correct } = await begun();
    const corrected = withChronicle(view, (await correct(0))!).episodes[0];
    await restoreEpisodeVersion(io, "test", "C", corrected, 0);
    const restored = (await loadView(io, played, "C", "en")).episodes[0];
    expect(restored.text?.title).toBe(view.episodes[0].text?.title);
    expect(restored.text?.correction).toBeUndefined();
    await restoreEpisodeVersion(io, "test", "C", restored, 0);
    expect(isKeptCorrection((await loadView(io, played, "C", "en")).episodes[0])).toBe(true);
  });
});

describe("deaths", () => {
  const sigurd: Death = { id: "sigurd", name: "Sigurd", isByPlayer: true, hasSpoken: true };
  const hrefna: Death = { id: "hrefna", name: "Hrefna", isByPlayer: false, hasSpoken: true };
  const boss: Death = { id: "boss", name: "Ulfgrim", isByPlayer: true, hasSpoken: false };

  /** A chronicle written before deaths were read; `dead` is then what each save records. */
  async function begun(dead: Record<string, Death[]>) {
    const calls: { prompt: string; jsonSchema: object }[] = [];
    const io = memoryIo(async (request) => {
      calls.push(request);
      return answer(`v${calls.length}`);
    });
    await updateChronicle(io, game, "C", { ...base, full: false });
    calls.length = 0;
    const records = new Map(Object.entries(dead));
    const played: GameModule = {
      ...game,
      readDeaths: async (_io, _id, files) =>
        new Map(files.flatMap((f): [string, Death[]][] => (records.has(f) ? [[f, records.get(f)!]] : []))),
    };
    const view = () => loadView(io, played, "C");
    const update = (options = {}) => updateChronicle(io, played, "C", { ...base, full: false, ...options });
    const kinds = () => calls.map((c) => (c.jsonSchema === STATUS_SCHEMA ? "status" : "episode"));
    return { io, records, calls, kinds, view, update };
  }

  it("rewrites the episode of a death it did not know, then the status, once", async () => {
    const { calls, kinds, view, update } = await begun({ A: [], B: [sigurd, boss] });
    expect((await view()).episodes.map((e) => e.isOutdated)).toEqual([false, true]);
    const after = await update();
    expect(kinds()).toEqual(["episode", "status"]);
    expect(calls[0].prompt).toContain("- Killed by the player: Sigurd, Ulfgrim.");
    // Only those who have spoken could be taken for someone waiting.
    expect(calls[1].prompt).toContain("- Killed by the player: Sigurd.");
    expect(after.episodes[1].text?.deaths).toEqual(["sigurd", "boss"]);
    await update();
    expect(calls).toHaveLength(2);
  });

  it("changes no prompt and no text when nobody died", async () => {
    const { calls, update } = await begun({ A: [], B: [] });
    expect((await update()).episodes.map((e) => e.text?.title)).toEqual(["v1", "v2"]);
    expect(calls).toHaveLength(0);
    await update({ full: true });
    for (const { prompt } of calls) expect(prompt).not.toMatch(/DEATHS|DEAD/);
  });

  it("gives a death to its episode alone, and the status every one", async () => {
    const { calls, kinds, update } = await begun({ A: [sigurd], B: [sigurd, boss] });
    await update();
    expect(kinds()).toEqual(["episode", "episode", "status"]);
    expect(calls[0].prompt).toContain("Killed by the player: Sigurd.");
    expect(calls[1].prompt).toContain("Killed by the player: Ulfgrim.");
    expect(calls[2].prompt).toContain("Killed by the player: Sigurd.");
  });

  it("asks not to reveal a death that is not the player's doing", async () => {
    const { calls, update } = await begun({ A: [], B: [hrefna] });
    await update();
    for (const { prompt } of calls) {
      expect(prompt).not.toContain("Killed by the player");
      expect(prompt).toMatch(/not known to be by the player's hand: Hrefna\. The player may not know it/);
    }
  });

  it("rewrites nothing once deaths can no longer be read or named", async () => {
    const { calls, records, update, view } = await begun({ A: [], B: [sigurd, boss] });
    await update();
    calls.length = 0;
    for (const left of [[sigurd], [], undefined]) {
      if (left) records.set("B", left);
      else records.clear();
      expect((await view()).isStatusOutdated).toBe(false);
      await update();
    }
    expect(calls).toHaveLength(0);
  });

  it("does not date a death when the save before the episode cannot be read", async () => {
    const { kinds, view, update } = await begun({ B: [sigurd] });
    expect((await view()).episodes.map((e) => e.deathsNew)).toEqual([undefined, undefined]);
    await update();
    expect(kinds()).toEqual(["status"]);
  });

  it("keeps the player's own text, and tells the status of the death", async () => {
    const { io, calls, kinds, view, update } = await begun({ A: [], B: [sigurd] });
    const { id, text } = (await view()).episodes[1];
    const mine = { title: "Mine", summary: "You left him there." };
    await correctEpisode(io, "test", "C", id, { ...mine, source: text! });
    const after = await update();
    expect(kinds()).toEqual(["status"]);
    expect(after.episodes[1].text).toMatchObject(mine);
    calls.length = 0;
    await update();
    expect(calls).toHaveLength(0);
  });

  it("keeps an earlier version put back, though written without the death", async () => {
    const { io, view, update } = await begun({ A: [], B: [sigurd] });
    await update();
    await restoreEpisodeVersion(io, "test", "C", (await view()).episodes[1], 0);
    const after = await update();
    expect(after.episodes[1]).toMatchObject({ isOutdated: false, text: { title: "v2" } });
  });

  it("remembers, in a version put back, a death whose name cannot be read for now", async () => {
    const { io, records, view, update } = await begun({ A: [], B: [sigurd, boss] });
    await update();
    records.set("B", [sigurd]);
    await restoreEpisodeVersion(io, "test", "C", (await view()).episodes[1], 0);
    records.set("B", [sigurd, boss]);
    expect((await view()).episodes[1]).toMatchObject({ isOutdated: false, text: { title: "v2" } });
  });

  it("does without them when the reading fails", async () => {
    const io = memoryIo(async () => answer("v1"));
    const failing: GameModule = { ...game, readDeaths: async () => Promise.reject(new Error("unreadable")) };
    const view = await updateChronicle(io, failing, "C", { ...base, full: false });
    expect(view.episodes.map((e) => e.text?.title)).toEqual(["v1", "v1"]);
  });
});

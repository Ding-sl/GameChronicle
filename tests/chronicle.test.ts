import { describe, expect, it } from "vitest";
import { countEpisodesToWrite, loadView, restoreEpisodeVersion, withEpisodeNote, UpdateCancelled, updateChronicle, type Progress } from "../src/core/chronicle";
import type { Io } from "../src/core/io";
import { LANGUAGES, type Localized } from "../src/core/language";
import { CHAPTER_SCHEMA, STATUS_SCHEMA } from "../src/core/prompts";
import { loadChronicle, saveNotes, saveTodos } from "../src/core/store";
import type { CharacterData, GameModule } from "../src/core/types";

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
    copyFile: async () => {},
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

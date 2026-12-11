import { describe, expect, it } from "vitest";
import { AppError } from "../src/core/errors";
import type { Io } from "../src/core/io";
import {
  digestPrompt,
  EPISODE_SCHEMA,
  episodeMaterial,
  episodePrompt,
  formatTranscript,
  systemPrompt,
  type PriorStory,
} from "../src/core/prompts";
import { withFormat } from "../src/core/server";
import type { ServerWriter } from "../src/core/services";
import type { EpisodeSource } from "../src/core/timeline";
import type { DialogueEntry } from "../src/core/types";
import { estimateTokens, splitMaterial, writeTask, type WritingTask } from "../src/core/writer";
import { filesIo } from "./skyrimFixtures";

const HERO = { id: "0A1B2C3D", name: "Brynja", lastPlayedMs: 0, saveCount: 1 };
const EPISODE_TEXT = { title: "Titre", summary: "Récit." };

const dialogue = (n: number): DialogueEntry =>
  ({
    key: `k${n}`,
    gameDateLabel: `Jour ${n}`,
    speaker: "Forgeron",
    lines: [{ text: `Réplique numéro ${n}, assez longue pour prendre un peu de place dans la requête.`, isPlayer: false }],
  }) as unknown as DialogueEntry;

const episode = (entries: DialogueEntry[]): EpisodeSource =>
  ({ id: "A", number: 2, saves: [], entries, startRealMs: 0, endRealMs: 0, locations: [] }) as unknown as EpisodeSource;

const prior = (n: number): PriorStory => ({
  chapters: [],
  episodes: Array.from({ length: n }, (_, i) => ({ number: i + 1, title: `Passé ${i + 1}`, summary: "Il s'est passé bien des choses. ".repeat(8) })),
});

function taskFor(entries: DialogueEntry[], story: PriorStory): WritingTask {
  const source = episode(entries);
  return {
    systemPrompt: systemPrompt("fr"),
    jsonSchema: EPISODE_SCHEMA,
    prior: story,
    material: episodeMaterial(source),
    prompt: (p, digest) => episodePrompt("Jeu", HERO, source, p, undefined, "fr", { digest, maxTranscriptChars: Infinity }),
    digestPrompt: (text, number, total) => digestPrompt("Jeu", HERO, { text, number, total }, "fr"),
  };
}

const server = (contextTokens: number): ServerWriter => ({
  service: "custom",
  url: "http://localhost:1234/v1",
  model: "any",
  contextTokens,
});

/** A server that always answers well; keeps what it was asked. */
function writingServer(notes = "Notes sur cette partie.") {
  const prompts: string[] = [];
  const sizes: number[] = [];
  const io: Io = {
    ...filesIo({}),
    serverChat: async (_url, body) => {
      const { messages } = JSON.parse(body) as { messages: { content: string }[] };
      const prompt = messages[1].content;
      prompts.push(prompt);
      sizes.push(messages.reduce((sum, m) => sum + estimateTokens(m.content), 0));
      const content = JSON.stringify(prompt.includes("take notes on this part") ? { notes } : EPISODE_TEXT);
      return { status: 200, body: JSON.stringify({ choices: [{ message: { content } }] }) };
    },
  };
  return { io, prompts, sizes };
}

describe("splitMaterial", () => {
  const blocks = Array.from({ length: 30 }, (_, i) => `Bloc ${i}\n${"mot ".repeat(i * 7)}`.trim());

  it("keeps everything, in order, within the limit", () => {
    const parts = splitMaterial(blocks, 120);
    for (const part of parts) expect(estimateTokens(part)).toBeLessThanOrEqual(120);
    const squeeze = (texts: string[]) => texts.join("").replace(/\s/g, "");
    expect(squeeze(parts)).toBe(squeeze(blocks));
  });

  it("cuts a line too long on its own, whatever its script", () => {
    for (const line of ["a".repeat(5000), "я".repeat(5000), "字".repeat(5000)]) {
      const parts = splitMaterial([line], 300);
      for (const part of parts) expect(estimateTokens(part)).toBeLessThanOrEqual(300);
      expect(parts.join("").replace(/\s/g, "")).toBe(line);
    }
  });

  it("has nothing to split in nothing", () => {
    expect(splitMaterial([], 100)).toEqual([]);
  });
});

describe("writeTask", () => {
  it("writes in one go when it fits", async () => {
    const { io, prompts } = writingServer();
    expect(await writeTask(io, server(32_768), taskFor([dialogue(1)], prior(3)))).toEqual(EPISODE_TEXT);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Réplique numéro 1,");
    expect(prompts[0]).toContain("Passé 1");
  });

  it("gives up the oldest part of the story first", async () => {
    const { io, prompts, sizes } = writingServer();
    await writeTask(io, server(4096), taskFor([dialogue(1)], prior(40)));
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain("Passé 1\n");
    expect(prompts[0]).toContain("Passé 40");
    expect(prompts[0]).toContain("Réplique numéro 1,");
    expect(sizes[0]).toBeLessThanOrEqual(4096 * 0.75);
  });

  it("sums up a long session in parts, then writes from the notes", async () => {
    const entries = Array.from({ length: 200 }, (_, i) => dialogue(i));
    const { io, prompts, sizes } = writingServer();
    expect(await writeTask(io, server(8192), taskFor(entries, prior(3)))).toEqual(EPISODE_TEXT);
    const parts = prompts.slice(0, -1);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p, i) => p.includes(`part ${i + 1} of ${parts.length}`))).toBe(true);
    // Every line reached the model once.
    for (const i of [0, 99, 199]) expect(parts.filter((p) => p.includes(`Réplique numéro ${i},`))).toHaveLength(1);
    expect(prompts.at(-1)).toContain("Notes sur cette partie.");
    expect(prompts.at(-1)).not.toContain("Réplique numéro");
    for (const size of sizes) expect(size).toBeLessThanOrEqual(8192 * 0.75);
  });

  it("sums up the notes when they are too long themselves", async () => {
    const entries = Array.from({ length: 400 }, (_, i) => dialogue(i));
    const { io, sizes, prompts } = writingServer("Une note. ".repeat(120));
    await writeTask(io, server(4096), taskFor(entries, prior(0)));
    expect(prompts.filter((p) => p.includes("Une note.") && p.includes("take notes")).length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(4096 * 0.75);
  });

  it("says so when the model cannot read enough", async () => {
    const entries = Array.from({ length: 50 }, (_, i) => dialogue(i));
    const { io } = writingServer();
    const error = await writeTask(io, server(1500), taskFor(entries, prior(0))).catch((e: unknown) => e);
    expect((error as AppError).info.code).toBe("contextTooSmall");
  });

  it("leaves Claude everything in one call", async () => {
    const entries = Array.from({ length: 400 }, (_, i) => dialogue(i));
    const task = taskFor(entries, prior(40));
    const requests: unknown[] = [];
    const io: Io = {
      ...filesIo({}),
      runClaude: async (request) => {
        requests.push(request);
        return EPISODE_TEXT;
      },
    };
    await writeTask(io, { service: "claude", model: "sonnet" }, task);
    expect(requests).toEqual([
      { prompt: task.prompt(task.prior), systemPrompt: task.systemPrompt, jsonSchema: EPISODE_SCHEMA, model: "sonnet" },
    ]);
  });
});

describe("formatTranscript", () => {
  const entries = Array.from({ length: 1500 }, (_, i) => dialogue(i));

  it("is cut for Claude, as before, and whole for a server", () => {
    expect(formatTranscript(entries)).toContain("[… transcript truncated …]");
    expect(formatTranscript(entries, Infinity)).not.toContain("truncated");
  });
});

describe("withFormat", () => {
  it("shows the model the fields and their lengths", () => {
    expect(withFormat("Rules.", EPISODE_SCHEMA)).toMatch(/^Rules\.[\s\S]*"title"[\s\S]*"summary"/);
  });
});

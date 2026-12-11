/**
 * Has a text written by the chosen service, cutting the work up when the model cannot read
 * it all at once. Claude always gets everything in one call.
 */
import { AppError } from "./errors";
import type { Io, WritingRequest } from "./io";
import { DIGEST_SCHEMA, NO_PRIOR_STORY, type PriorStory } from "./prompts";
import { askServer, withFormat } from "./server";
import { isServer, writerName, type ServerWriter, type Writer } from "./services";

/** One call to the chosen service. */
export function write(io: Io, writer: Writer, request: WritingRequest, signal?: AbortSignal): Promise<unknown> {
  return isServer(writer)
    ? askServer(io, writer, request, signal)
    : io.runClaude({ ...request, model: writer.model }, signal);
}

/** A text to write, with what it takes to make its request shorter. */
export interface WritingTask {
  systemPrompt: string;
  jsonSchema: object;
  /** What came before: its oldest part goes first when room is short. */
  prior: PriorStory;
  /** What the text is told from, block by block in order: summed up when too long. */
  material: string[];
  /** The whole request; `digest` stands for the material when it had to be summed up. */
  prompt(prior: PriorStory, digest?: string): string;
  /** Asks for notes on part of the material. */
  digestPrompt(part: string, number: number, total: number): string;
}

/** Share of the context left for the answer, and for the thinking some models do first. */
const ANSWER_SHARE = 1 / 4;
/** Share of the request what came before keeps, however long the material. */
const PRIOR_SHARE = 1 / 3;
/** Notes on notes: more rounds would leave nothing of the story. */
const MAX_DIGEST_ROUNDS = 3;
/** A part shorter than this is not worth a call. */
const MIN_PART_TOKENS = 200;

/** Upper estimate: tokenizers differ, and going over loses text without a word. */
export function estimateTokens(text: string): number {
  let tokens = 0;
  for (const c of text) {
    const code = c.codePointAt(0) ?? 0;
    if (code < 0x250) tokens += 1 / 3; // Latin scripts
    else if (code < 0x2e80) tokens += 1 / 2; // Cyrillic and the like
    else tokens += 1; // Chinese
  }
  return Math.ceil(tokens);
}

/** Cuts a block into pieces of at most `max` tokens, at line ends when possible. */
function cutBlock(block: string, max: number): string[] {
  if (estimateTokens(block) <= max) return [block];
  const pieces: string[] = [];
  let piece = "";
  for (const line of block.split("\n")) {
    const longer = piece ? `${piece}\n${line}` : line;
    if (estimateTokens(longer) <= max) {
      piece = longer;
      continue;
    }
    if (piece) pieces.push(piece);
    piece = line;
    while (estimateTokens(piece) > max) {
      // At most one token per character: `max` characters always fit.
      const chars = [...piece];
      pieces.push(chars.slice(0, max).join(""));
      piece = chars.slice(max).join("");
    }
  }
  if (piece) pieces.push(piece);
  return pieces;
}

/** Groups blocks, in order, into parts of at most `max` tokens each. */
export function splitMaterial(blocks: string[], max: number): string[] {
  const parts: string[] = [];
  let part = "";
  for (const block of blocks.flatMap((b) => cutBlock(b, max))) {
    const longer = part ? `${part}\n\n${block}` : block;
    if (estimateTokens(longer) <= max) {
      part = longer;
      continue;
    }
    if (part) parts.push(part);
    part = block;
  }
  if (part) parts.push(part);
  return parts;
}

const textOf = ({ chapters, episodes }: PriorStory) =>
  [...chapters, ...episodes].map((t) => `${t.title}\n${t.summary}`).join("\n\n");

const withoutOldest = ({ chapters, episodes }: PriorStory): PriorStory =>
  chapters.length > 0 ? { chapters: chapters.slice(1), episodes } : { chapters, episodes: episodes.slice(1) };

async function writeOnServer(io: Io, writer: ServerWriter, task: WritingTask, signal?: AbortSignal): Promise<unknown> {
  const { systemPrompt, jsonSchema } = task;
  const room = Math.floor(writer.contextTokens * (1 - ANSWER_SHARE));
  const tokensFor = (prompt: string, schema: object) =>
    estimateTokens(withFormat(systemPrompt, schema)) + estimateTokens(prompt);
  const fits = (prompt: string) => tokensFor(prompt, jsonSchema) <= room;
  const ask = (prompt: string) => write(io, writer, { prompt, systemPrompt, jsonSchema }, signal);

  // What came before matters least: its oldest part goes first.
  let { prior } = task;
  while (!fits(task.prompt(prior)) && estimateTokens(textOf(prior)) > room * PRIOR_SHARE) prior = withoutOldest(prior);
  if (fits(task.prompt(prior))) return ask(task.prompt(prior));

  let blocks = task.material;
  const partRoom = room - tokensFor(task.digestPrompt("", 1, 1), DIGEST_SCHEMA);
  for (let round = 0; round < MAX_DIGEST_ROUNDS && blocks.length > 0 && partRoom >= MIN_PART_TOKENS; round++) {
    const parts = splitMaterial(blocks, partRoom);
    const notes: string[] = [];
    for (const [i, part] of parts.entries()) {
      signal?.throwIfAborted();
      const prompt = task.digestPrompt(part, i + 1, parts.length);
      const digested = await write(io, writer, { prompt, systemPrompt, jsonSchema: DIGEST_SCHEMA }, signal);
      notes.push((digested as { notes: string }).notes);
    }
    const digest = notes.join("\n\n");
    const prompt = [prior, NO_PRIOR_STORY].map((p) => task.prompt(p, digest)).find(fits);
    if (prompt) return ask(prompt);
    blocks = notes;
  }
  throw new AppError({ code: "contextTooSmall", server: writerName(writer), detail: `${writer.contextTokens} tokens` });
}

export function writeTask(io: Io, writer: Writer, task: WritingTask, signal?: AbortSignal): Promise<unknown> {
  if (isServer(writer)) return writeOnServer(io, writer, task, signal);
  const { systemPrompt, jsonSchema } = task;
  return write(io, writer, { prompt: task.prompt(task.prior), systemPrompt, jsonSchema }, signal);
}

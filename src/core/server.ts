/**
 * Writing with a server that speaks OpenAI's API (LM Studio, Ollama, online services…),
 * whatever its model. Servers and models differ in what
 * they accept and how well they follow a format, so the request is simplified until it is
 * accepted, and the answer is searched for the JSON asked for, checked, and asked for once
 * more when it is not there.
 */
import { AppError, errorDetail, type ServerFailure } from "./errors";
import type { Io, ServerAnswer, WritingRequest } from "./io";
import { writerName, type ServerId, type ServerWriter } from "./services";

/**
 * Ways to ask, from the strictest to the simplest: the format enforced by the server, only
 * described in the instructions, then with the instructions inside the user's message, for
 * models that know no system message.
 */
const STYLES = ["enforced", "described", "merged"] as const;
type Style = (typeof STYLES)[number];

/** The simplest way each server and model needed so far, not to fail again at each call. */
const acceptedStyles = new Map<string, Style>();
const styleKey = ({ url, model }: ServerWriter) => `${url} ${model}`;

const MAX_DETAIL_CHARS = 300;

/** The instructions with the format in them: some servers enforce it without showing it to the model. */
export function withFormat(systemPrompt: string, jsonSchema: object): string {
  return `${systemPrompt}

Answer with a single JSON object that follows this JSON schema, and nothing else (no comment, no Markdown):
${JSON.stringify(jsonSchema)}`;
}

function chatBody(writer: ServerWriter, request: WritingRequest, style: Style): string {
  const system = withFormat(request.systemPrompt, request.jsonSchema);
  return JSON.stringify({
    model: writer.model,
    stream: false,
    messages:
      style === "merged"
        ? [{ role: "user", content: `${system}\n\n${request.prompt}` }]
        : [
            { role: "system", content: system },
            { role: "user", content: request.prompt },
          ],
    ...(style === "enforced" && {
      response_format: {
        type: "json_schema",
        json_schema: { name: "answer", strict: true, schema: request.jsonSchema },
      },
    }),
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type Fields = Record<string, unknown>;
const fieldsOf = (value: unknown): Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {};

/** What a server says went wrong, in the shapes the usual ones use. */
function refusalDetail(body: string): string {
  const answer = fieldsOf(parseJson(body));
  const error = fieldsOf(answer.error);
  const text = [error.message, answer.error, answer.message, answer.detail].find((t) => typeof t === "string");
  return (typeof text === "string" ? text : body).trim().slice(0, MAX_DETAIL_CHARS);
}

const CONTEXT_REFUSAL =
  /context.{0,40}(length|size|window|exceed|overflow)|exceed.{0,40}context|too many tokens|maximum.{0,20}tokens/i;
const MODEL_REFUSAL =
  /model.{0,80}(not found|not exist|no longer|unknown|invalid|not a valid)|(unknown|invalid|no such) model/i;

function failureOf(status: number, detail: string): ServerFailure | undefined {
  if (status === 401 || status === 403) return "key";
  if (status === 402 || status === 429) return "limit";
  return MODEL_REFUSAL.test(detail) ? "unknownModel" : undefined;
}

/** Refusals that may come from the way of asking rather than from what is asked. */
const REFUSED_FORMAT = new Set([400, 415, 422, 500, 501]);

function refusal(writer: ServerWriter, { status, body }: ServerAnswer): AppError {
  const server = writerName(writer);
  const detail = refusalDetail(body);
  if (CONTEXT_REFUSAL.test(detail)) return new AppError({ code: "contextTooSmall", server, detail });
  const cause = failureOf(status, detail);
  return new AppError({ code: "serverRefused", server, model: writer.model, status, detail, cause });
}

async function post(io: Io, writer: ServerWriter, body: string, signal?: AbortSignal): Promise<ServerAnswer> {
  const server = writerName(writer);
  if (!io.serverChat) throw new AppError({ code: "serverUnreachable", server, detail: "not available here" });
  try {
    return await io.serverChat(writer.url, body, signal);
  } catch (error) {
    signal?.throwIfAborted();
    throw new AppError({ code: "serverUnreachable", server, detail: errorDetail(error) });
  }
}

const isSuccess = ({ status }: ServerAnswer) => status >= 200 && status < 300;

/** Posts the request, in a simpler way each time the server refuses it. */
async function ask(
  io: Io,
  writer: ServerWriter,
  request: WritingRequest,
  signal?: AbortSignal,
): Promise<{ answer: ServerAnswer; style: Style }> {
  let style = acceptedStyles.get(styleKey(writer)) ?? "enforced";
  for (;;) {
    const answer = await post(io, writer, chatBody(writer, request, style), signal);
    signal?.throwIfAborted();
    if (isSuccess(answer)) {
      acceptedStyles.set(styleKey(writer), style);
      return { answer, style };
    }
    const error = refusal(writer, answer);
    const isAboutFormat =
      REFUSED_FORMAT.has(answer.status) && error.info.code === "serverRefused" && !error.info.cause;
    const simpler = STYLES[STYLES.indexOf(style) + 1];
    if (!isAboutFormat || !simpler) throw error;
    style = simpler;
  }
}

/** The text of an answer, and whether the model had to stop before its end. */
function messageOf(body: string): { text: string; isCut: boolean } {
  const { choices } = fieldsOf(parseJson(body));
  const choice = fieldsOf(Array.isArray(choices) ? choices[0] : undefined);
  const { content } = fieldsOf(choice.message);
  const parts: unknown[] = Array.isArray(content) ? content.map((part) => fieldsOf(part).text) : [content];
  return {
    text: parts.filter((part) => typeof part === "string").join(""),
    isCut: choice.finish_reason === "length",
  };
}

/** The `{…}` that starts at `start`; null when it never ends. Braces inside strings do not count. */
function objectAt(text: string, start: number): string | null {
  let depth = 0;
  let isInString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (isInString) {
      if (c === "\\") i++;
      else if (c === '"') isInString = false;
      continue;
    }
    if (c === '"') isInString = true;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    if (depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

interface FlatSchema {
  properties: Record<string, { type: string }>;
  required: string[];
}

function hasType(value: unknown, type: string): boolean {
  if (type === "string") return typeof value === "string" && value.trim() !== "";
  if (type === "array") return Array.isArray(value) && value.every((item) => typeof item === "string");
  return typeof value === type;
}

/** The app's schemas are flat: texts, lists of texts and yes/no answers. */
const follows = (value: unknown, { properties, required }: FlatSchema): boolean =>
  required.every((key) => hasType(fieldsOf(value)[key], properties[key].type));

/** The JSON asked for, wherever it is in the answer; undefined when it is not there. */
export function findAnswer(text: string, jsonSchema: object): unknown {
  // Reasoning models may think aloud first, sometimes without the opening tag.
  const answer = text.replace(/^[\s\S]*<\/think(ing)?>/i, "");
  for (let start = answer.indexOf("{"); start >= 0; start = answer.indexOf("{", start + 1)) {
    const value = parseJson(objectAt(answer, start) ?? "");
    if (follows(value, jsonSchema as FlatSchema)) return value;
  }
  return undefined;
}

const RETRY_INSTRUCTION =
  "Your previous answer was not the JSON object asked for. Answer with that JSON object only.";

/** One text written by a server; aborting drops the connection. */
export async function askServer(
  io: Io,
  writer: ServerWriter,
  request: WritingRequest,
  signal?: AbortSignal,
): Promise<unknown> {
  if (!writer.model || !writer.url) throw new AppError({ code: "serviceNotSet" });
  const server = writerName(writer);
  let message = { text: "", isCut: false };
  const retry = { ...request, prompt: `${request.prompt}\n\n${RETRY_INSTRUCTION}` };
  for (const attempt of [request, retry]) {
    const { answer, style } = await ask(io, writer, attempt, signal);
    message = messageOf(answer.body);
    const found = findAnswer(message.text, request.jsonSchema);
    if (found !== undefined) return found;
    // Some models lose themselves when a format is enforced on them.
    if (style === "enforced") acceptedStyles.set(styleKey(writer), "described");
  }
  if (message.isCut) throw new AppError({ code: "contextTooSmall", server, detail: "the answer was cut short" });
  // Never the answer itself: it holds the story, and this ends in the diagnostics report.
  const detail = message.text ? "no JSON object with the fields asked for" : "empty answer";
  throw new AppError({ code: "serverOutput", server, model: writer.model, detail });
}

// --- What the server offers -----------------------------------------------------------

export interface ServerModel {
  id: string;
  /** Size of its context, when the server tells it. */
  contextTokens?: number;
}

const positive = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;

const listOf = (body: string, key: string): Fields[] => {
  const list = fieldsOf(parseJson(body))[key];
  return Array.isArray(list) ? list.map(fieldsOf) : [];
};

/** The models a server offers, in alphabetical order. */
export async function listServerModels(io: Io, writer: ServerWriter): Promise<ServerModel[]> {
  let answer: ServerAnswer;
  try {
    if (!io.serverList) throw new Error("not available here");
    answer = await io.serverList(writer.url, "models");
  } catch (error) {
    throw new AppError({ code: "serverUnreachable", server: writerName(writer), detail: errorDetail(error) });
  }
  if (!isSuccess(answer)) throw refusal(writer, answer);
  const loaded = await loadedContexts(io, writer.service, writer.url);
  const models: ServerModel[] = [];
  for (const m of listOf(answer.body, "data")) {
    if (typeof m.id !== "string") continue;
    // In turn: the one in memory, then as OpenRouter, Mistral and vLLM name it.
    const contextTokens =
      loaded.get(m.id) ?? positive(m.context_length) ?? positive(m.max_context_length) ?? positive(m.max_model_len);
    models.push({ id: m.id, contextTokens });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

/** Context of the models in memory, for the local servers that tell it. */
async function loadedContexts(io: Io, service: ServerId, url: string): Promise<Map<string, number>> {
  const contexts = new Map<string, number>();
  const add = (id: unknown, context: unknown) => {
    const size = positive(context);
    if (typeof id === "string" && size) contexts.set(id, size);
  };
  try {
    if (service === "ollama") {
      const answer = await io.serverList?.(url, "ollama");
      for (const m of listOf(answer?.body ?? "", "models")) add(m.model ?? m.name, m.context_length);
    } else if (service === "lmstudio") {
      const answer = await io.serverList?.(url, "lmStudio");
      for (const m of listOf(answer?.body ?? "", "models")) {
        const instances = Array.isArray(m.loaded_instances) ? m.loaded_instances.map(fieldsOf) : [];
        for (const instance of instances) add(m.key, fieldsOf(instance.config).context_length);
      }
    }
  } catch {
    // Only a help: the size stays the one in the settings, which the user can change.
  }
  return contexts;
}

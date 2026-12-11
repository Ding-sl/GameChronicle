import { describe, expect, it } from "vitest";
import { AppError } from "../src/core/errors";
import type { Io, ServerAnswer } from "../src/core/io";
import { CHAPTER_SCHEMA, DIGEST_SCHEMA, EPISODE_SCHEMA, STATUS_SCHEMA } from "../src/core/prompts";
import { askServer, findAnswer, listServerModels } from "../src/core/server";
import type { ServerId, ServerWriter } from "../src/core/services";
import { filesIo } from "./skyrimFixtures";

const EPISODE = { title: "Le départ", summary: "Tu es parti." };

let count = 0;
/** A new model each time: what a server accepts is remembered per model. */
const newWriter = (service: ServerId = "custom"): ServerWriter => ({
  service,
  url: "http://localhost:1234/v1",
  model: `model-${++count}`,
  contextTokens: 8192,
});

const answer = (content: unknown, finish_reason = "stop"): ServerAnswer => ({
  status: 200,
  body: JSON.stringify({ choices: [{ message: { content }, finish_reason }] }),
});
const refuse = (status: number, message: string): ServerAnswer => ({
  status,
  body: JSON.stringify({ error: { message } }),
});

interface Sent {
  model: string;
  messages: { role: string; content: string }[];
  response_format?: object;
}

/** A server that gives these answers in turn (the last one again after that). */
function serverIo(answers: (ServerAnswer | Error)[]): { io: Io; sent: Sent[] } {
  const sent: Sent[] = [];
  const io: Io = {
    ...filesIo({}),
    serverChat: async (_url, body) => {
      const next = answers[Math.min(sent.length, answers.length - 1)];
      sent.push(JSON.parse(body));
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return { io, sent };
}

const request = { prompt: "Tell it.", systemPrompt: "You are the chronicler.", jsonSchema: EPISODE_SCHEMA };

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.info;
    throw error;
  }
  throw new Error("no failure");
};

describe("findAnswer", () => {
  const find = (text: string) => findAnswer(text, EPISODE_SCHEMA);
  const json = JSON.stringify(EPISODE);

  it("finds the JSON wherever it is", () => {
    expect(find(json)).toEqual(EPISODE);
    expect(find(`\`\`\`json\n${json}\n\`\`\``)).toEqual(EPISODE);
    expect(find(`Here it is: ${json} Enjoy!`)).toEqual(EPISODE);
    expect(find(`Set {title, summary} as asked. ${json}`)).toEqual(EPISODE);
    expect(find(`{"answer": ${json}}`)).toEqual(EPISODE);
  });

  it("leaves out what a reasoning model thinks first", () => {
    const draft = JSON.stringify({ title: "Brouillon", summary: "Non." });
    expect(find(`<think>Maybe ${draft}?</think>\n${json}`)).toEqual(EPISODE);
    expect(find(`Maybe ${draft}?</think>${json}`)).toEqual(EPISODE);
  });

  it("copes with braces and quotes in the texts", () => {
    const tricky = { title: "Les { accolades }", summary: 'Il a dit : "va }" \\ puis {' };
    expect(find(`Voici : ${JSON.stringify(tricky)} }`)).toEqual(tricky);
  });

  it("refuses what is not what was asked for", () => {
    for (const bad of ["", "no", "{", '{"title":"x"}', '{"title":"x","summary":""}', '{"title":"x","summary":3}', "[1]"]) {
      expect(find(bad), bad).toBeUndefined();
    }
    expect(findAnswer('{"whereNow":"ici","openThreads":["a",1]}', STATUS_SCHEMA)).toBeUndefined();
    expect(findAnswer('{"whereNow":"ici","openThreads":[]}', STATUS_SCHEMA)).toEqual({ whereNow: "ici", openThreads: [] });
  });
});

describe("askServer", () => {
  it("asks for the format, and describes it too", async () => {
    const writer = newWriter();
    const { io, sent } = serverIo([answer(JSON.stringify(EPISODE))]);
    expect(await askServer(io, writer, request)).toEqual(EPISODE);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ model: writer.model, response_format: { type: "json_schema" } });
    expect(sent[0].messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(sent[0].messages[0].content).toContain("40 to 90 words");
  });

  it("only has schemas that strict servers accept", () => {
    for (const schema of [EPISODE_SCHEMA, CHAPTER_SCHEMA, STATUS_SCHEMA, DIGEST_SCHEMA]) {
      expect(schema.additionalProperties).toBe(false);
      expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort());
    }
  });

  it("asks more simply when the server refuses, and remembers it", async () => {
    const writer = newWriter();
    const { io, sent } = serverIo([
      refuse(400, "response_format is not supported"),
      refuse(500, "this template has no system role"),
      answer(JSON.stringify(EPISODE)),
    ]);
    expect(await askServer(io, writer, request)).toEqual(EPISODE);
    expect(sent.map((s) => [!!s.response_format, s.messages.length])).toEqual([[true, 2], [false, 2], [false, 1]]);
    expect(sent[2].messages[0].content).toContain("You are the chronicler.");
    await askServer(io, writer, request);
    expect(sent).toHaveLength(4);
    expect(sent[3].messages).toHaveLength(1);
  });

  it("asks once more when the answer is not the JSON, without enforcing the format", async () => {
    const { io, sent } = serverIo([answer("Il était une fois…"), answer(JSON.stringify(EPISODE))]);
    expect(await askServer(io, newWriter(), request)).toEqual(EPISODE);
    expect(sent).toHaveLength(2);
    expect(sent[1].response_format).toBeUndefined();
    expect(sent[1].messages[1].content).toContain("not the JSON object");
  });

  it("gives up after that, without quoting the answer", async () => {
    const { io, sent } = serverIo([answer("Brynja est partie.")]);
    const info = await failure(askServer(io, newWriter(), request));
    expect(info.code).toBe("serverOutput");
    expect(JSON.stringify(info)).not.toContain("Brynja");
    expect(sent).toHaveLength(2);
  });

  it("says so when the answer was cut short", async () => {
    const { io } = serverIo([answer('{"title":"Le dé', "length")]);
    expect((await failure(askServer(io, newWriter(), request))).code).toBe("contextTooSmall");
  });

  it("reads an answer given in parts", async () => {
    const { io } = serverIo([answer([{ type: "text", text: JSON.stringify(EPISODE) }])]);
    expect(await askServer(io, newWriter(), request)).toEqual(EPISODE);
  });

  it.each([
    [refuse(401, "Incorrect API key"), { code: "serverRefused", cause: "key" }],
    [refuse(429, "Rate limit"), { code: "serverRefused", cause: "limit" }],
    [refuse(402, "Insufficient credits"), { code: "serverRefused", cause: "limit" }],
    [refuse(404, 'model "x" not found, try pulling it first'), { code: "serverRefused", cause: "unknownModel" }],
    [refuse(400, "Invalid model identifier"), { code: "serverRefused", cause: "unknownModel" }],
    [refuse(400, "This model's maximum context length is 4096 tokens"), { code: "contextTooSmall" }],
    [refuse(400, "the request exceeds the available context size"), { code: "contextTooSmall" }],
    [refuse(302, ""), { code: "serverRefused", status: 302 }],
  ])("explains a refusal at once: %o", async (refusal, expected) => {
    const { io, sent } = serverIo([refusal]);
    expect(await failure(askServer(io, newWriter(), request))).toMatchObject(expected);
    expect(sent).toHaveLength(1);
  });

  it("tells a server that cannot be reached", async () => {
    const { io } = serverIo([new Error("connection refused")]);
    expect(await failure(askServer(io, newWriter("ollama"), request))).toMatchObject({
      code: "serverUnreachable",
      server: "Ollama",
      detail: "connection refused",
    });
  });

  it("sends nothing without a model", async () => {
    const { io, sent } = serverIo([answer("{}")]);
    expect((await failure(askServer(io, { ...newWriter(), model: "" }, request))).code).toBe("serviceNotSet");
    expect(sent).toHaveLength(0);
  });

  it("stops when asked to", async () => {
    const controller = new AbortController();
    const io: Io = {
      ...filesIo({}),
      serverChat: async () => {
        controller.abort();
        throw new Error("connection closed");
      },
    };
    await expect(askServer(io, newWriter(), request, controller.signal)).rejects.toBe(controller.signal.reason);
  });
});

describe("listServerModels", () => {
  const listing = (lists: Record<string, unknown>): Io => ({
    ...filesIo({}),
    serverList: async (_url, list) =>
      list in lists ? { status: 200, body: JSON.stringify(lists[list]) } : { status: 404, body: "" },
  });

  it("sorts the models and reads the context when the server tells it", async () => {
    const io = listing({
      models: { data: [{ id: "c" }, { id: "b", context_length: 32000 }, { id: "a", max_model_len: 8192 }, { object: "model" }] },
    });
    expect(await listServerModels(io, newWriter())).toEqual([
      { id: "a", contextTokens: 8192 },
      { id: "b", contextTokens: 32000 },
      { id: "c", contextTokens: undefined },
    ]);
  });

  it("takes the context a local server loaded the model with", async () => {
    const models = { data: [{ id: "a" }, { id: "b" }] };
    const ollama = listing({ models, ollama: { models: [{ name: "a", model: "a", context_length: 4096 }] } });
    expect(await listServerModels(ollama, newWriter("ollama"))).toEqual([
      { id: "a", contextTokens: 4096 },
      { id: "b", contextTokens: undefined },
    ]);
    const lmStudio = listing({
      models,
      lmStudio: {
        models: [
          { key: "a", loaded_instances: [], max_context_length: 262144 },
          { key: "b", loaded_instances: [{ config: { context_length: 16384 } }], max_context_length: 262144 },
        ],
      },
    });
    expect((await listServerModels(lmStudio, newWriter("lmstudio"))).map((m) => m.contextTokens)).toEqual([undefined, 16384]);
  });

  it("does without it", async () => {
    const io = listing({ models: { data: [{ id: "a" }] } });
    expect(await listServerModels(io, newWriter("lmstudio"))).toEqual([{ id: "a", contextTokens: undefined }]);
  });

  it("explains a refusal", async () => {
    const io: Io = { ...filesIo({}), serverList: async () => refuse(401, "no key") };
    expect(await failure(listServerModels(io, newWriter()))).toMatchObject({ code: "serverRefused", cause: "key" });
  });
});

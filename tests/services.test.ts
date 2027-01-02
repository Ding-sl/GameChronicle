import { describe, expect, it } from "vitest";
import {
  isLocalWriter,
  isOnThisPc,
  isSameWriter,
  isUnencrypted,
  outsideHost,
  outsideTarget,
  parseServerUrl,
  resolveWriter,
  SERVER_IDS,
  SERVERS,
  writerName,
} from "../src/core/services";

describe("resolveWriter", () => {
  it("keeps Claude for a config from before the choice", () => {
    expect(resolveWriter({ model: "sonnet" })).toEqual({ service: "claude", model: "sonnet" });
  });

  it("falls back on Claude for a service it does not know", () => {
    expect(resolveWriter({ model: "opus", service: "other" as never }).service).toBe("claude");
  });

  it("gives a server its own model and starting values", () => {
    const servers = { ollama: { url: "http://localhost:11434/v1", model: "some-model", contextTokens: 8192 } };
    expect(resolveWriter({ model: "sonnet", service: "ollama", servers })).toEqual({
      service: "ollama",
      url: "http://localhost:11434/v1",
      model: "some-model",
      contextTokens: 8192,
    });
    expect(resolveWriter({ model: "sonnet", service: "lmstudio", servers })).toMatchObject({
      url: SERVERS.lmstudio.url,
      model: "",
    });
  });
});

describe("isSameWriter", () => {
  const server = { service: "lmstudio", url: "http://localhost:1234/v1", model: "some-model", contextTokens: 8192 } as const;

  it("sees the same service behind what is typed differently", () => {
    expect(isSameWriter(server, { ...server, url: " http://localhost:1234/v1/ ", model: "some-model " })).toBe(true);
    expect(isSameWriter({ service: "claude", model: "opus" }, { service: "claude", model: "opus" })).toBe(true);
  });

  it.each([
    ["the service", { ...server, service: "custom" as const }],
    ["the address", { ...server, url: "http://192.168.1.20:1234/v1" }],
    ["the model", { ...server, model: "other-model" }],
    ["the context", { ...server, contextTokens: 4096 }],
    ["Claude instead of a server", { service: "claude" as const, model: "some-model" }],
  ])("tells another one by %s", (_what, other) => {
    expect(isSameWriter(server, other)).toBe(false);
    expect(isSameWriter(other, server)).toBe(false);
  });

  it("tells two models of Claude apart", () => {
    expect(isSameWriter({ service: "claude", model: "opus" }, { service: "claude", model: "sonnet" })).toBe(false);
  });
});

describe("server addresses", () => {
  it("accepts web addresses only, without anything hidden in them", () => {
    expect(parseServerUrl(" http://localhost:1234/v1/ ")).toBe("http://localhost:1234/v1");
    for (const bad of ["", "localhost:1234", "file:///C:/x", "https://me:secret@example.com", "https://example.com/?to=x"]) {
      expect(parseServerUrl(bad), bad).toBeNull();
    }
  });

  it("starts from valid addresses", () => {
    for (const id of SERVER_IDS.filter((s) => s !== "custom")) {
      expect(parseServerUrl(SERVERS[id].url), id).toBe(SERVERS[id].url);
    }
  });

  it("knows what stays on this PC", () => {
    for (const url of ["http://localhost:1234/v1", "http://127.0.0.1:11434", "http://[::1]:8080"]) {
      expect(isOnThisPc(url), url).toBe(true);
      expect(outsideTarget(url, "model"), url).toBeNull();
    }
    for (const url of ["http://192.168.1.20:1234/v1", "https://api.example.com/v1", "http://localhost.example.com"]) {
      expect(isOnThisPc(url), url).toBe(false);
      expect(outsideTarget(url, "model"), url).toBe(url);
    }
  });

  it("counts Ollama's cloud models as elsewhere", () => {
    const url = SERVERS.ollama.url;
    for (const model of ["big-model:cloud", "big-model:120b-cloud"]) {
      expect(outsideTarget(url, model)).toBe(`${url}#${model}`);
      expect(isLocalWriter({ service: "ollama", url, model, contextTokens: 4096 })).toBe(false);
    }
    expect(outsideHost(url)).toBe("ollama.com");
    expect(isLocalWriter({ service: "ollama", url, model: "cloudy-7b", contextTokens: 4096 })).toBe(true);
  });

  it("warns about an unencrypted address beyond this PC", () => {
    expect(isUnencrypted("http://192.168.1.20:1234/v1")).toBe(true);
    expect(isUnencrypted("http://localhost:1234/v1")).toBe(false);
    expect(isUnencrypted("https://api.example.com/v1")).toBe(false);
  });
});

describe("writerName", () => {
  it("is the service's name, or the address of a server without one", () => {
    expect(writerName({ service: "claude", model: "sonnet" })).toBe("Claude");
    const server = { url: "https://llm.example.com:8443/v1", model: "m", contextTokens: 4096 };
    expect(writerName({ service: "ollama", ...server })).toBe("Ollama");
    expect(writerName({ service: "custom", ...server })).toBe("llm.example.com:8443");
  });
});

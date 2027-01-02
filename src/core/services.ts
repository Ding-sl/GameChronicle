/**
 * The writing services the user can choose: Claude
 * Code, or any server that speaks OpenAI's API, on this PC or elsewhere. Nothing here
 * knows about a particular model.
 */

export const SERVER_IDS = ["lmstudio", "ollama", "openai", "mistral", "openrouter", "custom"] as const;
export type ServerId = (typeof SERVER_IDS)[number];
export type ServiceId = "claude" | ServerId;
export const SERVICE_IDS: readonly ServiceId[] = ["claude", ...SERVER_IDS];

/** Local servers load a model with about this much context unless told otherwise. */
const LOCAL_CONTEXT = 4096;
const ONLINE_CONTEXT = 32_768;
/** Below this, the instructions alone leave no room for a story. */
export const MIN_CONTEXT = 4096;

/** Starting values only: the user can change every one of them. */
export const SERVERS: Record<ServerId, { name: string; url: string; contextTokens: number }> = {
  lmstudio: { name: "LM Studio", url: "http://localhost:1234/v1", contextTokens: LOCAL_CONTEXT },
  ollama: { name: "Ollama", url: "http://localhost:11434/v1", contextTokens: LOCAL_CONTEXT },
  openai: { name: "OpenAI", url: "https://api.openai.com/v1", contextTokens: ONLINE_CONTEXT },
  mistral: { name: "Mistral", url: "https://api.mistral.ai/v1", contextTokens: ONLINE_CONTEXT },
  openrouter: { name: "OpenRouter", url: "https://openrouter.ai/api/v1", contextTokens: ONLINE_CONTEXT },
  custom: { name: "", url: "", contextTokens: LOCAL_CONTEXT },
};

/** What the user set for one server; kept when they switch to another. */
export interface ServerSettings {
  url: string;
  model: string;
  /** How much the model can read and write in one call, in tokens. */
  contextTokens: number;
  /** What the user agreed to send data to (see `outsideTarget`); absent before they did. */
  confirmedFor?: string;
}

/** The part of the config about the writing service. */
export interface ServiceConfig {
  /** Absent until one is chosen: Claude. */
  service?: ServiceId;
  servers?: Partial<Record<ServerId, ServerSettings>>;
}

export interface ClaudeWriter {
  service: "claude";
  model: string;
}

export interface ServerWriter {
  service: ServerId;
  url: string;
  /** Empty until the user chose one. */
  model: string;
  contextTokens: number;
}

/** What writes the texts: a service and a model. */
export type Writer = ClaudeWriter | ServerWriter;

export const isServer = (writer: Writer): writer is ServerWriter => writer.service !== "claude";

export function serverSettings(config: ServiceConfig, id: ServerId): ServerSettings {
  const { url, contextTokens } = SERVERS[id];
  return { url, model: "", contextTokens, ...config.servers?.[id] };
}

export function resolveWriter(config: ServiceConfig & { model: string }): Writer {
  const id = SERVER_IDS.find((s) => s === config.service);
  if (!id) return { service: "claude", model: config.model };
  const { url, model, contextTokens } = serverSettings(config, id);
  return { service: id, url, model, contextTokens };
}

/** A server's address without a trailing slash; null when it is not one. */
export function parseServerUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const isPlain = !url.username && !url.password && !url.search && !url.hash;
  if (!["http:", "https:"].includes(url.protocol) || !url.hostname || !isPlain) return null;
  return url.href.replace(/\/+$/, "");
}

const hostOf = (url: string): string => (parseServerUrl(url) ? new URL(url).host : url);

/** Whether two writers send the same texts to the same place, and write with the same model. */
export function isSameWriter(a: Writer, b: Writer): boolean {
  if (a.service !== b.service || a.model.trim() !== b.model.trim()) return false;
  if (!isServer(a) || !isServer(b)) return true;
  const addressOf = ({ url }: ServerWriter) => parseServerUrl(url) ?? url;
  return addressOf(a) === addressOf(b) && a.contextTokens === b.contextTokens;
}

/** Name shown to the user: the service's, or the server's address when it has none. */
export function writerName(writer: Writer): string {
  if (!isServer(writer)) return "Claude";
  return SERVERS[writer.service].name || hostOf(writer.url);
}

export function isOnThisPc(url: string): boolean {
  if (!parseServerUrl(url)) return false;
  const { hostname } = new URL(url);
  return hostname === "localhost" || hostname === "[::1]" || /^127(\.\d+){3}$/.test(hostname);
}

/** Ollama's server on this PC hands the models with this tag over to ollama.com. */
const isCloudModel = (model: string): boolean => /[:-]cloud$/i.test(model.trim());

/** Whether the model itself runs on this PC, so that it competes with a running game. */
export const isLocalWriter = (writer: Writer): boolean =>
  isServer(writer) && isOnThisPc(writer.url) && !isCloudModel(writer.model);

/** Where the player's data would go outside this PC; null when it stays on it. */
export function outsideTarget(url: string, model: string): string | null {
  if (!isOnThisPc(url)) return url;
  return isCloudModel(model) ? `${url}#${model.trim()}` : null;
}

/** The machine that gets the data in that case, as shown to the user. */
export const outsideHost = (url: string): string => (isOnThisPc(url) ? "ollama.com" : hostOf(url));

/** Data and key would travel unencrypted, beyond this PC. */
export const isUnencrypted = (url: string): boolean => /^http:/i.test(url.trim()) && !isOnThisPc(url);

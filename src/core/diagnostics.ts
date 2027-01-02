/**
 * Diagnostics on demand: does the writing service answer, are the app's files readable, and is the
 * latest partie of each enabled game read in full? Nothing is written.
 */
import { loadView } from "./chronicle";
import { AppError, errorDetail, type ClaudeFailure } from "./errors";
import { withoutCaches } from "./games/cacheFile";
import { joinPath, type Io } from "./io";
import type { Language, Localized } from "./language";
import { isServer, writerName, type Writer } from "./services";
import { loadChronicle, loadConfig, loadDismissed, loadNotes, loadTodos } from "./store";
import { storedCharacterIds } from "./transfer";
import { BACKUP_SETTING, type CharacterSummary, type GameModule } from "./types";
import { withWarnings, type Warning, type WarningArea } from "./warnings";
import { write } from "./writer";

export type CheckStatus = "ok" | "warning" | "problem";

/** What a check found; the interface turns it into a sentence. */
export type CheckInfo =
  | { code: "claudeInstalled"; version: string }
  | { code: "claudeMissing"; detail: string }
  | { code: "claudeAnswers"; model: string; durationMs: number }
  | { code: "claudeNoAnswer"; seconds: number }
  | { code: "claudeFailed"; model: string; detail: string; cause?: ClaudeFailure }
  /** `server`: the service's name, or its address. */
  | { code: "serverAnswers"; server: string; model: string; durationMs: number }
  | { code: "serverNoAnswer"; server: string; seconds: number }
  | { code: "serverFailed"; error: unknown }
  /** `count`: parties whose data the app holds. */
  | { code: "appFiles"; count: number }
  | { code: "appFileUnreadable"; path: string; detail: string }
  | { code: "folderFound"; key: string; label: Localized; path: string }
  /** `path` is null when the automatic search found none. */
  | { code: "folderMissing"; key: string; label: Localized; path: string | null }
  | { code: "backupLatest"; dateMs: number }
  | { code: "backupNone" }
  | { code: "noPartie" }
  | { code: "partieRead"; name: string; saves: number; episodes: number }
  | { code: "partieUnreadable"; error: unknown }
  /** Read, but without some of its material. */
  | { code: "partlyRead"; area: WarningArea; warnings: Warning[] }
  | { code: "checkFailed"; error: unknown };

export interface Check {
  status: CheckStatus;
  info: CheckInfo;
}

export const SERVICE_SECTION = "service";
export const APP_SECTION = "app";

export interface Section {
  /** SERVICE_SECTION, APP_SECTION or a game's id. */
  id: string;
  checks: Check[];
  /** Names and ids of the parties seen, so the report can leave them out: an id may hold a name. */
  names: string[];
}

const ok = (info: CheckInfo): Check => ({ status: "ok", info });
const warning = (info: CheckInfo): Check => ({ status: "warning", info });
const problem = (info: CheckInfo): Check => ({ status: "problem", info });

/** The same access with every write left out, caches included. */
export function readOnlyIo(io: Io): Io {
  return {
    ...io,
    writeText: async () => {},
    copyFile: async () => false,
    moveToTrash: undefined,
  };
}

// --- The writing service -------------------------------------------------------------

/** Without a network Claude Code retries for about three minutes before giving up. */
export const CLAUDE_TIMEOUT_MS = 30_000;
/** A local server may first have to load its model. */
export const SERVER_TIMEOUT_MS = 120_000;

const TEST_REQUEST = {
  prompt: "Set ok to true.",
  systemPrompt: "This is a connection test. Answer with the requested JSON only.",
  jsonSchema: {
    type: "object",
    properties: { ok: { type: "boolean" } },
    required: ["ok"],
    additionalProperties: false,
  },
};

/** One real call to the service, with nothing from the user in it. Rejects only when `signal` aborts. */
export async function testWriter(io: Io, writer: Writer, signal?: AbortSignal): Promise<Check> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const timeoutMs = isServer(writer) ? SERVER_TIMEOUT_MS : CLAUDE_TIMEOUT_MS;
  const server = writerName(writer);
  const { model } = writer;
  let hasTimedOut = false;
  const timer = setTimeout(() => {
    hasTimedOut = true;
    stop();
  }, timeoutMs);
  const startedAt = Date.now();
  try {
    await write(io, writer, TEST_REQUEST, controller.signal);
    const durationMs = Date.now() - startedAt;
    return ok(isServer(writer) ? { code: "serverAnswers", server, model, durationMs } : { code: "claudeAnswers", model, durationMs });
  } catch (error) {
    signal?.throwIfAborted();
    const seconds = timeoutMs / 1000;
    if (isServer(writer)) {
      return problem(hasTimedOut ? { code: "serverNoAnswer", server, seconds } : { code: "serverFailed", error });
    }
    return problem(hasTimedOut ? { code: "claudeNoAnswer", seconds } : claudeFailure(error, model));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

function claudeFailure(error: unknown, model: string): CheckInfo {
  const info = error instanceof AppError ? error.info : null;
  if (info?.code === "claudeLaunch") return { code: "claudeMissing", detail: info.detail };
  if (info?.code === "claudeError") return { code: "claudeFailed", model, detail: info.detail, cause: info.cause };
  return { code: "claudeFailed", model, detail: errorDetail(error) };
}

/** A real call, after Claude Code's version for Claude; no call when it cannot even start. */
export async function checkService(io: Io, writer: Writer, signal?: AbortSignal): Promise<Section> {
  const section: Section = { id: SERVICE_SECTION, checks: [], names: [] };
  if (!isServer(writer) && io.claudeVersion) {
    try {
      section.checks.push(ok({ code: "claudeInstalled", version: await io.claudeVersion() }));
    } catch (error) {
      section.checks.push(problem({ code: "claudeMissing", detail: errorDetail(error) }));
      return section;
    }
  }
  section.checks.push(await testWriter(io, writer, signal));
  return section;
}

// --- The app's own files --------------------------------------------------------------

async function checkApp(io: Io, games: GameModule[]): Promise<Section> {
  const unreadable: Check[] = [];
  const names: string[] = [];
  const read = async (load: () => Promise<unknown>) => {
    try {
      await load();
    } catch (error) {
      const info = error instanceof AppError ? error.info : null;
      unreadable.push(
        problem(
          info?.code === "unreadableFile"
            ? { code: "appFileUnreadable", path: info.path, detail: info.detail }
            : { code: "checkFailed", error },
        ),
      );
    }
  };
  await read(() => loadConfig(io));
  for (const game of games) {
    await read(async () => {
      for (const id of await storedCharacterIds(io, game.id)) {
        names.push(id);
        await read(() => loadChronicle(io, game.id, id));
        await read(() => loadNotes(io, game.id, id));
        await read(() => loadTodos(io, game.id, id));
        await read(() => loadDismissed(io, game.id, id));
      }
    });
  }
  const checks = unreadable.length > 0 ? unreadable : [ok({ code: "appFiles", count: names.length })];
  return { id: APP_SECTION, checks, names };
}

// --- Games ----------------------------------------------------------------------------

async function checkFolders(io: Io, game: GameModule): Promise<Check[]> {
  const folders = await game.resolveFolders(io);
  const checks: Check[] = [];
  for (const { key, label, kind } of game.settingFields) {
    if (key === BACKUP_SETTING || kind === "switch") continue;
    const path = folders[key] ?? null;
    if (path && (await io.exists(path))) checks.push(ok({ code: "folderFound", key, label, path }));
    else checks.push(warning({ code: "folderMissing", key, label, path }));
  }
  return checks;
}

/** Date of the newest file under a folder, or 0 when it holds none. */
async function newestFileMs(io: Io, dir: string): Promise<number> {
  let newest = 0;
  for (const entry of await io.listDir(dir)) {
    const date = entry.isDir ? await newestFileMs(io, joinPath(dir, entry.name)) : entry.mtimeMs;
    newest = Math.max(newest, date);
  }
  return newest;
}

/** A copy keeps the date of the save it was made from. */
async function checkBackups(io: Io, game: GameModule): Promise<Check[]> {
  let newest = 0;
  for (const dir of await game.backupFolders(io)) newest = Math.max(newest, await newestFileMs(io, dir));
  return [newest > 0 ? ok({ code: "backupLatest", dateMs: newest }) : warning({ code: "backupNone" })];
}

const latestOf = (characters: CharacterSummary[]): CharacterSummary | undefined =>
  characters.reduce<CharacterSummary | undefined>((a, b) => (a && a.lastPlayedMs >= b.lastPlayedMs ? a : b), undefined);

/** Reads the partie played last exactly as opening its chronicle does. */
async function checkLatestPartie(io: Io, game: GameModule, language: Language, names: string[]): Promise<Check[]> {
  const warnings: Warning[] = [];
  const partie = await withWarnings(
    (w) => warnings.push(w),
    async (): Promise<Check> => {
      try {
        const characters = await game.listCharacters(io);
        names.push(...characters.flatMap((c) => [c.name, c.id]));
        const latest = latestOf(characters);
        if (!latest) return warning({ code: "noPartie" });
        const { character, episodes } = await loadView(io, game, latest.id, language);
        const { name, saveCount: saves } = character;
        return ok({ code: "partieRead", name, saves, episodes: episodes.length });
      } catch (error) {
        return problem({ code: "partieUnreadable", error });
      }
    },
  );
  const areas = [...new Set(warnings.map((w) => w.area))];
  return [
    partie,
    ...areas.map((area) =>
      warning({ code: "partlyRead", area, warnings: warnings.filter((w) => w.area === area) }),
    ),
  ];
}

async function checkGame(io: Io, game: GameModule, language: Language): Promise<Section> {
  const section: Section = { id: game.id, checks: [], names: [] };
  const steps = [
    () => checkFolders(io, game),
    () => checkBackups(io, game),
    () => checkLatestPartie(io, game, language, section.names),
  ];
  for (const step of steps) {
    try {
      section.checks.push(...(await step()));
    } catch (error) {
      section.checks.push(problem({ code: "checkFailed", error }));
    }
  }
  return section;
}

// --- Everything -----------------------------------------------------------------------

export interface DiagnosticsOptions {
  writer: Writer;
  /** Every supported game: their stored data is checked, enabled or not. */
  games: GameModule[];
  /**
   * Ids of the games to read. Their modules should be new ones: a module in use keeps in
   * memory what it read earlier, which would hide a file that has become unreadable.
   */
  enabled: string[];
  /** Writing language: the one the games' texts are read in. */
  language: Language;
  /** Aborting stops after the current section; the promise then rejects. */
  signal?: AbortSignal;
  onStart: (sectionId: string) => void;
  onSection: (section: Section) => void;
}

export async function runDiagnostics(io: Io, options: DiagnosticsOptions): Promise<void> {
  const { writer, games, enabled, language, signal } = options;
  const reader = readOnlyIo(io);
  const sections: [id: string, check: () => Promise<Section>][] = [
    [SERVICE_SECTION, () => checkService(io, writer, signal)],
    [APP_SECTION, () => checkApp(reader, games)],
    ...games
      .filter((game) => enabled.includes(game.id))
      .map((game): [string, () => Promise<Section>] => [game.id, () => checkGame(withoutCaches(reader), game, language)]),
  ];
  for (const [id, check] of sections) {
    signal?.throwIfAborted();
    options.onStart(id);
    const section = await check();
    signal?.throwIfAborted();
    options.onSection(section);
  }
}

export function countByStatus(sections: Section[], status: CheckStatus): number {
  return sections.reduce((n, section) => n + section.checks.filter((c) => c.status === status).length, 0);
}

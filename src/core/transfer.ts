/**
 * Export and import of the app's own data for one game: every character's chronicle
 * (episodes, status, chapters, earlier versions), notes, tasks and the threads removed from
 * "Statut". Saves, dialogue
 * histories and machine paths are never part of it: they belong to the user's game, not to
 * the app.
 */
import { AppError, errorDetail } from "./errors";
import { isSameText, MAX_PREVIOUS_VERSIONS, versionOf, type EpisodeVersion } from "./history";
import { joinPath, type Io } from "./io";
import {
  loadChronicle,
  loadDismissed,
  loadNotes,
  loadTodos,
  saveChronicle,
  saveDismissed,
  saveNotes,
  saveTodos,
  type Chronicle,
  type Notes,
  type StoredEpisode,
  type StoredStatus,
} from "./store";
import { mergeDismissed, parseDismissed, type DismissedThread } from "./threads";
import { parseTodos, type Todo } from "./todos";

export const EXPORT_FORMAT = "game-chronicle/game-data";
export const EXPORT_VERSION = 1;
/** Safety copies kept per game before an import changes existing data. */
export const MAX_SAFETY_COPIES = 5;

const CHARACTER_FILES = ["chronicle.json", "notes.json", "todos.json", "dismissed.json"];

export interface CharacterRecords {
  chronicle: Chronicle;
  notes: Notes;
  todos: Todo[];
  /** Absent from files exported before threads could be removed. */
  dismissed?: DismissedThread[];
}

export interface GameExport {
  format: typeof EXPORT_FORMAT;
  version: number;
  gameId: string;
  exportedAt: string;
  characters: Record<string, CharacterRecords>;
}

/** replace: the file wins; skip: existing characters stay as they are; merge: see mergeCharacter. */
export type ImportMode = "replace" | "skip" | "merge";

// --- Reading what the app holds -------------------------------------------------------

/** Characters of a game that have data in the app (any of their files). */
export async function storedCharacterIds(io: Io, gameId: string): Promise<string[]> {
  const dir = joinPath(io.dataDir, gameId);
  if (!(await io.exists(dir))) return [];
  const ids: string[] = [];
  for (const entry of await io.listDir(dir)) {
    if (!entry.isDir) continue;
    for (const file of CHARACTER_FILES) {
      if (await io.exists(joinPath(dir, entry.name, file))) {
        ids.push(entry.name);
        break;
      }
    }
  }
  return ids.sort();
}

async function loadRecords(io: Io, gameId: string, characterId: string): Promise<CharacterRecords> {
  return {
    chronicle: await loadChronicle(io, gameId, characterId),
    notes: await loadNotes(io, gameId, characterId),
    todos: await loadTodos(io, gameId, characterId),
    dismissed: await loadDismissed(io, gameId, characterId),
  };
}

async function saveRecords(io: Io, gameId: string, characterId: string, records: CharacterRecords): Promise<void> {
  await saveChronicle(io, gameId, characterId, records.chronicle);
  await saveNotes(io, gameId, characterId, records.notes);
  await saveTodos(io, gameId, characterId, records.todos);
  await saveDismissed(io, gameId, characterId, records.dismissed ?? []);
}

export async function exportGame(io: Io, gameId: string, now = new Date()): Promise<GameExport> {
  const characters: Record<string, CharacterRecords> = {};
  for (const id of await storedCharacterIds(io, gameId)) characters[id] = await loadRecords(io, gameId, id);
  return { format: EXPORT_FORMAT, version: EXPORT_VERSION, gameId, exportedAt: now.toISOString(), characters };
}

export const serializeExport = (data: GameExport) => JSON.stringify(data, null, 2);

// --- Validating a file ------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isOptionalString = (v: unknown) => v === undefined || isString(v);

/** A character id becomes a folder name: no separators, no "..", nothing hidden. */
const SAFE_ID = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/;
const isSafeId = (id: string) => SAFE_ID.test(id) && !id.includes("..");

function fail(detail: string): never {
  throw new AppError({ code: "invalidExport", detail });
}

function checkDeaths({ deaths }: Json, where: string): void {
  if (deaths !== undefined && (!Array.isArray(deaths) || !deaths.every(isString))) fail(`${where}: malformed deaths`);
}

function checkText(v: unknown, where: string): void {
  if (!isObject(v) || !isString(v.title) || !isString(v.summary) || !isString(v.generatedAt)) {
    fail(`${where}: title, summary or date missing`);
  }
  if (!isOptionalString(v.language) || !isOptionalString(v.model)) fail(`${where}: malformed language or model`);
  const { correction } = v;
  if (correction !== undefined && (!isObject(correction) || !isString(correction.title) || !isString(correction.summary))) {
    fail(`${where}: malformed correction`);
  }
  checkDeaths(v, where);
}

function checkStored(v: unknown, where: string): void {
  checkText(v, where);
  if (!isString((v as Json).sourceHash)) fail(`${where}: source hash missing`);
  const { promptVersion } = v as Json;
  if (promptVersion !== undefined && typeof promptVersion !== "number") fail(`${where}: malformed prompt version`);
}

function checkStatus(v: unknown, where: string): void {
  if (!isObject(v) || !isString(v.whereNow) || !isString(v.sourceHash) || !isString(v.generatedAt)) {
    fail(`${where}: malformed status`);
  }
  if (!Array.isArray(v.openThreads) || !v.openThreads.every(isString)) fail(`${where}: malformed open threads`);
  checkDeaths(v, where);
}

function checkRecord(v: unknown, where: string, checkValue: (value: unknown, where: string) => void): void {
  if (!isObject(v)) fail(`${where}: not an object`);
  for (const [key, value] of Object.entries(v)) checkValue(value, `${where} ${key}`);
}

function checkChronicle(v: unknown, where: string): void {
  if (!isObject(v)) fail(`${where}: chronicle missing`);
  checkRecord(v.episodes, `${where} episodes`, checkStored);
  if (v.status !== undefined) checkStatus(v.status, `${where} status`);
  if (v.chapters !== undefined) checkRecord(v.chapters, `${where} chapters`, checkStored);
  if (v.history !== undefined) {
    checkRecord(v.history, `${where} history`, (versions, at) => {
      if (!Array.isArray(versions)) fail(`${at}: not a list`);
      versions.forEach((version, i) => checkText(version, `${at} #${i + 1}`));
    });
  }
}

/** Reads an export file for `gameId`; throws an AppError when it cannot be imported. */
export function parseGameExport(text: string, gameId: string): GameExport {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    fail(errorDetail(error));
  }
  if (!isObject(data) || data.format !== EXPORT_FORMAT) fail("not a Game Chronicle export");
  if (typeof data.version !== "number") fail("format version missing");
  if (data.version > EXPORT_VERSION) throw new AppError({ code: "newerExport", version: data.version });
  if (!isString(data.gameId)) fail("game missing");
  if (data.gameId !== gameId) throw new AppError({ code: "exportOtherGame", gameId: data.gameId });
  if (!isString(data.exportedAt) || !isObject(data.characters)) fail("date or characters missing");
  for (const [id, records] of Object.entries(data.characters)) {
    if (!isSafeId(id)) fail(`invalid character id ${JSON.stringify(id)}`);
    if (!isObject(records)) fail(`character ${id}: not an object`);
    checkChronicle(records.chronicle, `character ${id}`);
    checkRecord(records.notes, `character ${id} notes`, (note, at) => isString(note) || fail(`${at}: not text`));
    try {
      parseTodos({ items: records.todos });
    } catch (error) {
      fail(`character ${id} tasks: ${errorDetail(error)}`);
    }
    try {
      if (records.dismissed !== undefined) parseDismissed({ items: records.dismissed });
    } catch (error) {
      fail(`character ${id} removed threads: ${errorDetail(error)}`);
    }
  }
  return data as unknown as GameExport;
}

// --- Merging ----------------------------------------------------------------------------

/** The later of two texts by date; the current one on a tie. */
const later = <T extends { generatedAt: string }>(current: T, imported: T) =>
  imported.generatedAt > current.generatedAt ? imported : current;

/** Same words, and the same correction or none: otherwise one of them would lose the player's. */
const isSameVersion = (a: EpisodeVersion, b: EpisodeVersion) =>
  isSameText(a, b) &&
  (a.correction && b.correction ? isSameText(a.correction, b.correction) : a.correction === b.correction);

/** Both histories plus the text that lost, newest first, each text once, the current one left out. */
function mergeHistory(kept: StoredEpisode, versions: EpisodeVersion[]): EpisodeVersion[] {
  const merged: EpisodeVersion[] = [];
  for (const version of [...versions].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))) {
    if (isSameVersion(version, kept) || merged.some((m) => isSameVersion(m, version))) continue;
    merged.push(version);
  }
  return merged.slice(0, MAX_PREVIOUS_VERSIONS);
}

function mergeChronicles(current: Chronicle, imported: Chronicle): Chronicle {
  const episodes: Record<string, StoredEpisode> = {};
  const history: Record<string, EpisodeVersion[]> = {};
  const ids = new Set([...Object.keys(current.episodes), ...Object.keys(imported.episodes)]);
  for (const id of ids) {
    const a = current.episodes[id];
    const b = imported.episodes[id];
    const kept = a && b ? later(a, b) : (a ?? b);
    episodes[id] = kept;
    const lost = a && b && kept === a ? b : a && b ? a : undefined;
    const versions = [...(current.history?.[id] ?? []), ...(imported.history?.[id] ?? []), ...(lost ? [versionOf(lost)] : [])];
    const merged = mergeHistory(kept, versions);
    if (merged.length > 0) history[id] = merged;
  }
  const chapters: Record<string, StoredEpisode> = { ...imported.chapters, ...current.chapters };
  for (const [key, chapter] of Object.entries(imported.chapters ?? {})) {
    const own = current.chapters?.[key];
    chapters[key] = own ? later(own, chapter) : chapter;
  }
  const status: StoredStatus | undefined =
    current.status && imported.status ? later(current.status, imported.status) : (current.status ?? imported.status);
  return {
    episodes,
    ...(status ? { status } : {}),
    ...(Object.keys(chapters).length > 0 ? { chapters } : {}),
    ...(Object.keys(history).length > 0 ? { history } : {}),
  };
}

/** Two different notes on one episode are both kept: the imported one follows `marker`. */
function mergeNotes(current: Notes, imported: Notes, marker: string): Notes {
  const notes: Notes = { ...imported, ...current };
  for (const [id, note] of Object.entries(imported)) {
    const own = current[id];
    if (own === undefined || own.includes(note)) continue;
    notes[id] = note.includes(own) ? note : `${own}\n\n${marker}\n${note}`;
  }
  return notes;
}

/**
 * Tasks of both sides, by id. For one task in two states, the one ticked off wins (the most
 * recently ticked if both are); otherwise the current one, since edits carry no date.
 */
function mergeTodos(current: Todo[], imported: Todo[]): Todo[] {
  const merged = [...current];
  for (const task of imported) {
    const i = merged.findIndex((t) => t.id === task.id);
    if (i < 0) merged.push(task);
    else if (task.doneAt && (!merged[i].doneAt || task.doneAt > merged[i].doneAt)) merged[i] = task;
  }
  return merged;
}

/** "Merge" import of one character: later texts win, the others become earlier versions. */
export function mergeCharacter(current: CharacterRecords, imported: CharacterRecords, noteMarker: string): CharacterRecords {
  return {
    chronicle: mergeChronicles(current.chronicle, imported.chronicle),
    notes: mergeNotes(current.notes, imported.notes, noteMarker),
    todos: mergeTodos(current.todos, imported.todos),
    dismissed: mergeDismissed(current.dismissed ?? [], imported.dismissed ?? []),
  };
}

// --- Importing --------------------------------------------------------------------------

export interface ImportPlan {
  /** Characters of the file the app does not have yet. */
  added: string[];
  /** Characters of the file the app already has data for. */
  existing: string[];
}

export async function planImport(io: Io, data: GameExport): Promise<ImportPlan> {
  const stored = new Set(await storedCharacterIds(io, data.gameId));
  const ids = Object.keys(data.characters).sort();
  return { added: ids.filter((id) => !stored.has(id)), existing: ids.filter((id) => stored.has(id)) };
}

const safetyDir = (io: Io, gameId: string) => joinPath(io.dataDir, "import-backups", gameId);

/**
 * Exports the game's current data into the next of MAX_SAFETY_COPIES slots: an empty one,
 * else the oldest. Slots are overwritten in turn, never deleted. Returns the file's path.
 */
export async function writeSafetyCopy(io: Io, gameId: string, now = new Date()): Promise<string> {
  const dir = safetyDir(io, gameId);
  const names = Array.from({ length: MAX_SAFETY_COPIES }, (_, i) => `safety-${i + 1}.json`);
  const entries = (await io.exists(dir)) ? await io.listDir(dir) : [];
  const age = new Map(entries.filter((e) => !e.isDir).map((e) => [e.name, e.mtimeMs]));
  const name =
    names.find((n) => !age.has(n)) ?? [...names].sort((a, b) => (age.get(a) ?? 0) - (age.get(b) ?? 0))[0];
  const path = joinPath(dir, name);
  await io.writeText(path, serializeExport(await exportGame(io, gameId, now)));
  return path;
}

export interface ImportReport {
  /** Characters written (added, replaced or merged). */
  written: string[];
  /** Safety copy made before existing data changed; null when nothing existing was touched. */
  safetyCopy: string | null;
}

/** Writes the file's characters with `mode` for the ones the app already has. */
export async function applyImport(
  io: Io,
  data: GameExport,
  mode: ImportMode,
  noteMarker: string,
  now = new Date(),
): Promise<ImportReport> {
  const { added, existing } = await planImport(io, data);
  const touched = mode === "skip" ? [] : existing;
  const safetyCopy = touched.length > 0 ? await writeSafetyCopy(io, data.gameId, now) : null;
  for (const id of added) await saveRecords(io, data.gameId, id, data.characters[id]);
  for (const id of touched) {
    const imported = data.characters[id];
    const records =
      mode === "merge" ? mergeCharacter(await loadRecords(io, data.gameId, id), imported, noteMarker) : imported;
    await saveRecords(io, data.gameId, id, records);
  }
  return { written: [...added, ...touched], safetyCopy };
}

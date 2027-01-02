/**
 * Elden Ring (2022). One save per Steam account, overwritten as the player goes, with up to
 * ten characters. It records bosses, Sites of Grace, regions, items and deaths, and no text.
 * The mods Seamless Co-op and ELDEN RING Reforged keep the same format in files of their own. A
 * partie is a character: each New Game+ is another one. See docs/elden-ring.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language } from "../../language";
import type { BackupReport, CharacterData, CharacterSummary, GameModule, ProgressItem } from "../../types";
import { warn } from "../../warnings";
import { copySave } from "../copySave";
import { findSteamGame } from "../steam";
import { ELDEN_RING_COVERAGE } from "./coverage";
import { md5 } from "./md5";
import { localName, placeOfMap } from "./names";
import { formatIdentities, readIdentities, withFound } from "./identities";
import { attributeDates, formatDecidedDates, readBossDates, readDecidedDates, STEAM_APP_ID, type DatedBosses, type DecidedDates } from "./pastDates";
import { charactersOf, decidedFor, lastOf, partiesOf, pointsOf, SAVE_KINDS, type FoundState, type Lineage, type Partie, type SaveKind } from "./parties";
import { progressByPoint } from "./progress";
import { isKeepable, readKeptFiles, writeKeptFiles, type KeptFile } from "./fileCache";
import { DamagedSaveError, readListDigest, readSaveFile, type SaveFile, type SlotState } from "./saveFile";
import { defaultEldenRingSettings, ELDEN_RING_ID, settingFields, type EldenRingSettings } from "./settings";

export { ELDEN_RING_ID } from "./settings";
const STEAM_FOLDER = "ELDEN RING";
const GAME_EXE = "eldenring.exe";
/** The game's save, those of the mods, and the state before each, kept beside it. */
const LIVE_FILE = /^ER0000\.(sl2|co2|err)(?:\.bak)?$/i;
const CURRENT_FILE = /^ER0000\.(?:sl2|co2|err)$/i;
/** Copies that ELDEN RING Reforged makes of its save. */
const REFORGED_BACKUP_DIR = "ERR Backups";
const REFORGED_BACKUP_FILE = /ER0000\.(err)$/i;
/** The folder of a Steam account: its 64-bit id, whose lower half is the number the saves hold. */
const ACCOUNT_DIR = /^\d{1,20}$/;
function accountOf(dir: string): number | undefined {
  const name = dir.split(/[\\/]/).filter(Boolean).pop() ?? "";
  return ACCOUNT_DIR.test(name) ? Number(BigInt(name) & 0xffffffffn) : undefined;
}
/** Backed-up save: `<date in seconds>-<what it holds>.sl2`, in the folder of its kind. */
const COPY_FILE = /^(\d+)-[0-9a-f]+\.(?:sl2|co2|err)$/i;
/** Dates of the bosses, beside the copies. */
const DATES_DIR = "steam";
const DATES_FILE = "dates.json";
/** Ids of the characters, in the app's folder of the game, with the notes they lead to. */
const IDS_FILE = "ids.json";

const KIND_SUFFIX: Record<SaveKind, string> = { sl2: "", co2: " — Seamless Co-op", err: " — Reforged" };

interface FoundFile {
  kind: SaveKind;
  path: string;
  mtimeMs: number;
  size: number;
  /** When the game wrote it: a copy may have another date of its own. */
  savedAtSec: number;
  /** The game goes on from this file: neither a copy nor the state before. */
  isCurrent: boolean;
  /** Number of the Steam account its folder is named after; absent for a copy, or a folder with another name. */
  account?: number;
}
interface ReadFile extends FoundFile {
  save: SaveFile;
}
/** What could not be read of a file: everything, or one character. */
interface Unread {
  file: FoundFile;
  character?: string;
  error: unknown;
}

const detailOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What a file holds: two with the same key tell the same. */
function contentKey({ slots }: SaveFile): string {
  const text = slots.map(({ slot, digest, playtimeSec }) => `${slot}:${digest}:${playtimeSec}`).join("|");
  return md5(new TextEncoder().encode(text)).slice(0, 16);
}

/**
 * Whether the parties can be told without a file of the game's folder that was not read. One that
 * could not be opened may be read later: only its own copy stands for it. A damaged one never could
 * be told, unless it is the latest, which the game may still be writing.
 */
function isDispensable({ file, character, error }: Unread, copies: ReadFile[]): boolean {
  const isDamaged = character !== undefined || error instanceof DamagedSaveError;
  return copies.some(
    ({ kind, savedAtSec, save }) =>
      kind === file.kind &&
      (file.account === undefined || file.account === save.account) &&
      (savedAtSec === file.savedAtSec || (isDamaged && savedAtSec > file.savedAtSec)),
  );
}

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** Whether a character of this kind of save may be in what was not read, or be told otherwise by it. */
const mayHold = ({ file, character }: Unread, kind: SaveKind, name: string) =>
  // A character of a mod is left out while the game's own save has it as it is.
  (file.kind === kind || file.kind === "sl2") && (character === undefined || character === name);

/** The last reading of each file of ids, by path: two at once would give the same id twice. */
const identifying = new Map<string, Promise<unknown>>();
function oneAtATime<T>(path: string, run: () => Promise<T>): Promise<T> {
  const result = (identifying.get(path) ?? Promise.resolve()).then(run);
  identifying.set(path, result.catch(() => {})); // told by the caller
  return result;
}

/** `overrides` come from the user's config; places are listed in the interface's language. */
export function createEldenRingModule(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
  uiLanguage: Language = FALLBACK_LANGUAGE,
): GameModule {
  const defaults = defaultEldenRingSettings(paths);
  const settings: EldenRingSettings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };
  const datesPath = joinPath(settings.backupRoot, DATES_DIR, DATES_FILE);
  const idsPath = joinPath(paths.dataDir, ELDEN_RING_ID, IDS_FILE);

  async function installDir(io: Io): Promise<string | null> {
    const dir = await findSteamGame(io, STEAM_FOLDER, ["Game", GAME_EXE]);
    return dir && joinPath(dir, "Game");
  }

  // A file is read once, and again when it changes; a character left as it was, once for all files.
  const files = new Map<string, { version: string; save: Promise<SaveFile> }>();
  /** What was kept on disk of the files, until each one is seen to hold it still. */
  const unconfirmed = new Map<string, KeptFile>();
  const states = new Map<string, SlotState>();
  const keyOfPath = (path: string) => path.toLowerCase();
  const versionOf = ({ mtimeMs, size }: FoundFile) => `${mtimeMs}|${size}`;

  /** The files kept on disk, by path, with their versions: taken once, before the first reading. */
  let kept: Promise<Map<string, string>> | null = null;
  const versionsOf = (found: KeptFile[]) => new Map(found.map(({ path, version }) => [path, version]));
  function keptFiles(io: Io): Promise<Map<string, string>> {
    kept ??= readKeptFiles(io, states).then((found) => {
      for (const file of found) if (!files.has(file.path)) unconfirmed.set(file.path, file);
      return versionsOf(found);
    });
    return kept;
  }

  /** What was kept of a file, if it still holds it: a disk or a power cut may damage a copy and leave its date. */
  async function confirmed(io: Io, { path, size }: FoundFile, save: SaveFile): Promise<SaveFile> {
    return (await readListDigest(io, path)) === save.listDigest ? save : readSaveFile(io, path, size, states);
  }

  /** Writes what was read of the files, when one of them was read since the last time. */
  async function recordFiles(io: Io, read: ReadFile[]): Promise<void> {
    const keepable = read.filter(({ save }) => isKeepable(save)).map((file) => ({ path: keyOfPath(file.path), version: versionOf(file), save: file.save }));
    const known = await keptFiles(io);
    if (keepable.every(({ path, version }) => known.get(path) === version)) return;
    await writeKeptFiles(io, keepable);
    kept = Promise.resolve(versionsOf(keepable));
  }

  /** The files that can be read; the others are left out, with a warning. */
  async function readFiles(io: Io, found: FoundFile[], onUnread?: (unread: Unread) => void): Promise<ReadFile[]> {
    await keptFiles(io);
    const read: ReadFile[] = [];
    for (const file of found) {
      const { path, size } = file;
      const key = keyOfPath(path);
      const version = versionOf(file);
      let entry = files.get(key);
      if (entry?.version !== version) {
        const known = unconfirmed.get(key);
        unconfirmed.delete(key);
        const latest = { version, save: known?.version === version ? confirmed(io, file, known.save) : readSaveFile(io, path, size, states) };
        latest.save.catch(() => {
          if (files.get(key) === latest) files.delete(key);
        });
        files.set(key, latest);
        entry = latest;
      }
      try {
        const known = await entry.save;
        for (const { name, error } of known.slots) {
          if (error === undefined) continue;
          onUnread?.({ file, character: name, error });
          warn("saves", "Elden Ring character not read", error, path);
        }
        read.push({ ...file, save: known });
      } catch (error) {
        onUnread?.({ file, error });
        warn("saves", "Elden Ring save not read", error, path);
      }
    }
    return read;
  }

  /** What was read of a file written since: its date and size may not tell. */
  function forget(path: string): void {
    files.delete(keyOfPath(path));
  }

  /** Lets go of the states that no file holds any more: the game replaces its save all the time. */
  function forgetStatesNotIn(read: ReadFile[]): void {
    const held = new Set(read.flatMap(({ save }) => save.slots.map((s) => s.digest)));
    for (const digest of states.keys()) if (!held.has(digest)) states.delete(digest);
  }

  async function liveFilesIn(io: Io, dir: string, pattern: RegExp, account: number | undefined): Promise<FoundFile[]> {
    return (await listDirSafe(io, dir)).flatMap(({ name, isDir, mtimeMs, size }) => {
      const kind = isDir ? undefined : (pattern.exec(name)?.[1].toLowerCase() as SaveKind | undefined);
      const isCurrent = CURRENT_FILE.test(name);
      return kind ? [{ kind, path: joinPath(dir, name), mtimeMs, size, savedAtSec: Math.floor(mtimeMs / 1000), isCurrent, account }] : [];
    });
  }

  /** In the save folder itself, or in its account folders; oldest first. */
  async function liveFiles(io: Io): Promise<FoundFile[]> {
    const accounts = (await listDirSafe(io, settings.saveDir)).filter((e) => e.isDir).map((e) => joinPath(settings.saveDir, e.name));
    const found: FoundFile[] = [];
    for (const dir of [settings.saveDir, ...accounts]) {
      const account = accountOf(dir);
      found.push(...(await liveFilesIn(io, dir, LIVE_FILE, account)));
      found.push(...(await liveFilesIn(io, joinPath(dir, REFORGED_BACKUP_DIR), REFORGED_BACKUP_FILE, account)));
    }
    return found.sort((a, b) => a.mtimeMs - b.mtimeMs);
  }

  async function copiedFiles(io: Io): Promise<FoundFile[]> {
    const found: FoundFile[] = [];
    for (const kind of SAVE_KINDS) {
      const dir = joinPath(settings.backupRoot, kind);
      for (const { name, isDir, mtimeMs, size } of await listDirSafe(io, dir)) {
        const copy = isDir ? null : COPY_FILE.exec(name);
        if (copy) found.push({ kind, path: joinPath(dir, name), mtimeMs, size, savedAtSec: Number(copy[1]), isCurrent: false });
      }
    }
    return found;
  }

  const statesIn = (read: ReadFile[]): FoundState[] =>
    read.flatMap(({ kind, savedAtSec, isCurrent, save: { account, slots } }) =>
      slots.flatMap(({ slot, digest, playtimeSec, state }) => (state ? [{ kind, account, slot, digest, playtimeSec, savedAtSec, isCurrent, state }] : [])),
    );

  const unreadable = (path: string) => (error: unknown) => {
    throw new AppError({ code: "unreadableFile", path, detail: detailOf(error) });
  };

  /** The characters, each with the id it was first given; those met for the first time are recorded. */
  const identified = (io: Io, read: ReadFile[], needed: Unread[]): Promise<Lineage[]> =>
    oneAtATime(idsPath, async () => {
      const known = await readIdentities(io, idsPath).catch(unreadable(idsPath));
      const found = charactersOf(statesIn(read), known);
      const next = withFound(known, found, (kind, name) => !needed.some((u) => mayHold(u, kind, name)));
      if (next) await io.writeText(idsPath, formatIdentities(next));
      return found.lineages;
    });

  /** `needed`: what was not read and the parties cannot do without; `dispensable`: the rest. */
  async function allLineages(io: Io): Promise<{ lineages: Lineage[]; needed: Unread[]; dispensable: Unread[] }> {
    const needed: Unread[] = [];
    const dispensable: Unread[] = [];
    const copies = await readFiles(io, await copiedFiles(io), (u) => needed.push(u));
    const live = await readFiles(io, await liveFiles(io), (u) => (isDispensable(u, copies) ? dispensable : needed).push(u));
    const read = [...copies, ...live];
    forgetStatesNotIn(read);
    await recordFiles(io, read);
    return { lineages: await identified(io, read, needed), needed, dispensable };
  }

  const decidedDates = (io: Io): Promise<DecidedDates> =>
    readDecidedDates(io, datesPath).catch(unreadable(datesPath));

  /**
   * Fails while a file it may depend on cannot be read: without it the sessions would be cut
   * otherwise, and episodes already written would change.
   */
  async function findPartie(io: Io, id: string): Promise<Partie> {
    const { lineages, needed, dispensable } = await allLineages(io);
    const partie = partiesOf(lineages).find((p) => p.id === id);
    const mayHoldIt = (u: Unread) => !partie || mayHold(u, partie.kind, partie.states[0].state.name);
    // Where the game goes on from may be there, if it is nowhere else: an earlier state, brought back.
    const isLost = partie !== undefined && lastOf(partie.states).currentPlaces.length === 0;
    const missing = [...needed, ...dispensable.filter((u) => isLost && u.file.isCurrent)].find(mayHoldIt);
    if (missing) throw new AppError({ code: "unreadableFile", path: missing.file.path, detail: detailOf(missing.error) });
    if (!partie) throw new AppError({ code: "noSaves", characterId: id });
    return partie;
  }

  const placeOf = ({ map }: SlotState, language: Language): string | undefined => {
    const place = placeOfMap(map);
    return place === undefined ? undefined : localName(place, language);
  };

  function summaryOf({ id, kind, cycle, states }: Partie, language: Language): CharacterSummary {
    const { state, savedAtSec } = lastOf(states);
    return {
      id,
      name: `${state.name}${KIND_SUFFIX[kind]}${cycle > 0 ? ` — New Game+${cycle > 1 ? ` ${cycle}` : ""}` : ""}`,
      level: state.level,
      location: placeOf(state, language),
      lastPlayedMs: savedAtSec * 1000,
      saveCount: states.length,
    };
  }

  /** Settles, for each state seen for the first time, which bosses Steam dates in it. */
  async function decideDates(io: Io): Promise<void> {
    const { lineages, needed, dispensable } = await allLineages(io);
    const decided = await decidedDates(io);
    const known = lineages.flatMap((l) => l.states);
    const isDecided = (digest: string) => decided.has(digest);
    if (known.every((s) => s.digests.every(isDecided))) return;
    const dates = new Map<string, Map<number, number>>();
    const inherited = new Map<string, DatedBosses>();
    for (const state of known) {
      // Another content of a state already settled changes nothing to it.
      const isSettled = state.digests.some(isDecided);
      for (const digest of state.digests.filter((d) => !isDecided(d))) {
        if (isSettled) inherited.set(digest, decidedFor(state, decided));
        else dates.set(digest, new Map());
      }
    }
    // A save that cannot be read may hold another character who beat the same bosses: no date then.
    const accounts = needed.length + dispensable.length > 0 ? [] : known.flatMap((s) => s.places.map((p) => p.account));
    for (const account of new Set(accounts)) {
      const found = await readBossDates(io, account).catch((error: unknown) => {
        warn("progress", "Steam achievements not read: the past is told without dates", error);
        return new Map<number, number>();
      });
      for (const [digest, bosses] of attributeDates(lineages, account, found)) {
        for (const [flag, atSec] of bosses) dates.get(digest)?.set(flag, atSec);
      }
    }
    await io.writeText(datesPath, formatDecidedDates(new Map([...decided, ...dates, ...inherited])));
  }

  return {
    id: ELDEN_RING_ID,
    name: "Elden Ring",
    tagline: {
      fr: "Les boss, les sites de grâce et les régions de chaque personnage",
      en: "Each character's bosses, Sites of Grace and regions",
      "zh-CN": "每个角色的首领、赐福与地区",
      ru: "Боссы, места благодати и области каждого персонажа",
      es: "Los jefes, los lugares de gracia y las regiones de cada personaje",
      "pt-BR": "Os chefes, os locais de graça e as regiões de cada personagem",
    },
    coverage: ELDEN_RING_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders() {
      return { ...settings };
    },
    processNames: [GAME_EXE],
    steamAppIds: [STEAM_APP_ID],
    installDir,

    async detect(io) {
      return (await liveFiles(io)).length > 0 || (await installDir(io)) !== null;
    },

    async backupFolders(io) {
      const own: string[] = [...SAVE_KINDS, DATES_DIR];
      return (await listDirSafe(io, settings.backupRoot)).filter((e) => e.isDir && own.includes(e.name)).map((e) => joinPath(settings.backupRoot, e.name));
    },

    async listCharacters(io) {
      return partiesOf((await allLineages(io)).lineages).map((partie) => summaryOf(partie, uiLanguage));
    },

    /** Whatever the partie: one file holds every character. */
    async backup(io): Promise<BackupReport> {
      const keyOf = ({ kind, save }: ReadFile) => `${kind}|${contentKey(save)}`;
      // By what they hold: a copy cut short, or damaged since, is made again.
      const copies = new Set((await readFiles(io, await copiedFiles(io))).map(keyOf));
      const live = await readFiles(io, await liveFiles(io));
      let copied = 0;
      let skipped = 0;
      for (const found of live) {
        const { kind, path, savedAtSec, save } = found;
        const isNew = save.slots.length > 0 && !copies.has(keyOf(found));
        const copy = joinPath(settings.backupRoot, kind, `${savedAtSec}-${contentKey(save)}.${kind}`);
        // Even one just written, whose checksums are right: it is told at once, and the game replaces it soon.
        if (!isNew || !(await copySave(io, path, copy, found).finally(() => forget(copy)))) {
          skipped++;
          continue;
        }
        copies.add(keyOf(found));
        copied++;
      }
      await decideDates(io);
      return { copied, skipped, backupDir: settings.backupRoot };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const partie = await findPartie(io, characterId);
      const saves = pointsOf(partie, await decidedDates(io)).map(({ info, from, bosses }) => ({
        ...info,
        location: from && !bosses ? placeOf(from.state, language) : undefined,
      }));
      return {
        character: summaryOf(partie, language),
        saves,
        historyBySave: new Map(),
        // The counter runs on from a run that no save shows.
        ...(partie.cycle > 0 && !partie.before ? { isPlaytimeStartUnknown: true } : {}),
      };
    },

    async readProgress(io, characterId, saveFiles, language): Promise<Map<string, ProgressItem[]>> {
      const partie = await findPartie(io, characterId);
      const wanted = new Set(saveFiles);
      const points = pointsOf(partie, await decidedDates(io));
      return new Map([...progressByPoint(partie, points, language)].filter(([file]) => wanted.has(file)));
    },
  };
}

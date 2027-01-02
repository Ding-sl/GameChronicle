/**
 * The Long Dark (2017). A survival run has one save, overwritten as the player goes and deleted
 * with the character; the story keeps a few. Each save holds the journal of the whole run, one
 * page per in-game day. A partie is a run, whatever its slot. See docs/the-long-dark.md.
 */
import { AppError } from "../../errors";
import { isSwitchOn } from "../../gameSettings";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language, type Localized } from "../../language";
import type { BackupReport, CharacterData, CharacterSummary, GameModule, ProgressItem } from "../../types";
import { warn } from "../../warnings";
import { copySave } from "../copySave";
import { findSteamGame } from "../steam";
import { LONG_DARK_COVERAGE } from "./coverage";
import { partieIdOf, partiesOf, saveId, statesOf, timelineOf, type FoundSave, type LiveSlot, type Partie, type UnreadEnd } from "./parties";
import { locationOf, progressItems } from "./progress";
import { readRecords, type SurvivalRecord } from "./records";
import { readDate, readSave, type LongDarkSave, type RunState } from "./saveFile";
import { defaultLongDarkSettings, LONG_DARK_ID, SEND_NOTES, SEND_NOTES_DEFAULT, settingFields, type LongDarkSettings } from "./settings";
import { loadGameTexts, TEXTS_FILE, type GameTexts } from "./texts";

export { LONG_DARK_ID } from "./settings";

const STEAM_APP_ID = "305620";
const STEAM_FOLDER = "TheLongDark";
/** The story's programs, in folders of their own inside, have the same name. */
const RECOGNIZED_EXE = /^(.+?)(?:\\tld_dlc\\[^\\]+)?\\tld\.exe$/i;
/** In the save folder, and the survival's in its own subfolder. */
const STORY_FILE = /^(?:story|autosave|checkpoint)\d+$/i;
const SURVIVAL_DIR = "Survival";
const SURVIVAL_FILE = /^sandbox\d+$/i;
/** The profile, in either folder; its name may end with the version that wrote it. */
const PROFILE_FILE = /^(?:profile_survival|user001)(?:\.\d+)?$/i;
/** Copied save: `<its date>_<its name>`. */
const BACKUP_FILE = /^(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)-(\d\d)_([a-z]+\d+)$/i;
const BACKUP_DIR = /^(?:survival|story)-\d+$/;
/** Copies of the profile, for its survival records: `<end of the latest one>_<its name>`. */
const RECORDS_DIR = "records";
const RECORDS_FILE = /^(\d{4}-\d\d-\d\d)_(\d\d)-(\d\d)-(\d\d)_(?:profile_survival|user001)(?:\.\d+)?$/i;
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;

const STORY_NAME = "WINTERMUTE";
const SURVIVAL_NAME: Localized = {
  fr: "Survie",
  en: "Survival",
  "zh-CN": "生存",
  ru: "Выживание",
  es: "Supervivencia",
  "pt-BR": "Sobrevivência",
};

type LiveFile = DirEntry & { path: string };

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** `overrides` come from the user's config; `uiLanguage` names the parties without a name. */
export function createLongDarkModule(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
  uiLanguage: Language = FALLBACK_LANGUAGE,
): GameModule {
  const defaults = defaultLongDarkSettings(paths);
  const settings: LongDarkSettings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };
  const sendsNotes = isSwitchOn(overrides[SEND_NOTES], SEND_NOTES_DEFAULT);

  /** The setting, else Steam, else the uninstall list, else where Windows saw the game run. */
  async function gameDir(io: Io): Promise<string | null> {
    if (settings.gameDir) return settings.gameDir;
    const fromSteam = await findSteamGame(io, STEAM_FOLDER, TEXTS_FILE);
    if (fromSteam) return fromSteam;
    const registry = await io.readGameRegistry?.().catch(() => null);
    const candidates = [
      ...(registry?.installedPrograms ?? []).map((p) => p.path),
      ...(registry?.recognizedExes ?? []).map((exe) => RECOGNIZED_EXE.exec(exe)?.[1] ?? ""),
    ];
    for (const dir of candidates) if (dir && (await io.exists(joinPath(dir, ...TEXTS_FILE)))) return dir;
    return null;
  }

  // A file is read once per app run, and again when it changes: the game writes over a save many
  // times, so only its latest version is kept. What is kept of one is small, whatever its size.
  const parsed = new Map<string, { version: string; reading: Promise<unknown> }>();
  function parse<T>(io: Io, path: string, { mtimeMs, size }: DirEntry, read: (bytes: Uint8Array) => T): Promise<T> {
    const version = `${mtimeMs}|${size}`;
    const known = parsed.get(path);
    if (known?.version === version) return known.reading as Promise<T>;
    const reading = io.readBytes(path).then(read);
    reading.catch(() => parsed.get(path)?.reading === reading && parsed.delete(path));
    parsed.set(path, { version, reading });
    return reading;
  }

  /** Undefined, with a warning, for a save that cannot be read; null for one of another mode. */
  async function parseSave(io: Io, path: string, entry: DirEntry): Promise<LongDarkSave | null | undefined> {
    try {
      return await parse(io, path, entry, readSave);
    } catch (error) {
      warn("saves", "The Long Dark save not read", error, path);
      return undefined;
    }
  }

  /** Undefined, with a warning, for a profile that cannot be read. */
  async function parseProfile(io: Io, path: string, entry: DirEntry): Promise<SurvivalRecord[] | undefined> {
    try {
      const { records, errors } = await parse(io, path, entry, readRecords);
      // Each time, for the diagnostics: the profile itself is read once.
      for (const error of errors) warn("saves", "The Long Dark survival record not read", error, path);
      return records;
    } catch (error) {
      warn("saves", "The Long Dark profile not read: no survival record", error, path);
      return undefined;
    }
  }

  const filesIn = async (io: Io, dir: string, pattern: RegExp): Promise<LiveFile[]> =>
    (await listDirSafe(io, dir)).filter((e) => !e.isDir && pattern.test(e.name)).map((e) => ({ ...e, path: joinPath(dir, e.name) }));
  const survivalDir = joinPath(settings.saveDir, SURVIVAL_DIR);
  const liveFiles = async (io: Io) => [
    ...(await filesIn(io, settings.saveDir, STORY_FILE)),
    ...(await filesIn(io, survivalDir, SURVIVAL_FILE)),
  ];

  /** The saves in the game's folder, and what each of their slots holds. */
  async function liveSaves(io: Io) {
    const saves: (FoundSave & { entry: LiveFile })[] = [];
    const slots = new Map<string, LiveSlot>();
    for (const entry of await liveFiles(io)) {
      const save = await parseSave(io, entry.path, entry);
      if (save === null) continue;
      const slot = entry.name.toLowerCase();
      slots.set(slot, { partieId: save && partieIdOf(save), writtenMs: entry.mtimeMs });
      if (save) saves.push({ partieId: partieIdOf(save), slot, stamp: save.stamp, savedAtMs: save.savedAtMs, save, entry });
    }
    return { saves, slots };
  }

  const backupDirs = async (io: Io) => (await listDirSafe(io, settings.backupRoot)).filter((e) => e.isDir).map((e) => e.name);

  /** The copies; one that cannot be read keeps its place, or its episode would change. */
  async function backedUpSaves(io: Io): Promise<FoundSave[]> {
    const saves: FoundSave[] = [];
    for (const partieId of (await backupDirs(io)).filter((name) => BACKUP_DIR.test(name))) {
      const dir = joinPath(settings.backupRoot, partieId);
      for (const entry of await io.listDir(dir)) {
        const [, date, hours, minutes, seconds, slot] = BACKUP_FILE.exec(entry.name) ?? [];
        if (!slot) continue;
        const { stamp, ms } = readDate(`${date} ${hours}:${minutes}:${seconds}`);
        const save = (await parseSave(io, joinPath(dir, entry.name), entry)) ?? undefined;
        saves.push({ partieId, slot: slot.toLowerCase(), stamp, savedAtMs: ms, save });
      }
    }
    return saves;
  }

  const recordKey = (record: SurvivalRecord) => `${record.stamp}|${record.name}`;
  const recordsDir = joinPath(settings.backupRoot, RECORDS_DIR);

  /**
   * The profiles, the latest written first: an update of the game may leave older ones. One that
   * cannot be read has no list of records.
   */
  async function liveProfiles(io: Io) {
    const files = [...(await filesIn(io, survivalDir, PROFILE_FILE)), ...(await filesIn(io, settings.saveDir, PROFILE_FILE))];
    const profiles = [];
    for (const entry of files.sort((a, b) => b.mtimeMs - a.mtimeMs)) {
      profiles.push({ entry, records: await parseProfile(io, entry.path, entry) });
    }
    return profiles;
  }

  /** The records copied, and the date of the latest one of each copy that cannot be read. */
  async function backedUpRecords(io: Io) {
    const records: SurvivalRecord[] = [];
    const unread: UnreadEnd[] = [];
    for (const entry of await listDirSafe(io, recordsDir)) {
      const [, date, hours, minutes, seconds] = RECORDS_FILE.exec(entry.name) ?? [];
      if (entry.isDir || !date) continue;
      const found = await parseProfile(io, joinPath(recordsDir, entry.name), entry);
      if (found) records.push(...found);
      else unread.push(readDate(`${date} ${hours}:${minutes}:${seconds}`));
    }
    return { records, unread };
  }

  /** Every run, with its states copied or still in the game's folder; the same one may be in both. */
  async function allParties(io: Io): Promise<Partie[]> {
    const { saves, slots } = await liveSaves(io);
    const states = new Map<string, FoundSave>();
    for (const found of [...(await backedUpSaves(io)), ...saves]) {
      const key = `${found.partieId}|${saveId(found)}`;
      if (!states.get(key)?.save) states.set(key, found);
    }
    const records = new Map<string, SurvivalRecord>();
    const copies = await backedUpRecords(io);
    const profiles = await liveProfiles(io);
    for (const record of [...profiles.flatMap((profile) => profile.records ?? []), ...copies.records]) {
      if (!records.has(recordKey(record))) records.set(recordKey(record), record);
    }
    const unread = profiles.filter((profile) => !profile.records).map(({ entry }): UnreadEnd => ({ ms: entry.mtimeMs }));
    return partiesOf([...states.values()], [...records.values()], slots, [...copies.unread, ...unread]);
  }

  /** The first file that cannot be read among those a partie not found may be in. */
  async function unreadFileOf(io: Io, characterId: string): Promise<{ path: string; detail: string } | undefined> {
    const readProfile = (bytes: Uint8Array) => {
      const { records, errors } = readRecords(bytes);
      if (errors.length > 0) throw errors[0];
      return records;
    };
    const candidates: { files: LiveFile[]; read: (bytes: Uint8Array) => unknown }[] = [];
    if (characterId.startsWith("story-")) candidates.push({ files: await filesIn(io, settings.saveDir, STORY_FILE), read: readSave });
    if (characterId.startsWith("survival-")) candidates.push({ files: await filesIn(io, survivalDir, SURVIVAL_FILE), read: readSave });
    if (characterId.startsWith("record-")) {
      const dirs = (await backupDirs(io)).filter((name) => name.startsWith("survival-")).map((name) => joinPath(settings.backupRoot, name));
      candidates.push({ files: await filesIn(io, recordsDir, RECORDS_FILE), read: readProfile });
      candidates.push({ files: (await liveProfiles(io)).map((profile) => profile.entry), read: readProfile });
      for (const dir of dirs) candidates.push({ files: await filesIn(io, dir, BACKUP_FILE), read: readSave });
    }
    for (const { files, read } of candidates) {
      for (const { path } of files) {
        try {
          read(await io.readBytes(path));
        } catch (error) {
          return { path, detail: String(error) };
        }
      }
    }
    return undefined;
  }

  // The texts are kept as long as the game's file stays the same: the app may be left open while
  // the game is updated.
  let textsFile = "";
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  async function readTexts(io: Io, language: Language): Promise<GameTexts> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("The Long Dark install folder not found");
    const folder = joinPath(dir, ...TEXTS_FILE.slice(0, -1));
    const entry = (await io.listDir(folder)).find((e) => e.name === TEXTS_FILE[TEXTS_FILE.length - 1]);
    const found = `${folder}|${entry?.mtimeMs}|${entry?.size}`;
    if (found !== textsFile) {
      textsFile = found;
      textsByLanguage.clear();
    }
    const known = textsByLanguage.get(language);
    if (known) return known;
    const texts = loadGameTexts(io, dir, language);
    texts.catch(() => textsByLanguage.get(language) === texts && textsByLanguage.delete(language));
    textsByLanguage.set(language, texts);
    return texts;
  }

  function summaryOf({ id, kind, saves, record, unreadEnd }: Partie): CharacterSummary {
    const last: FoundSave | undefined = saves[saves.length - 1];
    const latestName = (from: FoundSave[]) => from.reduce((name, { save }) => save?.name || name, "");
    // The game names the story's automatic saves itself, all alike.
    const storyName = latestName(saves.filter((found) => found.slot.startsWith("story")));
    return {
      id,
      name:
        kind === "story"
          ? `${STORY_NAME}${storyName ? ` — ${storyName}` : ""}`
          : latestName(saves) || record?.name || SURVIVAL_NAME[uiLanguage],
      lastPlayedMs: record?.endedAtMs ?? last?.savedAtMs ?? unreadEnd?.ms ?? 0,
      saveCount: saves.length,
    };
  }

  async function findPartie(io: Io, characterId: string): Promise<Partie | undefined> {
    return (await allParties(io)).find((partie) => partie.id === characterId);
  }

  return {
    id: LONG_DARK_ID,
    name: "The Long Dark",
    tagline: {
      fr: "Le journal de tes survies, jour après jour, et les missions de WINTERMUTE",
      en: "The diary of your survivals, day after day, and the missions of WINTERMUTE",
      "zh-CN": "逐日记录你的生存历程，以及 WINTERMUTE 的任务",
      ru: "Дневник твоих выживаний, день за днём, и задания WINTERMUTE",
      es: "El diario de tus supervivencias, día tras día, y las misiones de WINTERMUTE",
      "pt-BR": "O diário das suas sobrevivências, dia após dia, e as missões de WINTERMUTE",
    },
    coverage: LONG_DARK_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: ["tld.exe"],
    steamAppIds: [STEAM_APP_ID],
    installDir: gameDir,

    async detect(io) {
      return (await liveFiles(io)).length > 0 || (await gameDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await backupDirs(io))
        .filter((name) => BACKUP_DIR.test(name) || name === RECORDS_DIR)
        .map((name) => joinPath(settings.backupRoot, name));
    },

    async listCharacters(io) {
      return (await allParties(io)).map(summaryOf);
    },

    /** Every run's saves: the one asked for may have just ended, and another begun in its slot. */
    async backup(io): Promise<BackupReport> {
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      const copy = async (entry: LiveFile, dir: string, name: string, isNeeded: (known: DirEntry | undefined) => boolean) => {
        const known = (await listDirSafe(io, dir)).find((e) => e.name.toLowerCase() === name.toLowerCase());
        const isDone =
          isNeeded(known) && now - entry.mtimeMs > SETTLE_MS && (await copySave(io, entry.path, joinPath(dir, name), entry));
        if (isDone) copied++;
        else skipped++;
      };
      for (const found of (await liveSaves(io)).saves) {
        const { entry } = found;
        await copy(entry, joinPath(settings.backupRoot, found.partieId), saveId(found), (known) => known?.size !== entry.size);
      }
      const kept = new Set((await backedUpRecords(io)).records.map(recordKey));
      for (const { entry, records = [] } of await liveProfiles(io)) {
        const latest = records.map((record) => record.stamp).sort().pop();
        if (latest) await copy(entry, recordsDir, `${latest}_${entry.name}`, () => records.some((record) => !kept.has(recordKey(record))));
      }
      return { copied, skipped, backupDir: settings.backupRoot };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const partie = await findPartie(io, characterId);
      if (!partie) {
        const unread = await unreadFileOf(io, characterId);
        throw new AppError(unread ? { code: "unreadableFile", ...unread } : { code: "noSaves", characterId });
      }
      const texts = await readTexts(io, language).catch((error: unknown): GameTexts => {
        warn("texts", "The Long Dark texts not read: no name of places", error);
        return new Map();
      });
      const saves = timelineOf(partie, (state) => locationOf(state, texts));
      return { character: { ...summaryOf(partie), location: saves[saves.length - 1].location }, saves, historyBySave: new Map() };
    },

    async readProgress(io, characterId, saveFiles, language) {
      const progress = new Map<string, ProgressItem[]>();
      const partie = await findPartie(io, characterId);
      if (!partie) return progress;
      const texts = await readTexts(io, language);
      // The saves asked for are the last ones of the episodes: each is worded after the one before.
      let previous: RunState | undefined;
      for (const [file, state] of statesOf(partie)) {
        if (!saveFiles.includes(file) || !state) continue;
        progress.set(file, progressItems(state, previous, { texts, sendsNotes }));
        previous = state;
      }
      return progress;
    },
  };
}

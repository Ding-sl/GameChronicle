/**
 * Baldur's Gate 3 (Larian Studios, 2023). Saves keep the last conversations with their
 * choices and dice, the journal, the party and the switches of the story; the game's archives
 * give their texts. One partie per campaign. See docs/baldurs-gate-3.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language } from "../../language";
import { buildEpisodes, canonicalChain, splitSessions } from "../../timeline";
import type {
  BackupReport,
  CharacterData,
  CharacterSummary,
  DialogueEntry,
  GameModule,
  ProgressItem,
  Quest,
  SaveInfo,
} from "../../types";
import { warn } from "../../warnings";
import { copySave } from "../copySave";
import { findSteamGame } from "../steam";
import { BALDURS_GATE_3_COVERAGE } from "./coverage";
import { GameArchives, readGameData, type GameData } from "./gameData";
import { followHistory, isUnbroken, neededSaves, type History } from "./history";
import { campaignIdOf, readStory, readSummary, SaveNotReadError, type LoggedDialogue, type SaveStory, type SaveSummary } from "./saveFile";
import { BALDURS_GATE_3_ID, defaultSettings, settingFields, type BaldursGate3Settings } from "./settings";
import { readKeptStories, writeKeptStories, type KeptStory } from "./storyCache";
import { dialogueBySave, fittingEntries, heroOf, progressBySave, questsBySave, type GameFiles, type Hero, type ReadSave, type SaveHistory } from "./story";
import { GameTexts } from "./texts";

export { BALDURS_GATE_3_ID };

const STEAM_APP_ID = "1086940";
const STEAM_FOLDER = "Baldurs Gate 3";
const EXES = ["bg3.exe", "bg3_dx11.exe"];
const PROBE = ["Data", "Gustav.pak"];
/** From a profile's folder to its saves. */
const STORY_PATH = ["Savegames", "Story"];
/** A file that is not understood and was touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;
/** Between the time written in a save and the one of its file. */
const MAX_WRITE_MS = 60_000;
/** Length of an episode's dialogue that a writing service reads; the rest is cut from its prompt. */
const MAX_EPISODE_CHARS = 60_000;
const LIVE_SAVE = /^(.+)\.lsv$/i;
/** Name of the save, its time, then the hours played: a copy tells them even when it cannot be read. */
const BACKUP_SAVE = /^.+_(\d+)_(\d+)\.lsv$/;
/** Ends the name of a copy whose story was not understood: another version of the app may do better. */
const NOT_UNDERSTOOD = "unknown";

/** One save, live or backed up. */
interface FoundSave {
  /** Unique even once the game reuses the name, and the same for the save and its copy. */
  id: string;
  path: string;
  entry: DirEntry;
  realTimeMs: number;
  playtimeSec: number;
  isCopied: boolean;
  /** Missing for a copy that cannot be read, or no longer. */
  read?: ReadSave;
  /** The file could not be read this time, which says nothing of what it holds. */
  isWaiting?: boolean;
}

interface LiveFile {
  name: string;
  path: string;
  entry: DirEntry;
}

const seconds = (ms: number) => Math.floor(ms / 1000);
const saveId = (name: string, summary: SaveSummary, story: SaveStory) =>
  `${name}_${seconds(summary.realTimeMs)}_${story.playtimeSec}`;

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

const subfolders = async (io: Io, path: string) => (await listDirSafe(io, path)).filter((e) => e.isDir).map((e) => joinPath(path, e.name));

/** The same dialogue, shorter where an episode has more of it than the writing service reads. */
function withFittingEpisodes(data: CharacterData): CharacterData {
  const fitted = new Map<string, DialogueEntry>();
  for (const { entries } of buildEpisodes(data)) {
    for (const entry of fittingEntries(entries, MAX_EPISODE_CHARS)) fitted.set(entry.key, entry);
  }
  const fit = (entry: DialogueEntry) => fitted.get(entry.key) ?? entry;
  const historyBySave = new Map([...data.historyBySave].map(([file, entries]) => [file, entries.map(fit)]));
  return { ...data, historyBySave };
}

/** `overrides` come from the user's config; `uiLanguage` names the places. */
export function createBaldursGate3Module(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
  uiLanguage: Language = FALLBACK_LANGUAGE,
): GameModule {
  const defaults = defaultSettings(paths);
  const settings: BaldursGate3Settings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };

  const gameDir = async (io: Io) => settings.gameDir || (await findSteamGame(io, STEAM_FOLDER, PROBE));

  async function requiredGameDir(io: Io): Promise<string> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("Baldur's Gate 3 install folder not found");
    return dir;
  }

  // What is read of the game's archives is kept as long as they stay the same: the app may be
  // left open while the game is updated. A failure is tried again.
  let world: Promise<GameData> | null = null;
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  function forgetArchives(): void {
    world = null;
    textsByLanguage.clear();
  }

  let archives = "";
  async function forgetOldArchives(io: Io): Promise<void> {
    const dir = joinPath(await requiredGameDir(io), "Data");
    const localization = joinPath(dir, "Localization");
    const folders = [dir, localization, ...(await subfolders(io, localization))];
    const files = (await Promise.all(folders.map((folder) => listDirSafe(io, folder)))).flat();
    const found = files.map((f) => `${f.name}|${f.mtimeMs}|${f.size}`).join("\n");
    if (found !== archives) forgetArchives();
    archives = found;
  }

  async function gameFiles(io: Io, language: Language): Promise<GameFiles> {
    await forgetOldArchives(io);
    const dir = await requiredGameDir(io);
    world ??= GameArchives.open(io, dir).then(readGameData);
    let texts = textsByLanguage.get(language);
    if (!texts) textsByLanguage.set(language, (texts = GameTexts.open(io, dir, language)));
    const [data, opened] = await Promise.all([world, texts]);
    return { data, texts: opened };
  }

  /** Runs `use` on the game's files; after a failure they are opened again. */
  async function withGameFiles<T>(io: Io, language: Language, use: (files: GameFiles) => Promise<T>): Promise<T> {
    try {
      return await use(await gameFiles(io, language));
    } catch (error) {
      forgetArchives();
      throw error;
    }
  }

  /** The folders of saves: `saveDir` may be all the profiles, one of them, or Steam's copy of them. */
  async function storyDirs(io: Io): Promise<string[]> {
    const profiles = [settings.saveDir, ...(await subfolders(io, settings.saveDir))].map((dir) => joinPath(dir, ...STORY_PATH));
    const found: string[] = [];
    for (const dir of [settings.saveDir, joinPath(settings.saveDir, "Story"), ...profiles]) {
      if (/[\\/]Story$/i.test(dir) && (await io.exists(dir))) found.push(dir);
    }
    return found;
  }

  /** Each save has a folder of its own, with its picture. */
  async function liveFiles(io: Io): Promise<LiveFile[]> {
    const dirs = (await Promise.all((await storyDirs(io)).map((dir) => subfolders(io, dir)))).flat();
    const files = await Promise.all(
      dirs.map(async (dir) =>
        ((await orWarn(dir, io.listDir(dir))) ?? []).flatMap((entry) => {
          const name = !entry.isDir && LIVE_SAVE.exec(entry.name)?.[1];
          return name ? [{ name, path: joinPath(dir, entry.name), entry }] : [];
        }),
      ),
    );
    const found = files.flat();
    forgetErased((path) => !path.startsWith(settings.backupRoot), new Set(found.map((file) => file.path)));
    return found;
  }

  // A save never changes under the same path, time and size: only the last version of each file
  // is kept, as the game writes over its saves. What failed is read again.
  type Readings<T> = Map<string, { version: string; reading: Promise<T> }>;
  const summaries: Readings<SaveSummary> = new Map();
  const stories: Readings<SaveStory> = new Map();
  const versionOf = (entry: DirEntry) => `${entry.mtimeMs}|${entry.size}`;
  function once<T>(known: Readings<T>, path: string, entry: DirEntry, read: () => Promise<T>): Promise<T> {
    const version = versionOf(entry);
    const last = known.get(path);
    if (last?.version === version) return last.reading;
    const latest = { version, reading: read() };
    latest.reading.catch(() => {
      if (known.get(path) === latest) known.delete(path);
    });
    known.set(path, latest);
    return latest.reading;
  }

  /** Forgets the saves of a folder that are not there any more. */
  function forgetErased(isInFolder: (path: string) => boolean, there: ReadonlySet<string>): void {
    for (const known of [summaries, stories]) {
      for (const path of known.keys()) if (isInFolder(path) && !there.has(path)) known.delete(path);
    }
  }

  /** The stories kept on disk, by campaign, then by path. */
  const kept = new Map<string, Promise<Map<string, KeptStory>>>();
  const byPath = (stories: KeptStory[]) => new Map(stories.map((story) => [story.path, story]));
  function keptStories(io: Io, campaignId: string): Promise<Map<string, KeptStory>> {
    let found = kept.get(campaignId);
    if (!found) kept.set(campaignId, (found = readKeptStories(io, campaignId).then(byPath)));
    return found;
  }

  /** Writes the stories of a campaign, when one of them was read since the last time. */
  async function recordStories(io: Io, campaignId: string, saves: FoundSave[]): Promise<void> {
    const read = saves.flatMap(({ path, entry, read }): KeptStory[] => (read ? [{ path, version: versionOf(entry), story: read.story }] : []));
    const known = await keptStories(io, campaignId);
    if (read.every(({ path, story }) => known.get(path)?.story === story)) return;
    await writeKeptStories(io, campaignId, read);
    kept.set(campaignId, Promise.resolve(byPath(read)));
  }

  const summaryOf = (io: Io, path: string, entry: DirEntry) => once(summaries, path, entry, () => readSummary(io, path));
  /** `summary`: read from the same file, whose start tells whether it still holds the story kept. */
  const storyOf = (io: Io, path: string, entry: DirEntry, { campaignId, header }: SaveSummary) =>
    once(stories, path, entry, async () => {
      const known = (await keptStories(io, campaignId)).get(path);
      return known?.version === versionOf(entry) && known.story.header === header ? known.story : readStory(io, path);
    });

  /** A save left out when it cannot be read; the next time may be better. */
  function orWarn<T>(path: string, reading: Promise<T>, onFailure?: (error: unknown) => void): Promise<T | null> {
    return reading.catch((error: unknown) => {
      warn("saves", "Baldur's Gate 3 save not read", error, path);
      onFailure?.(error);
      return null;
    });
  }

  const backupDirOf = (campaignId: string) => joinPath(settings.backupRoot, campaignId);

  async function copiedCampaigns(io: Io): Promise<string[]> {
    return (await listDirSafe(io, settings.backupRoot)).flatMap((e) => (e.isDir && campaignIdOf(e.name)) || []);
  }

  async function copyEntries(io: Io, campaignId: string): Promise<DirEntry[]> {
    if (campaignIdOf(campaignId) !== campaignId) return [];
    const dir = backupDirOf(campaignId);
    const found = (await listDirSafe(io, dir)).filter((e) => !e.isDir && BACKUP_SAVE.test(e.name));
    forgetErased((path) => path.startsWith(dir), new Set(found.map((e) => joinPath(dir, e.name))));
    return found;
  }

  /** The saves copied, read when they can be. */
  async function copiedSaves(io: Io, campaignId: string): Promise<FoundSave[]> {
    const found: FoundSave[] = [];
    for (const entry of await copyEntries(io, campaignId)) {
      const [, time, played] = BACKUP_SAVE.exec(entry.name)!;
      const path = joinPath(backupDirOf(campaignId), entry.name);
      const save: FoundSave = {
        id: entry.name.replace(/\.lsv$/, ""),
        path,
        entry,
        realTimeMs: Number(time) * 1000,
        playtimeSec: Number(played),
        isCopied: true,
      };
      try {
        const summary = await summaryOf(io, path, entry);
        found.push({ ...save, read: { summary, story: await storyOf(io, path, entry, summary) } });
      } catch (error) {
        warn("saves", "Baldur's Gate 3 save not read", error, path);
        // Left out, it would change the episode it belongs to.
        found.push({ ...save, isWaiting: error instanceof SaveNotReadError });
      }
    }
    return found;
  }

  /** `onFailure` has the saves whose campaign is not known. */
  async function liveSavesOf(
    io: Io,
    campaignId: string,
    onFailure?: (file: LiveFile, error: unknown) => void,
  ): Promise<(LiveFile & { summary: SaveSummary })[]> {
    const files = await liveFiles(io);
    const read = await Promise.all(
      files.map((file) => orWarn(file.path, summaryOf(io, file.path, file.entry), (error) => onFailure?.(file, error))),
    );
    return files.flatMap((file, i) => (read[i]?.campaignId === campaignId ? [{ ...file, summary: read[i] }] : []));
  }

  /** The live saves whose story can be read; `onFailure` has the others. */
  async function readLive(
    io: Io,
    files: (LiveFile & { summary: SaveSummary })[],
    onFailure?: (file: LiveFile & { summary: SaveSummary }, error: unknown) => Promise<void>,
  ): Promise<FoundSave[]> {
    const found: FoundSave[] = [];
    for (const file of files) {
      const { name, path, entry, summary } = file;
      try {
        const story = await storyOf(io, path, entry, summary);
        if (story.header !== summary.header) throw new SaveNotReadError("Save replaced meanwhile");
        const id = saveId(name, summary, story);
        found.push({ id, path, entry, realTimeMs: summary.realTimeMs, playtimeSec: story.playtimeSec, isCopied: false, read: { summary, story } });
      } catch (error) {
        warn("saves", "Baldur's Gate 3 save not read", error, path);
        await onFailure?.(file, error);
      }
    }
    return found;
  }

  const saveInfo = ({ id, realTimeMs, playtimeSec, read }: FoundSave, place?: string): SaveInfo => ({
    file: id,
    realTimeMs,
    playtimeSec,
    ...(read ? { level: heroOf(read.summary)?.level } : {}),
    ...(place ? { location: place } : {}),
  });

  /** The copies, and the live saves the story needs besides them; the others may be erased at any time. */
  function chosen(copies: FoundSave[], live: FoundSave[]): FoundSave[] {
    const found = new Map(copies.map((s) => [s.id, s]));
    for (const save of live) {
      const copy = found.get(save.id);
      // A copy of another size was cut short.
      if (!copy?.read || copy.entry.size !== save.entry.size) found.set(save.id, { ...save, isCopied: copy !== undefined });
    }
    const saves = [...found.values()];
    const candidates = saves.flatMap(({ read, ...save }) =>
      read ? [{ ...read.story, info: saveInfo(save), place: read.summary.place, isCopied: save.isCopied }] : [],
    );
    const needed = new Set([...neededSaves(candidates)].map((info) => info.file));
    // Without a copy, a save it had made useless would look needed again, and change the story: the
    // choice made with it stands, but for what was played since.
    const decidedUntilMs = saves.some((s) => !s.read) ? Math.max(...copies.map((s) => s.realTimeMs)) : 0;
    return saves
      .filter((s) => s.isCopied || (needed.has(s.id) && s.realTimeMs > decidedUntilMs))
      .sort((a, b) => a.realTimeMs - b.realTimeMs);
  }

  /**
   * The saves of the story. `isNewestUnread`: a save made after them all cannot be read this time,
   * which may be one of theirs.
   */
  async function campaignSaves(io: Io, campaignId: string): Promise<{ saves: FoundSave[]; isNewestUnread: boolean }> {
    const unread: (LiveFile & { summary?: SaveSummary })[] = [];
    const onFailure = async (file: LiveFile & { summary?: SaveSummary }, error: unknown) => {
      // One that is not understood is not waited for, unless the game may still be writing it.
      if (error instanceof SaveNotReadError || Date.now() - file.entry.mtimeMs < SETTLE_MS) unread.push(file);
    };
    const live = await readLive(io, await liveSavesOf(io, campaignId, onFailure), onFailure);
    const copies = await copiedSaves(io, campaignId);
    await recordStories(io, campaignId, [...copies, ...live]);
    const saves = chosen(copies, live);
    const lastMs = Math.max(0, ...saves.map((s) => s.realTimeMs));
    // The file's own time serves as well when its summary is known: the game may have replaced it since.
    const isNewer = ({ entry, summary }: (typeof unread)[number]) =>
      (summary?.realTimeMs ?? 0) > lastMs || entry.mtimeMs > lastMs + MAX_WRITE_MS;
    return { saves, isNewestUnread: unread.some(isNewer) };
  }

  /** Names of these places. Optional: without the game's texts, none. */
  async function placeNames(io: Io, places: (string | undefined)[], language: Language): Promise<Map<string, string>> {
    try {
      return await withGameFiles(io, language, async ({ data, texts }) => {
        const ids = new Map(places.flatMap((place) => (place && data.places.has(place) ? [[place, data.places.get(place)!]] : [])));
        await texts.load(ids.values());
        return new Map([...ids].flatMap(([place, id]) => (texts.text(id) ? [[place, texts.text(id)!.trim()]] : [])));
      });
    } catch (error) {
      warn("names", "Baldur's Gate 3 place names not read", error);
      return new Map();
    }
  }

  async function characterSummary(io: Io, campaignId: string, saves: SaveSummary[]): Promise<CharacterSummary> {
    const last = saves.reduce((a, b) => (b.realTimeMs > a.realTimeMs ? b : a));
    return {
      id: campaignId,
      name: last.hero,
      level: heroOf(last)?.level,
      location: (await placeNames(io, [last.place], uiLanguage)).get(last.place ?? ""),
      lastPlayedMs: last.realTimeMs,
      saveCount: new Set(saves.map((s) => s.realTimeMs)).size,
    };
  }

  /**
   * The branch played, with the conversations up to each save that can be read. `isInDoubt` has all
   * the saves of a session while one of them cannot be read, and may be the only one to hold
   * part of the conversations: told without it, an episode already written would change.
   */
  function followSaves(found: FoundSave[], isNewestUnread: boolean): { told: SaveHistory[]; isInDoubt: Set<string> } {
    const byId = new Map(found.map((save) => [save.id, save]));
    const sessions = splitSessions(canonicalChain(found.map((save) => saveInfo(save)))).map((saves) => saves.map((s) => byId.get(s.file)!));
    const told: SaveHistory[] = [];
    const missing = new Set(found.filter((save) => save.isWaiting));
    let unread: FoundSave[] = [];
    let history: History<LoggedDialogue> = [];
    sessions.forEach((saves, session) => {
      for (const save of saves) {
        if (!save.read) {
          unread.push(save);
          continue;
        }
        // A damaged copy may stay so: it only counts if the next save does not tell all it held.
        if (unread.length > 0 && !isUnbroken(history, save.read.story)) for (const lost of unread) missing.add(lost);
        unread = [];
        history = followHistory(history, save.read.story);
        told.push({ id: save.id, session, history });
      }
    });
    const inDoubt = sessions.filter(
      (saves, i) => saves.some((save) => missing.has(save)) || (isNewestUnread && i === sessions.length - 1),
    );
    return { told, isInDoubt: new Set(inDoubt.flat().map((save) => save.id)) };
  }

  /** The dialogue up to each save; nothing when the game's files cannot be read. */
  async function dialogueUpTo(io: Io, told: SaveHistory[], hero: Hero, language: Language): Promise<Map<string, DialogueEntry[]>> {
    try {
      return await withGameFiles(io, language, (files) => dialogueBySave(files, told, hero));
    } catch (error) {
      warn("texts", "Baldur's Gate 3 game files not read: no dialogue", error);
      return new Map();
    }
  }

  /** The wanted saves that can be read, by id. */
  async function readSaves(io: Io, campaignId: string, saveFiles: string[]): Promise<Map<string, ReadSave>> {
    const wanted = new Set(saveFiles);
    const { saves } = await campaignSaves(io, campaignId);
    return new Map(saves.flatMap(({ id, read }) => (read && wanted.has(id) ? [[id, read]] : [])));
  }

  return {
    id: BALDURS_GATE_3_ID,
    name: "Baldur's Gate 3",
    tagline: {
      fr: "Les conversations, les choix, les jets de dés et le journal du groupe",
      en: "The party's conversations, choices, dice rolls and journal",
      "zh-CN": "队伍的对话、选择、掷骰与日志",
      ru: "Разговоры, решения, броски костей и журнал отряда",
      es: "Las conversaciones, las decisiones, las tiradas y el diario del grupo",
      "pt-BR": "As conversas, as escolhas, as rolagens de dados e o diário do grupo",
    },
    coverage: BALDURS_GATE_3_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: EXES,
    steamAppIds: [STEAM_APP_ID],
    async installDir(io) {
      const dir = await gameDir(io);
      return dir && joinPath(dir, "bin");
    },

    async detect(io) {
      return (await storyDirs(io)).length > 0 || (await gameDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await copiedCampaigns(io)).map(backupDirOf);
    },

    async listCharacters(io) {
      const saves: SaveSummary[] = [];
      const add = async (path: string, entry: DirEntry) => {
        const summary = await orWarn(path, summaryOf(io, path, entry));
        if (summary) saves.push(summary);
      };
      for (const campaignId of await copiedCampaigns(io)) {
        for (const entry of await copyEntries(io, campaignId)) await add(joinPath(backupDirOf(campaignId), entry.name), entry);
      }
      for (const { path, entry } of await liveFiles(io)) await add(path, entry);
      const campaigns = [...new Set(saves.map((s) => s.campaignId))];
      const characters = await Promise.all(campaigns.map((id) => characterSummary(io, id, saves.filter((s) => s.campaignId === id))));
      return characters.sort((a, b) => b.lastPlayedMs - a.lastPlayedMs);
    },

    async backup(io, characterId): Promise<BackupReport> {
      const backupDir = backupDirOf(characterId);
      const copies = await copiedSaves(io, characterId);
      const sizes = new Map((await listDirSafe(io, backupDir)).map((e) => [e.name, e.size]));
      // A damaged copy may have the size of its save: it is made again like one that was cut short.
      for (const { id, read, isWaiting } of copies) if (!read && !isWaiting) sizes.delete(`${id}.lsv`);
      const now = Date.now();
      let copied = 0;
      const copy = async (path: string, name: string, entry: DirEntry) => {
        if (sizes.get(name) !== entry.size && (await copySave(io, path, joinPath(backupDir, name), entry))) copied++;
      };
      const files = await liveSavesOf(io, characterId);
      // Even one just written, once it is understood: the story is told from it, and must have its copy.
      const live = await readLive(io, files, async ({ name, path, entry, summary }, error) => {
        // In doubt, it is copied: the game will erase it.
        const isSettled = now - entry.mtimeMs > SETTLE_MS;
        if (isSettled && !(error instanceof SaveNotReadError)) await copy(path, `${name}_${seconds(summary.realTimeMs)}.${NOT_UNDERSTOOD}.lsv`, entry);
      });
      const needed = new Set(chosen(copies, live).map((s) => s.id));
      for (const { id, path, entry } of live) if (needed.has(id)) await copy(path, `${id}.lsv`, entry);
      return { copied, skipped: files.length - copied, backupDir };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const { saves: found, isNewestUnread } = await campaignSaves(io, characterId);
      const read = found.flatMap((s) => (s.read ? [s.read.summary] : []));
      if (read.length === 0) throw new AppError({ code: "noSaves", characterId });
      const places = await placeNames(io, read.map((s) => s.place), language);
      const character = await characterSummary(io, characterId, read);
      const last = read.reduce((a, b) => (b.realTimeMs > a.realTimeMs ? b : a));
      // The core leaves the saves of an abandoned branch out: they have no history.
      const { told, isInDoubt } = followSaves(found, isNewestUnread);
      const historyBySave = await dialogueUpTo(io, told, { name: last.hero, origin: heroOf(last)?.origin }, language);
      const saves = found.map((save): SaveInfo => ({
        ...saveInfo(save, places.get(save.read?.summary.place ?? "")),
        ...(historyBySave.has(save.id) && !isInDoubt.has(save.id) ? {} : { isDialogueUnreadable: true }),
      }));
      return withFittingEpisodes({ character, saves, historyBySave });
    },

    async readProgress(io, characterId, saveFiles, language): Promise<Map<string, ProgressItem[]>> {
      const saves = await readSaves(io, characterId, saveFiles);
      return withGameFiles(io, language, (files) => progressBySave(files, saves));
    },

    async readJournals(io, characterId, saveFiles, language): Promise<Map<string, Quest[]>> {
      const saves = await readSaves(io, characterId, saveFiles);
      return withGameFiles(io, language, (files) => questsBySave(files, saves));
    },
  };
}

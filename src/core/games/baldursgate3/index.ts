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
import { followHistory, neededSaves, type History } from "./history";
import { readStory, readSummary, SaveNotReadError, type LoggedDialogue, type SaveStory, type SaveSummary } from "./saveFile";
import { BALDURS_GATE_3_ID, defaultSettings, settingFields, type BaldursGate3Settings } from "./settings";
import { dialogueEntries, fittingEntries, heroOf, progressBySave, questsBySave, type GameFiles, type ReadSave } from "./story";
import { GameTexts } from "./texts";

export { BALDURS_GATE_3_ID };

const STEAM_APP_ID = "1086940";
const STEAM_FOLDER = "Baldurs Gate 3";
const EXES = ["bg3.exe", "bg3_dx11.exe"];
const PROBE = ["Data", "Gustav.pak"];
/** From a profile's folder to its saves. */
const STORY_PATH = ["Savegames", "Story"];
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;
/** Length of an episode's dialogue that a writing service reads; the rest is cut from its prompt. */
const MAX_EPISODE_CHARS = 60_000;
const CAMPAIGN_DIR = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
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
  const fitted = new Map(
    buildEpisodes(data).flatMap((episode) => fittingEntries(episode.entries, MAX_EPISODE_CHARS).map((entry) => [entry.key, entry])),
  );
  const historyBySave = new Map(
    [...data.historyBySave].map(([file, entries]) => [file, entries.map((entry) => fitted.get(entry.key) ?? entry)]),
  );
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
        (await io.listDir(dir)).flatMap((entry) => {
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
  function once<T>(known: Readings<T>, path: string, entry: DirEntry, read: () => Promise<T>): Promise<T> {
    const version = `${entry.mtimeMs}|${entry.size}`;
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
  const summaryOf = (io: Io, path: string, entry: DirEntry) => once(summaries, path, entry, () => readSummary(io, path));
  const storyOf = (io: Io, path: string, entry: DirEntry) => once(stories, path, entry, () => readStory(io, path));

  /** A save left out when it cannot be read; the next time may be better. */
  function orWarn<T>(path: string, reading: Promise<T>): Promise<T | null> {
    return reading.catch((error: unknown) => {
      warn("saves", "Baldur's Gate 3 save not read", error, path);
      return null;
    });
  }

  const backupDirOf = (campaignId: string) => joinPath(settings.backupRoot, campaignId);

  async function copiedCampaigns(io: Io): Promise<string[]> {
    return (await listDirSafe(io, settings.backupRoot)).filter((e) => e.isDir && CAMPAIGN_DIR.test(e.name)).map((e) => e.name);
  }

  async function copyEntries(io: Io, campaignId: string): Promise<DirEntry[]> {
    if (!CAMPAIGN_DIR.test(campaignId)) return [];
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
        found.push({ ...save, read: { summary: await summaryOf(io, path, entry), story: await storyOf(io, path, entry) } });
      } catch (error) {
        warn("saves", "Baldur's Gate 3 save not read", error, path);
        // Left out, it would change the episode it belongs to.
        found.push({ ...save, isWaiting: error instanceof SaveNotReadError });
      }
    }
    return found;
  }

  async function liveSavesOf(io: Io, campaignId: string): Promise<(LiveFile & { summary: SaveSummary })[]> {
    const files = await liveFiles(io);
    const read = await Promise.all(files.map((file) => orWarn(file.path, summaryOf(io, file.path, file.entry))));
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
        const story = await storyOf(io, path, entry);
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
    return saves.filter((s) => s.isCopied || needed.has(s.id)).sort((a, b) => a.realTimeMs - b.realTimeMs);
  }

  const campaignSaves = async (io: Io, campaignId: string) =>
    chosen(await copiedSaves(io, campaignId), await readLive(io, await liveSavesOf(io, campaignId)));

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
   * What the core needs of each save. While one of a session cannot be read, all of them are
   * marked: it may be the only one to hold part of the conversations.
   */
  function saveInfos(found: FoundSave[], places: Map<string, string>): SaveInfo[] {
    const saves = found.map((save) => saveInfo(save, places.get(save.read?.summary.place ?? "")));
    const waiting = new Set(found.filter((s) => s.isWaiting).map((s) => s.id));
    const isMarked = new Set(
      splitSessions(canonicalChain(saves)).filter((session) => session.some((s) => waiting.has(s.file))).flat(),
    );
    return saves.map((save) => (isMarked.has(save) ? { ...save, isDialogueUnreadable: true } : save));
  }

  /** The conversations up to each save of the branch played; null when the game's files cannot be read. */
  async function histories(io: Io, chain: FoundSave[], hero: string, language: Language): Promise<Map<string, DialogueEntry[]> | null> {
    const byId = new Map<string, History<LoggedDialogue>>();
    let history: History<LoggedDialogue> = [];
    for (const { id, read } of chain) if (read) byId.set(id, (history = followHistory(history, read.story)));
    try {
      const entries = await withGameFiles(io, language, (files) => dialogueEntries(files, byId.values(), hero));
      return new Map([...byId].map(([id, told]) => [id, told.flatMap(({ dialogue }) => entries.get(dialogue.key) ?? [])]));
    } catch (error) {
      warn("texts", "Baldur's Gate 3 game files not read: no dialogue", error);
      return null;
    }
  }

  /** The wanted saves that can be read, by id. */
  async function readSaves(io: Io, campaignId: string, saveFiles: string[]): Promise<Map<string, ReadSave>> {
    const wanted = new Set(saveFiles);
    return new Map((await campaignSaves(io, campaignId)).flatMap(({ id, read }) => (read && wanted.has(id) ? [[id, read]] : [])));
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
      const sizes = new Map((await listDirSafe(io, backupDir)).map((e) => [e.name, e.size]));
      const now = Date.now();
      let copied = 0;
      const copy = async (path: string, name: string, entry: DirEntry) => {
        if (sizes.get(name) !== entry.size && (await copySave(io, path, joinPath(backupDir, name), entry))) copied++;
      };
      const files = await liveSavesOf(io, characterId);
      const settled = files.filter((file) => now - file.entry.mtimeMs > SETTLE_MS);
      const live = await readLive(io, settled, async ({ name, path, entry, summary }, error) => {
        // In doubt, it is copied: the game will erase it.
        if (!(error instanceof SaveNotReadError)) await copy(path, `${name}_${seconds(summary.realTimeMs)}.${NOT_UNDERSTOOD}.lsv`, entry);
      });
      const needed = new Set(chosen(await copiedSaves(io, characterId), live).map((s) => s.id));
      for (const { id, path, entry } of live) if (needed.has(id)) await copy(path, `${id}.lsv`, entry);
      return { copied, skipped: files.length - copied, backupDir };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const found = await campaignSaves(io, characterId);
      const read = found.flatMap((s) => (s.read ? [s.read.summary] : []));
      if (read.length === 0) throw new AppError({ code: "noSaves", characterId });
      const saves = saveInfos(found, await placeNames(io, read.map((s) => s.place), language));
      const character = await characterSummary(io, characterId, read);
      // The core leaves the other saves out: their branch was abandoned.
      const isInChain = new Set(canonicalChain(saves).map((s) => s.file));
      const historyBySave =
        (await histories(io, found.filter((s) => isInChain.has(s.id)), character.name, language)) ?? new Map<string, DialogueEntry[]>();
      return withFittingEpisodes({
        character,
        saves: saves.map((s) => (historyBySave.has(s.file) ? s : { ...s, isDialogueUnreadable: true })),
        historyBySave,
      });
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

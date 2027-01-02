/**
 * Kingdom Come: Deliverance II (Warhorse Studios, 2025). Saves remember every line of
 * dialogue played and every journal entry received; the game's archives give their texts.
 * One partie per playthrough folder (`playline0`…). See docs/kingdom-come-2.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language, type Localized } from "../../language";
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
import { Characters } from "./characters";
import { KINGDOM_COME_2_COVERAGE } from "./coverage";
import {
  createIntern,
  HEADER_BYTES,
  parseHeader,
  readOutcomes,
  readQuestTree,
  readState,
  type QuestTree,
  type SaveHeader,
} from "./saveFile";
import { QuestScripts } from "./scripts";
import { defaultSettings, KINGDOM_COME_2_ID, settingFields, type KingdomCome2Settings } from "./settings";
import {
  dialogueEntries,
  progressBySave,
  questsBySave,
  savesOfForgottenEncounters,
  storiesBySave,
  type GameFiles,
} from "./story";
import { GameTexts, openArchive } from "./texts";

export { KINGDOM_COME_2_ID };

const STEAM_APP_ID = "1771300";
const STEAM_FOLDER = "KingdomComeDeliverance2";
const EXE = "KingdomCome.exe";
const PROBE = ["Data", "Scripts.pak"];
const HERO = "Henry";
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;
/** Longer than this after the last save read, the next one is taken for another session. */
const MAX_SAVE_GAP_SEC = 2 * 3600;
const PLAYLINE_DIR = /^playline(\d+)$/;
const LIVE_SAVE = /^([\w-]+)\.whs$/i;
const BACKUP_SAVE = /^([\w-]+)_(\d+)(\.unknown)?\.whs$/;
/** Ends the name of a copy whose description was not understood: its time is only that of the file. */
const NOT_UNDERSTOOD = ".unknown";
/** Places have a name; the open country only has a kind (`ui_countryside`). */
const PLACE_KEY = /^location_/;

/** "Henry — partie 1": the word for a playthrough, in the interface language. */
const PLAYTHROUGH_WORD: Localized = { fr: "partie", en: "game", "zh-CN": "存档", ru: "игра", es: "partida", "pt-BR": "jogo" };

/** One save, live or backed up. */
interface FoundSave {
  /** `autosave012_1760000000`: the save and its time, unique even once the game reuses the name. */
  id: string;
  path: string;
  size: number;
  realTimeMs: number;
  /** Missing for a copy that cannot be read, or no longer: its name still gives its time. */
  header?: SaveHeader;
}

/** The file could not be read, which says nothing of what it holds: the next try may work. */
class SaveNotReadError extends Error {}

/**
 * Hours played of a save without its description, from the nearest save in time: unknown,
 * they would cut its session in two, and the first part would be told again by itself.
 */
function estimatedPlaytime(save: FoundSave, saves: FoundSave[]): number | undefined {
  const at = saves.indexOf(save);
  const before = saves.slice(0, at).reverse().find((s) => s.header);
  const after = saves.slice(at + 1).find((s) => s.header);
  const sinceSec = before ? (save.realTimeMs - before.realTimeMs) / 1000 : Number.POSITIVE_INFINITY;
  const untilSec = after ? (after.realTimeMs - save.realTimeMs) / 1000 : Number.POSITIVE_INFINITY;
  const least = before?.header?.playtimeSec ?? 0;
  const most = after?.header?.playtimeSec ?? Number.POSITIVE_INFINITY;
  if (!before && !after) return undefined;
  // Nothing after it tells how much of a long time was played: none of it.
  if (!after && sinceSec > MAX_SAVE_GAP_SEC) return least;
  return Math.min(most, sinceSec <= untilSec ? least + sinceSec : Math.max(least, most - untilSec));
}

const saveId = (name: string, realTimeMs: number) => `${name}_${Math.floor(realTimeMs / 1000)}`;
const baseName = (fileName: string) => fileName.replace(/\.whs$/i, "");

async function readStart(io: Io, path: string, length?: number): Promise<Uint8Array> {
  try {
    return await io.readBytes(path, length);
  } catch (error) {
    throw new SaveNotReadError(error instanceof Error ? error.message : String(error));
  }
}

/** The bytes of a save, or an error when the game has put another in its place since it was found. */
async function readSave(io: Io, save: FoundSave, length?: number): Promise<Uint8Array> {
  const bytes = await readStart(io, save.path, length);
  if (parseHeader(bytes).realTimeMs !== save.realTimeMs) throw new SaveNotReadError("Save replaced meanwhile");
  return bytes;
}

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

const playlineOf = (characterId: string) => Number(PLAYLINE_DIR.exec(characterId)?.[1] ?? Number.NaN);

/** `overrides` come from the user's config; `uiLanguage` names the parties and places. */
export function createKingdomCome2Module(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
  uiLanguage: Language = FALLBACK_LANGUAGE,
): GameModule {
  const defaults = defaultSettings(paths);
  const settings: KingdomCome2Settings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };

  const gameDir = async (io: Io) => settings.gameDir || (await findSteamGame(io, STEAM_FOLDER, PROBE));

  async function requiredGameDir(io: Io): Promise<string> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("Kingdom Come: Deliverance II install folder not found");
    return dir;
  }

  // What is read of the game's archives is kept as long as they stay the same: the app may be
  // left open while the game is updated. A failure is tried again.
  let world: Promise<Omit<GameFiles, "texts">> | null = null;
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  function forgetArchives(): void {
    world = null;
    textsByLanguage.clear();
  }

  let archives = "";
  async function forgetOldArchives(io: Io): Promise<void> {
    const dir = await requiredGameDir(io);
    const files = [...(await listDirSafe(io, joinPath(dir, "Data"))), ...(await listDirSafe(io, joinPath(dir, "Localization")))];
    const found = files.map((f) => `${f.name}|${f.mtimeMs}|${f.size}`).join("\n");
    if (found !== archives) forgetArchives();
    archives = found;
  }

  async function texts(io: Io, language: Language): Promise<GameTexts> {
    await forgetOldArchives(io);
    let opened = textsByLanguage.get(language);
    if (!opened) {
      opened = requiredGameDir(io).then((dir) => GameTexts.open(io, dir, language));
      opened.catch(() => textsByLanguage.delete(language));
      textsByLanguage.set(language, opened);
    }
    return opened;
  }

  async function openWorld(io: Io): Promise<Omit<GameFiles, "texts">> {
    const dataDir = joinPath(await requiredGameDir(io), "Data");
    const scripts = new QuestScripts(await openArchive(io, dataDir, "Scripts.pak"));
    // Without its rules, fewer roles have a name: nothing that stops a chronicle.
    const rules = await openArchive(io, dataDir, "IPL_GameData.pak").catch((error: unknown) => {
      warn("names", "Kingdom Come role rules not read", error);
      return null;
    });
    const characters = await Characters.read(await openArchive(io, dataDir, "Tables.pak"), rules);
    if (!rules) world = null; // tried again next time
    return { scripts, characters };
  }

  async function gameFiles(io: Io, language: Language): Promise<GameFiles> {
    await forgetOldArchives(io);
    if (!world) {
      world = openWorld(io);
      world.catch(() => (world = null));
    }
    return { ...(await world), texts: await texts(io, language) };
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

  // A save never changes under the same path and time.
  const headers = new Map<string, SaveHeader>();
  async function headerOf(io: Io, path: string, entry: DirEntry): Promise<SaveHeader> {
    const key = `${path}|${entry.mtimeMs}|${entry.size}`;
    let header = headers.get(key);
    if (!header) headers.set(key, (header = parseHeader(await readStart(io, path, HEADER_BYTES))));
    return header;
  }

  async function findSave(io: Io, dir: string, entry: DirEntry): Promise<FoundSave | null> {
    const path = joinPath(dir, entry.name);
    const [, copyName, copySeconds, notUnderstood] = BACKUP_SAVE.exec(entry.name) ?? [];
    try {
      const header = await headerOf(io, path, entry);
      const { realTimeMs } = header;
      return { id: saveId(copyName ?? baseName(entry.name), realTimeMs), path, size: entry.size, realTimeMs, header };
    } catch (error) {
      warn("saves", "Kingdom Come save not read", error, path);
      // Left out, it would change the episode it belongs to; one never understood is in none.
      if (!copyName || notUnderstood) return null;
      return { id: saveId(copyName, Number(copySeconds) * 1000), path, size: entry.size, realTimeMs: Number(copySeconds) * 1000 };
    }
  }

  const saveEntries = async (io: Io, dir: string, pattern: RegExp) =>
    (await listDirSafe(io, dir)).filter((e) => !e.isDir && pattern.test(e.name));

  async function savesIn(io: Io, dir: string, pattern: RegExp): Promise<FoundSave[]> {
    const found = await Promise.all((await saveEntries(io, dir, pattern)).map((entry) => findSave(io, dir, entry)));
    return found.filter((save) => save !== null);
  }

  /** Name of a live save's copy. One not understood is copied too, under the time of its file: the game will delete it. */
  function copyNameOf(entry: DirEntry, header: Promise<SaveHeader>): Promise<string> {
    const name = baseName(entry.name);
    return header.then(
      ({ realTimeMs }) => `${saveId(name, realTimeMs)}.whs`,
      (error: unknown) => {
        if (error instanceof SaveNotReadError) throw error;
        return `${saveId(name, entry.mtimeMs)}${NOT_UNDERSTOOD}.whs`;
      },
    );
  }

  /** Name of the copy to make of a live save; null when there is one, or when the file cannot be read now. */
  async function missingCopy(io: Io, path: string, entry: DirEntry, existing: Map<string, number>): Promise<string | null> {
    try {
      const name = await copyNameOf(entry, headerOf(io, path, entry));
      return existing.get(name) === entry.size ? null : name;
    } catch (error) {
      warn("saves", "Kingdom Come save not read", error, path);
      return null;
    }
  }

  const liveDirOf = (playline: string) => joinPath(settings.saveDir, playline);
  const backupDirOf = (playline: string) => joinPath(settings.backupRoot, playline);

  async function playlines(io: Io, root: string): Promise<string[]> {
    return (await listDirSafe(io, root)).filter((e) => e.isDir && PLAYLINE_DIR.test(e.name)).map((e) => e.name);
  }

  /** Every save of a playthrough, backed up or still live, oldest first. */
  async function allSaves(io: Io, playline: string): Promise<FoundSave[]> {
    if (!PLAYLINE_DIR.test(playline)) return [];
    const found = new Map<string, FoundSave>();
    for (const save of await savesIn(io, backupDirOf(playline), BACKUP_SAVE)) found.set(save.id, save);
    for (const save of await savesIn(io, liveDirOf(playline), LIVE_SAVE)) {
      const copy = found.get(save.id);
      // A copy of another size was cut short.
      if (!copy?.header || copy.size !== save.size) found.set(save.id, save);
    }
    return [...found.values()].sort((a, b) => a.realTimeMs - b.realTimeMs);
  }

  const intern = createIntern();
  const trees = new Map<string, Promise<QuestTree>>();
  function questTree(io: Io, playline: string, save: FoundSave): Promise<QuestTree> {
    const key = `${playline}/${save.id}`;
    let tree = trees.get(key);
    if (!tree) {
      tree = readQuestTree((length) => readSave(io, save, length), intern);
      tree.catch(() => trees.delete(key));
      trees.set(key, tree);
    }
    return tree;
  }

  /**
   * Runs `read` on each of the wanted saves; those it cannot read are left out, with a
   * warning. `retry` has those whose file could not be read this time.
   */
  async function readEach<T>(
    io: Io,
    characterId: string,
    saveFiles: string[],
    read: (save: FoundSave) => Promise<T>,
  ): Promise<{ results: Map<string, T>; retry: Set<string> }> {
    const wanted = new Set(saveFiles);
    const results = new Map<string, T>();
    const retry = new Set<string>();
    for (const save of (await allSaves(io, characterId)).filter((s) => wanted.has(s.id))) {
      try {
        results.set(save.id, await read(save));
      } catch (error) {
        warn("saves", "Kingdom Come save not read", error, save.path);
        if (error instanceof SaveNotReadError) retry.add(save.id);
      }
    }
    return { results, retry };
  }

  /** Names of the places of these saves. Optional: without the game's texts, none. */
  async function placeNames(io: Io, saves: FoundSave[], language: Language): Promise<Map<string, string>> {
    const keys = saves.flatMap(({ header }) => (PLACE_KEY.test(header?.locationKey ?? "") ? (header?.locationKey ?? []) : []));
    try {
      return await (await texts(io, language)).find("text_ui_quest.xml", keys);
    } catch (error) {
      warn("names", "Kingdom Come place names not read", error);
      textsByLanguage.delete(language);
      return new Map();
    }
  }

  async function summary(io: Io, playline: string, saves: FoundSave[]): Promise<CharacterSummary> {
    const { header, realTimeMs } = saves[saves.length - 1];
    const places = await placeNames(io, saves.slice(-1), uiLanguage);
    return {
      id: playline,
      name: `${HERO} — ${PLAYTHROUGH_WORD[uiLanguage]} ${playlineOf(playline) + 1}`,
      location: places.get(header?.locationKey ?? ""),
      lastPlayedMs: realTimeMs,
      saveCount: saves.length,
    };
  }

  /** What the core needs of each save. */
  const saveInfos = (found: FoundSave[], places: Map<string, string>): SaveInfo[] =>
    found.map((save) => ({
      file: save.id,
      realTimeMs: save.realTimeMs,
      ...(save.header ? { playtimeSec: save.header.playtimeSec } : { playtimeSec: estimatedPlaytime(save, found), isPlaytimeEstimated: true }),
      location: places.get(save.header?.locationKey ?? ""),
    }));

  /**
   * The saves whose episode waits for those that cannot be read this time. One of its own may be
   * the one that orders its dialogue; a later one may tell whether an encounter was given up. One
   * that could never be read holds back no newer episode but the next, which the core makes wait.
   */
  function waitingSaves(chain: SaveInfo[], told: Map<string, QuestTree>, retry: Set<string>): Set<string> {
    const lastUnread = chain.map((s) => retry.has(s.file)).lastIndexOf(true);
    const doubtful = savesOfForgottenEncounters(told);
    const isWaiting = ({ file }: SaveInfo, index: number) => retry.has(file) || (index < lastUnread && doubtful.has(file));
    const waiting = new Set(chain.filter(isWaiting));
    return new Set(splitSessions(chain).filter((session) => session.some((s) => waiting.has(s))).flatMap((session) => session.map((s) => s.file)));
  }

  /** The dialogue played up to each save; null when the game's files cannot be read. */
  async function histories(
    io: Io,
    read: Map<string, QuestTree>,
    language: Language,
  ): Promise<Map<string, DialogueEntry[]> | null> {
    try {
      const entries = await withGameFiles(io, language, (files) => dialogueEntries(files, [...read.values()]));
      // In one order for every save, forgotten or not: the episodes depend on it.
      return new Map([...storiesBySave(read)].map(([file, story]) => [file, [...entries.values()].filter(({ key }) => story.has(key))]));
    } catch (error) {
      warn("texts", "Kingdom Come game files not read: no dialogue", error);
      return null;
    }
  }

  const game: GameModule = {
    id: KINGDOM_COME_2_ID,
    name: "Kingdom Come: Deliverance II",
    tagline: {
      fr: "Les conversations, les quêtes et le journal de Henry",
      en: "Henry's conversations, quests and journal",
      "zh-CN": "亨利的对话、任务与日志",
      ru: "Разговоры, задания и журнал Индржиха",
      es: "Las conversaciones, las misiones y el diario de Henry",
      "pt-BR": "As conversas, as missões e o diário de Henry",
    },
    coverage: KINGDOM_COME_2_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: [EXE],
    steamAppIds: [STEAM_APP_ID],
    async installDir(io) {
      const dir = await gameDir(io);
      if (!dir) return null;
      // The folder of the executable is named after the build, which differs between stores.
      for (const build of await listDirSafe(io, joinPath(dir, "Bin"))) {
        const exeDir = joinPath(dir, "Bin", build.name);
        if (build.isDir && (await io.exists(joinPath(exeDir, EXE)))) return exeDir;
      }
      return dir;
    },

    async detect(io) {
      return (await playlines(io, settings.saveDir)).length > 0 || (await gameDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await playlines(io, settings.backupRoot)).map(backupDirOf);
    },

    async listCharacters(io) {
      const found = new Set([...(await playlines(io, settings.backupRoot)), ...(await playlines(io, settings.saveDir))]);
      const characters: CharacterSummary[] = [];
      for (const playline of found) {
        const saves = await allSaves(io, playline);
        if (saves.length > 0) characters.push(await summary(io, playline, saves));
      }
      return characters.sort((a, b) => b.lastPlayedMs - a.lastPlayedMs);
    },

    async backup(io, characterId): Promise<BackupReport> {
      const backupDir = backupDirOf(characterId);
      const existing = new Map((await listDirSafe(io, backupDir)).map((e) => [e.name, e.size]));
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      const liveDir = liveDirOf(characterId);
      for (const entry of await saveEntries(io, liveDir, LIVE_SAVE)) {
        const path = joinPath(liveDir, entry.name);
        const copy = now - entry.mtimeMs > SETTLE_MS && (await missingCopy(io, path, entry, existing));
        if (copy && (await copySave(io, path, joinPath(backupDir, copy), entry))) copied++;
        else skipped++;
      }
      return { copied, skipped, backupDir };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const found = await allSaves(io, characterId);
      if (found.length === 0) throw new AppError({ code: "noSaves", characterId });
      const { results, retry } = await readEach(io, characterId, found.map((s) => s.id), (save) => questTree(io, characterId, save));
      const saves = saveInfos(found, await placeNames(io, found, language));
      // The core leaves the other saves out: their branch was abandoned.
      const chain = canonicalChain(saves);
      const isInChain = new Set(chain.map((s) => s.file));
      const told = new Map([...results].filter(([id]) => isInChain.has(id)));
      const waiting = waitingSaves(chain, told, retry);
      const historyBySave = (await histories(io, told, language)) ?? new Map<string, DialogueEntry[]>();
      return {
        character: await summary(io, characterId, found),
        saves: saves.map((s) => (historyBySave.has(s.file) && !waiting.has(s.file) ? s : { ...s, isDialogueUnreadable: true })),
        historyBySave,
      };
    },

    async readProgress(io, characterId, saveFiles, language): Promise<Map<string, ProgressItem[]>> {
      const { results } = await readEach(io, characterId, saveFiles, (save) => questTree(io, characterId, save));
      return withGameFiles(io, language, (files) => progressBySave(files, results));
    },

    async readJournals(io, characterId, saveFiles, language): Promise<Map<string, Quest[]>> {
      const { results } = await readEach(io, characterId, saveFiles, async (save) => ({
        tree: await questTree(io, characterId, save),
        outcomes: readOutcomes(await readState(await readSave(io, save))),
      }));
      return withGameFiles(io, language, (files) => questsBySave(files, results, language));
    },

    async unneededCopies(io, characterId, language) {
      const data = await game.loadCharacter(io, characterId, language);
      const sessions = splitSessions(canonicalChain(data.saves));
      // The last session may go on: what is told of it is not settled.
      const lastStartMs = sessions[sessions.length - 1][0].realTimeMs;
      const isTold = new Set(buildEpisodes(data).flatMap((ep) => ep.saves.map((s) => s.file)));
      const live = await savesIn(io, liveDirOf(characterId), LIVE_SAVE);
      // A save of the game that cannot be read may be the one of any copy.
      if (live.length !== (await saveEntries(io, liveDirOf(characterId), LIVE_SAVE)).length) {
        throw new Error("A Kingdom Come save of the game cannot be identified");
      }
      const isLive = new Set(live.map((s) => s.id));
      const copies = await savesIn(io, backupDirOf(characterId), BACKUP_SAVE);
      // Those of an abandoned branch, or of a session that only loaded a save.
      const isUnneeded = (save: FoundSave) =>
        save.header !== undefined &&
        !isTold.has(save.id) &&
        !isLive.has(save.id) &&
        save.realTimeMs < lastStartMs;
      return { files: copies.filter(isUnneeded).map((s) => s.path), liveSavesDir: settings.saveDir };
    },
  };
  return game;
}

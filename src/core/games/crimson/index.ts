/**
 * Crimson Desert (Pearl Abyss, 2026). Saves hold no dialogue and no playtime, but the state
 * of every quest and mission and what Kliff has learned; the game's archives give their
 * names and its own summaries. One partie, Kliff, across every save slot. See
 * docs/crimson-desert.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import type { Language, Localized } from "../../language";
import type {
  BackupReport,
  CharacterData,
  CharacterSummary,
  GameModule,
  ProgressItem,
  SaveInfo,
  SettingField,
} from "../../types";
import { findSteamGame } from "../steam";
import { CRIMSON_COVERAGE } from "./coverage";
import { progressItems } from "./progress";
import { readLobby, readSave } from "./saveFile";
import { loadGameTexts, type GameTexts } from "./texts";
import { warn } from "../../warnings";
import { copySave } from "../copySave";

export const CRIMSON_ID = "crimson-desert";
const STEAM_APP_ID = "3321460";
const STEAM_FOLDER = "Crimson Desert";
const CHARACTER_ID = "kliff";
const HERO = "Kliff";
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;
const SAVE_FILE = "save.save";
const LOBBY_FILE = "lobby.save";
/** Backup reports count files, like the other games. */
const FILES_PER_SAVE = 2;
/** Backup runs that copied something, left out a save or failed midway, in the character's backup folder. */
const COPIES_FILE = "copies.json";
/** In the log, in place of the times of earlier runs that could not be read. */
const LOST_RUNS = null;
const isRunTime = (entry: unknown): entry is number => Number.isSafeInteger(entry) && (entry as number) > 0;
const SLOT_DIR = /^slot\d+$/;
const BACKUP_LOBBY = /^(slot\d+_\d+)-lobby\.save$/;

export interface CrimsonSettings {
  /** Folder of the slot folders (`slot0`, `slot100`…) or above it; empty means the default. */
  saveDir: string;
  /** The game's install folder (archives, for the texts); empty means found through Steam. */
  gameDir: string;
  /** Where the saves are copied. */
  backupRoot: string;
}

export function defaultCrimsonSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): CrimsonSettings {
  return {
    saveDir: joinPath(homeDir, "AppData", "Local", "Pearl Abyss", "CD", "save"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", CRIMSON_ID),
  };
}

const FOUND_THROUGH_STEAM: Localized = {
  fr: "détection automatique par Steam",
  en: "found automatically through Steam",
  "zh-CN": "通过 Steam 自动检测",
  ru: "определяется автоматически через Steam",
  es: "detección automática a través de Steam",
  "pt-BR": "detecção automática pela Steam",
};

function settingFields(defaults: CrimsonSettings): SettingField[] {
  return [
    {
      key: "saveDir",
      label: {
        fr: "Dossier des sauvegardes",
        en: "Save folder",
        "zh-CN": "存档文件夹",
        ru: "Папка сохранений",
        es: "Carpeta de partidas guardadas",
        "pt-BR": "Pasta dos jogos salvos",
      },
      help: {
        fr: "Contient les dossiers slot0, slot1, slot100… (ou un dossier par compte qui les contient).",
        en: "Holds the folders slot0, slot1, slot100… (or one folder per account holding them).",
        "zh-CN": "包含 slot0、slot1、slot100 等文件夹（或每个账户一个包含它们的文件夹）。",
        ru: "Содержит папки slot0, slot1, slot100… (или по папке на учётную запись, где они лежат).",
        es: "Contiene las carpetas slot0, slot1, slot100… (o una carpeta por cuenta que las contiene).",
        "pt-BR": "Contém as pastas slot0, slot1, slot100… (ou uma pasta por conta que as contém).",
      },
      defaultValue: defaults.saveDir,
    },
    {
      key: "gameDir",
      label: {
        fr: "Dossier d'installation du jeu",
        en: "Game install folder",
        "zh-CN": "游戏安装文件夹",
        ru: "Папка установки игры",
        es: "Carpeta de instalación del juego",
        "pt-BR": "Pasta de instalação do jogo",
      },
      help: {
        fr: "Contient les dossiers numérotés 0000, 0001… ; leurs archives donnent le nom des quêtes, des missions et de ce que Kliff apprend.",
        en: "Holds the numbered folders 0000, 0001…; their archives give the names of quests, missions and what Kliff learns.",
        "zh-CN": "包含编号文件夹 0000、0001 等；其中的资源包提供任务、使命以及克里夫所学知识的名称。",
        ru: "Содержит пронумерованные папки 0000, 0001…; из их архивов берутся названия заданий, миссий и того, что узнаёт Клифф.",
        es: "Contiene las carpetas numeradas 0000, 0001…; sus archivos dan los nombres de misiones, encargos y lo que aprende Kliff.",
        "pt-BR": "Contém as pastas numeradas 0000, 0001…; seus arquivos dão os nomes das missões, tarefas e do que Kliff aprende.",
      },
      defaultValue: defaults.gameDir,
      defaultDescription: FOUND_THROUGH_STEAM,
    },
    {
      key: "backupRoot",
      label: {
        fr: "Dossier des copies de sécurité",
        en: "Backup folder",
        "zh-CN": "备份文件夹",
        ru: "Папка резервных копий",
        es: "Carpeta de copias de seguridad",
        "pt-BR": "Pasta de cópias de segurança",
      },
      help: {
        fr: "Chaque sauvegarde y est gardée, avant que le jeu ne la remplace.",
        en: "Every save is kept there before the game replaces it.",
        "zh-CN": "每个存档都会在游戏覆盖之前保存在此。",
        ru: "Здесь хранится каждое сохранение, пока игра его не перезаписала.",
        es: "Cada partida guardada se conserva allí antes de que el juego la reemplace.",
        "pt-BR": "Cada jogo salvo é guardado ali antes que o jogo o substitua.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

/** One save (two files), live or backed up. */
interface FoundSave {
  /** `slot0_1789670745`: slot and save time, unique even after the game reuses the slot. */
  id: string;
  savePath: string;
  lobbyPath: string;
  realTimeMs: number;
  /** The two files as listed. */
  save: DirEntry;
  lobby: DirEntry;
  /** A slot of the game's whose lobby is already the new one, and its save still the former one. */
  isHalfWritten?: boolean;
}

/**
 * The game writes the lobby, then the save. Only told just after: once copied elsewhere and back, the
 * files of a slot may keep dates in any order.
 */
const isHalfWritten = (save: DirEntry, lobby: DirEntry) => save.mtimeMs < lobby.mtimeMs && Math.abs(Date.now() - lobby.mtimeMs) < SETTLE_MS;

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** `overrides` come from the user's config. */
export function createCrimsonModule(paths: Pick<Io, "dataDir" | "homeDir">, overrides: Record<string, string> = {}): GameModule {
  const defaults = defaultCrimsonSettings(paths);
  const settings: CrimsonSettings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };
  const backupDir = joinPath(settings.backupRoot, CHARACTER_ID);

  async function gameDir(io: Io): Promise<string | null> {
    return settings.gameDir || (await findSteamGame(io, STEAM_FOLDER, ["0008", "0.pamt"]));
  }

  /** Slot folders: in the save folder, or in its account folders. */
  async function slotDirs(io: Io): Promise<{ name: string; dir: string }[]> {
    const entries = await listDirSafe(io, settings.saveDir);
    const slots = entries.filter((e) => e.isDir && SLOT_DIR.test(e.name));
    if (slots.length > 0) return slots.map((e) => ({ name: e.name, dir: joinPath(settings.saveDir, e.name) }));
    const found = [];
    for (const account of entries.filter((e) => e.isDir)) {
      const accountDir = joinPath(settings.saveDir, account.name);
      for (const e of await listDirSafe(io, accountDir)) {
        if (e.isDir && SLOT_DIR.test(e.name)) found.push({ name: e.name, dir: joinPath(accountDir, e.name) });
      }
    }
    return found;
  }

  /** Live saves with both files. A slot that lacks one is left out: the game may be writing it. */
  async function liveSaves(io: Io): Promise<FoundSave[]> {
    const saves: FoundSave[] = [];
    for (const slot of await slotDirs(io)) {
      const files = new Map((await listDirSafe(io, slot.dir)).map((e) => [e.name, e]));
      const save = files.get(SAVE_FILE);
      const lobby = files.get(LOBBY_FILE);
      if (!save || !lobby) continue;
      const lobbyPath = joinPath(slot.dir, LOBBY_FILE);
      try {
        const info = readLobby(await io.readBytes(lobbyPath));
        saves.push({
          id: `${slot.name}_${info.localSeconds}`,
          savePath: joinPath(slot.dir, SAVE_FILE),
          lobbyPath,
          realTimeMs: info.realTimeMs,
          save,
          lobby,
          isHalfWritten: isHalfWritten(save, lobby),
        });
      } catch (error) {
        warn("saves", "Crimson Desert lobby not read", error, lobbyPath);
      }
    }
    return saves;
  }

  async function backedUpSaves(io: Io): Promise<FoundSave[]> {
    const files = new Map((await listDirSafe(io, backupDir)).map((e) => [e.name, e]));
    const saves: FoundSave[] = [];
    for (const [name, lobby] of files) {
      const id = BACKUP_LOBBY.exec(name)?.[1];
      const save = files.get(`${id}-${SAVE_FILE}`);
      if (!id || !save) continue;
      const lobbyPath = joinPath(backupDir, name);
      try {
        saves.push({
          id,
          savePath: joinPath(backupDir, `${id}-${SAVE_FILE}`),
          lobbyPath,
          realTimeMs: readLobby(await io.readBytes(lobbyPath)).realTimeMs,
          save,
          lobby,
        });
      } catch (error) {
        warn("saves", "Crimson Desert backup not read", error, lobbyPath);
      }
    }
    return saves;
  }

  /** Every save, backed up or still live, oldest first. */
  async function allSaves(io: Io): Promise<FoundSave[]> {
    const found = new Map<string, FoundSave>();
    for (const save of await backedUpSaves(io)) found.set(save.id, save);
    for (const save of await liveSaves(io)) if (!found.has(save.id)) found.set(save.id, save);
    return [...found.values()].sort((a, b) => a.realTimeMs - b.realTimeMs);
  }

  /** The entries of the copy log; one that is no time stands for those lost with a damaged log. */
  async function readCopyLog(io: Io): Promise<unknown[]> {
    const text = await io.readText(joinPath(backupDir, COPIES_FILE));
    if (text === null) return [];
    try {
      const log: unknown = JSON.parse(text);
      if (Array.isArray(log)) return log;
      throw new Error("Not a list");
    } catch (error) {
      warn("saves", "Crimson Desert copy log not read", error);
      return [LOST_RUNS];
    }
  }

  async function copyRuns(io: Io): Promise<number[]> {
    try {
      return (await readCopyLog(io)).filter(isRunTime).sort((a, b) => a - b);
    } catch (error) {
      warn("saves", "Crimson Desert copy log not read", error);
      return [];
    }
  }

  /** Rank of the backup run that came after a save; the number of runs when none did yet. */
  function runOf(save: FoundSave, runs: number[]): number {
    const run = runs.findIndex((t) => save.realTimeMs <= t);
    return run < 0 ? runs.length : run;
  }

  /**
   * One save per backup run: the newest written before it, the others being earlier states
   * of the same play. Saves found before the first run make the prologue; live saves not
   * yet copied make the last group.
   */
  function newestPerRun(saves: FoundSave[], runs: number[]): FoundSave[] {
    const newest = new Map<number, FoundSave>();
    for (const save of saves) {
      const group = runOf(save, runs);
      const kept = newest.get(group);
      if (!kept || save.realTimeMs >= kept.realTimeMs) newest.set(group, save);
    }
    return [...newest.values()].sort((a, b) => a.realTimeMs - b.realTimeMs);
  }

  // Decrypting a save takes a few tens of milliseconds: its clock is read once for each state of its file,
  // as the id only comes from the lobby.
  const clocks = new Map<string, number>();
  async function gameClockSec(io: Io, found: FoundSave): Promise<number | undefined> {
    const key = `${found.id}:${found.save.size}:${found.save.mtimeMs}`;
    if (!clocks.has(key)) {
      try {
        if (found.isHalfWritten) throw new Error("The game is writing it");
        const fieldTimeMs = readSave(await io.readBytes(found.savePath)).fieldTimeMs;
        if (fieldTimeMs !== undefined) clocks.set(key, Math.floor(fieldTimeMs / 1000));
      } catch (error) {
        warn("saves", "Crimson Desert save not read", error, found.savePath);
      }
    }
    return clocks.get(key);
  }

  // The archives are large: their texts are read once per language.
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  async function gameTexts(io: Io, language: Language): Promise<GameTexts> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("Crimson Desert install folder not found");
    let texts = textsByLanguage.get(language);
    if (!texts) {
      texts = loadGameTexts(io, dir, language);
      texts.catch(() => textsByLanguage.delete(language));
      textsByLanguage.set(language, texts);
    }
    return texts;
  }

  return {
    id: CRIMSON_ID,
    name: "Crimson Desert",
    tagline: {
      fr: "Missions, quêtes et découvertes de Kliff",
      en: "Kliff's missions, quests and discoveries",
      "zh-CN": "克里夫的使命、任务与发现",
      ru: "Миссии, задания и открытия Клиффа",
      es: "Misiones, encargos y descubrimientos de Kliff",
      "pt-BR": "Missões, tarefas e descobertas de Kliff",
    },
    coverage: CRIMSON_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: ["CrimsonDesert.exe"],
    steamAppIds: [STEAM_APP_ID],
    installDir: gameDir,

    async detect(io) {
      return (await slotDirs(io)).length > 0 || (await gameDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await io.exists(backupDir)) ? [backupDir] : [];
    },

    async listCharacters(io) {
      const saves = await allSaves(io);
      const latest = saves[saves.length - 1];
      if (!latest) return [];
      return [{ id: CHARACTER_ID, name: HERO, lastPlayedMs: latest.realTimeMs, saveCount: saves.length }];
    },

    async backup(io): Promise<BackupReport> {
      const existing = new Map((await listDirSafe(io, backupDir)).map((e) => [e.name, e.size]));
      const now = Date.now();
      const hadCopies = [...existing.keys()].some((name) => BACKUP_LOBBY.test(name));
      // Read before any copy is made: without its run, a copy would pass for one of the next.
      const first = await readCopyLog(io);
      const logRun = async () => {
        // Either reading may find a folder out of reach, on a network drive for instance, which then seems to have no log.
        const again = await readCopyLog(io);
        const log = again.length > first.length ? again : first;
        const runs = log.length === 0 && hadCopies ? [LOST_RUNS] : log;
        // The time it ends at: a save made meanwhile is told with this run too.
        await io.writeText(joinPath(backupDir, COPIES_FILE), JSON.stringify([...runs, Date.now()]));
      };
      let isSaveLeftOut = false;
      let copied = 0;
      let skipped = 0;
      try {
        for (const { id, savePath, lobbyPath, save, lobby } of await liveSaves(io)) {
          const saveCopy = joinPath(backupDir, `${id}-${SAVE_FILE}`);
          const lobbyCopy = joinPath(backupDir, `${id}-${LOBBY_FILE}`);
          // The lobby last: a save counts as backed up once its lobby is there, whole.
          const isCopied = existing.get(`${id}-${LOBBY_FILE}`) === lobby.size;
          const isSettled = now - Math.max(save.mtimeMs, lobby.mtimeMs) > SETTLE_MS;
          const isMade =
            !isCopied && isSettled && (await copySave(io, savePath, saveCopy, save)) && (await copySave(io, lobbyPath, lobbyCopy, lobby));
          if (isMade) copied += FILES_PER_SAVE;
          else skipped += FILES_PER_SAVE;
          isSaveLeftOut ||= !isMade && !isCopied;
        }
      } catch (error) {
        // Without its time, what was played until now would be told with what the next run copies.
        await logRun().catch((e: unknown) => warn("saves", "Crimson Desert copy log not written", e));
        throw error;
      }
      // A save left out is told from the game's folder: without this run, the next one would tell it with later play.
      if (copied > 0 || isSaveLeftOut) await logRun();
      return { copied, skipped, backupDir };
    },

    async loadCharacter(io, characterId): Promise<CharacterData> {
      const all = await allSaves(io);
      if (characterId !== CHARACTER_ID || all.length === 0) throw new AppError({ code: "noSaves", characterId });
      const saves: SaveInfo[] = [];
      for (const save of newestPerRun(all, await copyRuns(io))) {
        saves.push({ file: save.id, realTimeMs: save.realTimeMs, gameClockSec: await gameClockSec(io, save) });
      }
      return {
        character: {
          id: CHARACTER_ID,
          name: HERO,
          lastPlayedMs: all[all.length - 1].realTimeMs,
          saveCount: all.length,
        } satisfies CharacterSummary,
        saves,
        historyBySave: new Map(),
      };
    },

    async readProgress(io, characterId, saveFiles, language) {
      const progress = new Map<string, ProgressItem[]>();
      if (characterId !== CHARACTER_ID) return progress;
      const wanted = new Set(saveFiles);
      const saves = (await allSaves(io)).filter((s) => wanted.has(s.id));
      if (saves.length === 0) return progress;
      const texts = await gameTexts(io, language);
      for (const save of saves) {
        try {
          progress.set(save.id, progressItems(readSave(await io.readBytes(save.savePath)), texts));
        } catch (error) {
          warn("progress", "Crimson Desert progress not read", error, save.id);
        }
      }
      return progress;
    },

    async unneededCopies(io) {
      const log = await readCopyLog(io);
      const runs = await copyRuns(io);
      const copies = await backedUpSaves(io);
      const now = Date.now();
      // With a time missing or wrong, two runs would pass for one, and the episode of the first would
      // go. A copy is older than the run that made it: one that no run follows tells of a missing time.
      const isWhole = log.length > 0 && log.every((t) => isRunTime(t) && t <= now);
      if (!isWhole || copies.some((save) => runOf(save, runs) === runs.length)) {
        throw new Error("Crimson Desert copy log not read: the runs cannot be told apart");
      }
      const live = await liveSaves(io);
      // Which save an incomplete or unreadable slot holds is not known: it may be the one of a copy.
      for (const { dir } of await slotDirs(io)) {
        const isUsed = (await listDirSafe(io, dir)).some((e) => e.name === SAVE_FILE || e.name === LOBBY_FILE);
        if (isUsed && !live.some((save) => save.savePath === joinPath(dir, SAVE_FILE))) {
          throw new Error("A Crimson Desert slot cannot be identified");
        }
      }
      const isLive = new Set(live.map((save) => save.id));
      const runByCopy = new Map(copies.map((save) => [save, runOf(save, runs)]));
      const files: string[] = [];
      for (const newest of newestPerRun(copies, runs)) {
        // Its elders stay while it cannot be read.
        if ((await gameClockSec(io, newest)) === undefined) continue;
        const elders = copies.filter((s) => s !== newest && runByCopy.get(s) === runByCopy.get(newest));
        files.push(...elders.filter((s) => !isLive.has(s.id)).flatMap((s) => [s.savePath, s.lobbyPath]));
      }
      return { files, liveSavesDir: settings.saveDir };
    },
  };
}

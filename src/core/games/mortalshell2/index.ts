/**
 * Mortal Shell II (2026). One save per slot, overwritten as the player goes, with a few
 * earlier states beside it. It records the story as tags; the game's archives give the
 * dialogues that set them, and the names. A partie is a slot's run: each New Game+ is
 * another one. See docs/mortal-shell-2.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language, type Localized } from "../../language";
import type { BackupReport, CharacterData, CharacterSummary, DialogueEntry, GameModule, SaveInfo, SettingField } from "../../types";
import { warn } from "../../warnings";
import { findSteamGame } from "../steam";
import { MORTAL_SHELL_2_COVERAGE } from "./coverage";
import { loadGameData, loadGameTexts, PAKS_DIR, type GameData, type GameTexts } from "./gameData";
import { backupFolder, partiesOf, readRun, savedAtSec, saveId, type FoundSave, type Partie } from "./parties";
import { dialogueEntries, placeName, progressBySave } from "./progress";
import { readSave, type MortalShellSave } from "./saveFile";

export const MORTAL_SHELL_2_ID = "mortal-shell-2";
const STEAM_APP_ID = "2584270";
const STEAM_FOLDER = "Sparta";
const RECOGNIZED_EXE = /^(.+)\\MortalShell2\\Binaries\\Win64\\MortalShell2[^\\]*\.exe$/i;
/** `WorldState_<slot>.sav`, and the game's own copies `WorldState_Backup_<slot>_<n>.sav`. */
const SAVE_FILE = /^WorldState_(?:Backup_(\d+)_\d+|(\d+))\.sav$/i;
/** Backed-up save: `<save time in seconds>-WorldState_<slot>.sav`. */
const BACKUP_FILE = /^(\d+)-WorldState_\d+\.sav$/i;
/** Copies of a slot: `slot-0`, then `slot-0-ng1` for its first New Game+. */
const BACKUP_DIR = /^slot-(\d+)(?:-ng(\d+))?$/;
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;

const SLOT_WORD: Localized = { fr: "Partie", en: "Game", "zh-CN": "存档", ru: "Игра", es: "Partida", "pt-BR": "Jogo" };

export interface MortalShell2Settings {
  /** The game's `SaveGames` folder. */
  saveDir: string;
  /** Install folder (`MortalShell2` inside); empty means found through Steam or Windows. */
  gameDir: string;
  /** Where the saves are copied, one folder per partie. */
  backupRoot: string;
}

export function defaultMortalShell2Settings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): MortalShell2Settings {
  return {
    saveDir: joinPath(homeDir, "AppData", "Local", "MortalShell2", "Saved", "SaveGames"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", MORTAL_SHELL_2_ID),
  };
}

const FOUND_AUTOMATICALLY: Localized = {
  fr: "détection automatique par Steam ou parmi les programmes installés",
  en: "found automatically through Steam or among installed programs",
  "zh-CN": "通过 Steam 或已安装的程序自动检测",
  ru: "определяется автоматически через Steam или среди установленных программ",
  es: "detección automática mediante Steam o entre los programas instalados",
  "pt-BR": "detecção automática pela Steam ou entre os programas instalados",
};

function settingFields(defaults: MortalShell2Settings): SettingField[] {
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
        fr: "Contient les fichiers WorldState, un par emplacement de sauvegarde.",
        en: "Holds the WorldState files, one per save slot.",
        "zh-CN": "包含 WorldState 文件，每个存档位一个。",
        ru: "Содержит файлы WorldState, по одному на ячейку сохранения.",
        es: "Contiene los archivos WorldState, uno por espacio de guardado.",
        "pt-BR": "Contém os arquivos WorldState, um por espaço de salvamento.",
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
        fr: "Contient MortalShell2.exe ; les archives du jeu donnent les dialogues et le nom des personnages, des boss et des lieux.",
        en: "Holds MortalShell2.exe; the game's archives give the dialogues and the names of characters, bosses and places.",
        "zh-CN": "包含 MortalShell2.exe；游戏资源包提供对话以及角色、首领和地点的名称。",
        ru: "Содержит MortalShell2.exe; из архивов игры берутся диалоги и имена персонажей, боссов и названия мест.",
        es: "Contiene MortalShell2.exe; los archivos del juego dan los diálogos y los nombres de personajes, jefes y lugares.",
        "pt-BR": "Contém MortalShell2.exe; os arquivos do jogo dão os diálogos e os nomes de personagens, chefes e lugares.",
      },
      defaultValue: defaults.gameDir,
      defaultDescription: FOUND_AUTOMATICALLY,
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
        fr: "Un sous-dossier par partie y garde chaque état de la sauvegarde, avant que le jeu ne le remplace.",
        en: "Each game gets a subfolder there that keeps every state of the save before the game replaces it.",
        "zh-CN": "每个存档在此有一个子文件夹，在游戏覆盖之前保存存档的每个状态。",
        ru: "Для каждой игры здесь создаётся подпапка, где хранится каждое состояние сохранения, пока игра его не перезаписала.",
        es: "Cada partida tiene allí una subcarpeta que guarda cada estado de la partida guardada antes de que el juego lo reemplace.",
        "pt-BR": "Cada jogo tem ali uma subpasta que guarda cada estado do jogo salvo antes que o jogo o substitua.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

const backupName = (found: FoundSave) => `${savedAtSec(found)}-WorldState_${found.slot}.sav`;

type SaveState = Pick<FoundSave, "cycle" | "savedAtMs">;
const isSameState = (a: SaveState, b: SaveState) => a.cycle === b.cycle && a.savedAtMs === b.savedAtMs;

/** The file could not be read, which says nothing of what it holds: the next try may work. */
class FileNotReadError extends Error {}

async function readFile(io: Io, path: string): Promise<Uint8Array> {
  try {
    return await io.readBytes(path);
  } catch (error) {
    throw new FileNotReadError(error instanceof Error ? error.message : String(error));
  }
}

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** `overrides` come from the user's config; `uiLanguage` names the parties. */
export function createMortalShell2Module(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
  uiLanguage: Language = FALLBACK_LANGUAGE,
): GameModule {
  const defaults = defaultMortalShell2Settings(paths);
  const settings: MortalShell2Settings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };

  /** The setting, else Steam, else the uninstall list, else where Windows saw the game run. */
  async function gameDir(io: Io): Promise<string | null> {
    if (settings.gameDir) return settings.gameDir;
    const fromSteam = await findSteamGame(io, STEAM_FOLDER, PAKS_DIR);
    if (fromSteam) return fromSteam;
    const registry = await io.readGameRegistry?.().catch(() => null);
    const candidates = [
      ...(registry?.installedPrograms ?? []).map((p) => p.path),
      ...(registry?.recognizedExes ?? []).map((exe) => RECOGNIZED_EXE.exec(exe)?.[1] ?? ""),
    ];
    for (const dir of candidates) if (dir && (await io.exists(joinPath(dir, ...PAKS_DIR)))) return dir;
    return null;
  }

  // A file is read once per app run, and again when it changes.
  const parsed = new Map<string, Promise<MortalShellSave>>();
  /** Without `save`, with a warning, for a file that cannot be read. */
  async function parse(io: Io, path: string, { mtimeMs, size }: DirEntry): Promise<Pick<FoundSave, "save" | "isWaiting">> {
    const key = `${path}|${mtimeMs}|${size}`;
    let save = parsed.get(key);
    if (!save) {
      save = readFile(io, path).then(readSave);
      save.catch(() => parsed.delete(key));
      parsed.set(key, save);
    }
    try {
      return { save: await save };
    } catch (error) {
      warn("saves", "Mortal Shell II save not read", error, path);
      return { isWaiting: error instanceof FileNotReadError };
    }
  }

  /** What was read of a file written since: its date and size may not tell. */
  function forget(path: string): void {
    const start = `${path}|`.toLowerCase();
    for (const key of parsed.keys()) if (key.toLowerCase().startsWith(start)) parsed.delete(key);
  }

  const liveFiles = async (io: Io) => (await listDirSafe(io, settings.saveDir)).filter((e) => !e.isDir && SAVE_FILE.test(e.name));

  async function liveSaves(io: Io): Promise<(FoundSave & { entry: DirEntry })[]> {
    const saves = [];
    for (const entry of await liveFiles(io)) {
      const [, copiedSlot, slot] = SAVE_FILE.exec(entry.name)!;
      const path = joinPath(settings.saveDir, entry.name);
      const { save } = await parse(io, path, entry);
      if (save) saves.push({ slot: Number(copiedSlot ?? slot), cycle: save.cycle, savedAtMs: save.savedAtMs, path, save, entry });
    }
    return saves;
  }

  async function backupDirs(io: Io): Promise<string[]> {
    return (await listDirSafe(io, settings.backupRoot)).filter((e) => e.isDir && BACKUP_DIR.test(e.name)).map((e) => e.name);
  }

  /** The copies; one that cannot be read keeps its place, or its episode would change. */
  async function backedUpSaves(io: Io): Promise<FoundSave[]> {
    const saves: FoundSave[] = [];
    for (const folder of await backupDirs(io)) {
      const [, slot, newGamePlus] = BACKUP_DIR.exec(folder)!;
      const dir = joinPath(settings.backupRoot, folder);
      for (const entry of await io.listDir(dir)) {
        const seconds = BACKUP_FILE.exec(entry.name)?.[1];
        if (!seconds) continue;
        const path = joinPath(dir, entry.name);
        const { save, isWaiting } = await parse(io, path, entry);
        saves.push({
          slot: Number(slot),
          cycle: save?.cycle ?? Number(newGamePlus ?? 0),
          savedAtMs: save?.savedAtMs ?? Number(seconds) * 1000,
          path,
          save,
          isWaiting,
        });
      }
    }
    return saves;
  }

  /** Every run, with its states backed up or still live; the same state may be in several files. */
  async function allParties(io: Io): Promise<Partie[]> {
    const states = new Map<string, FoundSave>();
    for (const found of [...(await backedUpSaves(io)), ...(await liveSaves(io))]) {
      if (!states.get(saveId(found))?.save) states.set(saveId(found), found);
    }
    return partiesOf([...states.values()]);
  }

  // The archives are large: what they say is kept as long as they stay the same (the app may
  // be left open while the game is updated), their texts once per language.
  let archives = "";
  let gameData: Promise<GameData> | undefined;
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  async function forgetOldArchives(io: Io, dir: string): Promise<void> {
    const files = await listDirSafe(io, joinPath(dir, ...PAKS_DIR));
    const found = files.map((f) => `${f.name}|${f.mtimeMs}|${f.size}`).join("\n");
    if (found === archives) return;
    archives = found;
    gameData = undefined;
    textsByLanguage.clear();
  }

  async function readGame(io: Io, language: Language): Promise<{ data: GameData; texts: GameTexts }> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("Mortal Shell II install folder not found");
    await forgetOldArchives(io, dir);
    if (!gameData) {
      const loading = loadGameData(io, dir);
      loading.catch(() => gameData === loading && (gameData = undefined));
      gameData = loading;
    }
    const data = await gameData;
    let texts = textsByLanguage.get(language);
    if (!texts) {
      texts = loadGameTexts(io, dir, data, language);
      texts.catch(() => textsByLanguage.delete(language));
      textsByLanguage.set(language, texts);
    }
    return { data, texts: await texts };
  }

  function summaryOf({ id, slot, game, cycle, saves }: Partie): CharacterSummary {
    const { save, savedAtMs } = saves[saves.length - 1];
    const newGamePlus = cycle > 0 ? ` — New Game+${cycle > 1 ? ` ${cycle}` : ""}` : "";
    return {
      id,
      name: `${SLOT_WORD[uiLanguage]} ${slot + 1}${game > 1 ? ` (${game})` : ""}${newGamePlus}`,
      level: save?.level,
      lastPlayedMs: savedAtMs,
      saveCount: saves.length,
    };
  }

  /** Whether a file holds this state: the game may replace its own at any moment, even while it is copied. */
  async function holds(io: Io, path: string, state: SaveState): Promise<boolean> {
    try {
      return isSameState(readSave(await io.readBytes(path)), state);
    } catch (error) {
      warn("saves", "Mortal Shell II save not read", error, path);
      return false;
    }
  }

  return {
    id: MORTAL_SHELL_2_ID,
    name: "Mortal Shell II",
    tagline: {
      fr: "Les rencontres, les boss et les coquilles de chaque partie",
      en: "Each game's encounters, bosses and shells",
      "zh-CN": "每个存档的相遇、首领与躯壳",
      ru: "Встречи, боссы и оболочки каждой игры",
      es: "Los encuentros, los jefes y los caparazones de cada partida",
      "pt-BR": "Os encontros, os chefes e as cascas de cada jogo",
    },
    coverage: MORTAL_SHELL_2_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: ["MortalShell2.exe", "MortalShell2-Win64-Shipping.exe"],
    steamAppIds: [STEAM_APP_ID],
    installDir: gameDir,

    async detect(io) {
      return (await liveFiles(io)).length > 0 || (await gameDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await backupDirs(io)).map((name) => joinPath(settings.backupRoot, name));
    },

    async listCharacters(io) {
      return (await allParties(io)).map(summaryOf);
    },

    /** Every slot's saves, whatever the partie: a New Game+ starts another one in the same file. */
    async backup(io): Promise<BackupReport> {
      // By what they hold, not by their name: one cut short, or taken as the game was saving, is made again.
      const copies = new Map((await backedUpSaves(io)).map((found) => [found.path, found]));
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      for (const found of await liveSaves(io)) {
        const copy = joinPath(settings.backupRoot, backupFolder(found), backupName(found));
        const known = copies.get(copy);
        const isCopied = known?.save !== undefined && isSameState(known.save, found);
        if (isCopied || now - found.entry.mtimeMs <= SETTLE_MS || !(await holds(io, found.path, found))) {
          skipped++;
          continue;
        }
        try {
          await io.copyFile(found.path, copy);
        } catch (error) {
          // Where there is none yet, the backup folder itself fails: the player must know.
          if (!known) throw error;
          // One in use by another program is left for the next time.
          warn("saves", "Mortal Shell II copy not made again", error, copy);
          skipped++;
          continue;
        } finally {
          forget(copy);
        }
        if (!(await holds(io, copy, found))) {
          skipped++;
          continue;
        }
        copies.set(copy, found);
        copied++;
      }
      return { copied, skipped, backupDir: settings.backupRoot };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const parties = await allParties(io);
      const partie = parties.find((p) => p.id === characterId);
      if (!partie) throw new AppError({ code: "noSaves", characterId });
      const game = await readGame(io, language).catch((error: unknown) => {
        warn("texts", "Mortal Shell II archives not read: no dialogue", error);
        return null;
      });
      const run = readRun(parties, partie);
      const historyBySave = new Map<string, DialogueEntry[]>();
      if (game) for (const [file, tags] of run.storyTags) historyBySave.set(file, dialogueEntries(tags, game.data, game.texts));
      // A dialogue that could not be read may record the tag of another one, whose lines are then in doubt.
      const isInDoubt = (file: string) => !game || run.storyTags.get(file)?.some((tag) => game.data.unreadNames.has(tag));
      const saves = run.infos.map((info): SaveInfo => ({
        ...info,
        location: game ? placeName(run.saves.get(info.file)?.respawnPlace, game.data, game.texts) : undefined,
        ...(isInDoubt(info.file) ? { isDialogueUnreadable: true } : {}),
      }));
      return { character: { ...summaryOf(partie), location: saves[saves.length - 1].location }, saves, historyBySave };
    },

    async readProgress(io, characterId, saveFiles, language) {
      const parties = await allParties(io);
      const partie = parties.find((p) => p.id === characterId);
      if (!partie) return new Map();
      const { data, texts } = await readGame(io, language);
      return progressBySave(readRun(parties, partie), saveFiles, data, texts);
    },
  };
}

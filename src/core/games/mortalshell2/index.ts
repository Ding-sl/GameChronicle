/**
 * Mortal Shell II (2026). One save per slot, overwritten as the player goes, with a few
 * earlier states beside it. It records the story as tags; the game's archives give the
 * dialogues that set them, and the names. A partie is a slot's run: each New Game+ is
 * another one. See docs/mortal-shell-2.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language, type Localized } from "../../language";
import { canonicalChain } from "../../timeline";
import type { BackupReport, CharacterData, CharacterSummary, DialogueEntry, GameModule, ProgressItem, SaveInfo, SettingField } from "../../types";
import { warn } from "../../warnings";
import { findSteamGame } from "../steam";
import { loadGameData, loadGameTexts, PAKS_DIR, type GameData, type GameTexts } from "./gameData";
import { dialogueEntries, NOTHING_CARRIED, placeName, progressItems, type Carried } from "./progress";
import { readSave, type MortalShellSave } from "./saveFile";

export const MORTAL_SHELL_2_ID = "mortal-shell-2";
const STEAM_APP_ID = "2584270";
const STEAM_FOLDER = "Sparta";
const RECOGNIZED_EXE = /^(.+)\\MortalShell2\\Binaries\\Win64\\MortalShell2[^\\]*\.exe$/i;
/** `WorldState_<slot>.sav`, and the game's own copies `WorldState_Backup_<slot>_<n>.sav`. */
const SAVE_FILE = /^WorldState_(?:Backup_(\d+)_\d+|(\d+))\.sav$/i;
/** Backed-up save: `<save time in seconds>-WorldState_<slot>.sav`. */
const BACKUP_FILE = /^(\d+)-WorldState_\d+\.sav$/i;
/** `slot-0`, then `slot-0-ng1` for its first New Game+. */
const PARTIE_ID = /^slot-(\d+)(?:-ng(\d+))?$/;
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

/** A state of a slot, live or backed up. */
interface FoundSave {
  slot: number;
  path: string;
  save: MortalShellSave;
}

/** A slot's run: the first one, or a New Game+. */
interface Partie {
  id: string;
  slot: number;
  cycle: number;
  /** Oldest first. */
  saves: FoundSave[];
}

const partieId = (slot: number, cycle: number) => `slot-${slot}${cycle > 0 ? `-ng${cycle}` : ""}`;
const savedAtSec = (save: MortalShellSave) => Math.floor(save.savedAtMs / 1000);
const saveId = ({ slot, save }: FoundSave) => `${partieId(slot, save.cycle)}_${savedAtSec(save)}`;
const backupName = ({ slot, save }: FoundSave) => `${savedAtSec(save)}-WorldState_${slot}.sav`;

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

const inBoth = (a: string[], b: string[]) => a.filter((item) => b.includes(item));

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
  /** Null, with a warning, for a file that cannot be read. */
  async function parseOrNull(io: Io, path: string, mtimeMs: number): Promise<MortalShellSave | null> {
    const key = `${path}|${mtimeMs}`;
    let save = parsed.get(key);
    if (!save) {
      save = io.readBytes(path).then(readSave);
      save.catch(() => parsed.delete(key));
      parsed.set(key, save);
    }
    try {
      return await save;
    } catch (error) {
      warn("saves", "Mortal Shell II save not read", error, path);
      return null;
    }
  }

  const liveFiles = async (io: Io) => (await listDirSafe(io, settings.saveDir)).filter((e) => !e.isDir && SAVE_FILE.test(e.name));

  async function liveSaves(io: Io): Promise<(FoundSave & { mtimeMs: number })[]> {
    const saves = [];
    for (const { name, mtimeMs } of await liveFiles(io)) {
      const [, copiedSlot, slot] = SAVE_FILE.exec(name)!;
      const path = joinPath(settings.saveDir, name);
      const save = await parseOrNull(io, path, mtimeMs);
      if (save) saves.push({ slot: Number(copiedSlot ?? slot), path, save, mtimeMs });
    }
    return saves;
  }

  async function backupDirs(io: Io): Promise<string[]> {
    return (await listDirSafe(io, settings.backupRoot)).filter((e) => e.isDir && PARTIE_ID.test(e.name)).map((e) => e.name);
  }

  async function backedUpSaves(io: Io): Promise<FoundSave[]> {
    const saves: FoundSave[] = [];
    for (const folder of await backupDirs(io)) {
      const slot = Number(PARTIE_ID.exec(folder)![1]);
      const dir = joinPath(settings.backupRoot, folder);
      for (const { name, mtimeMs } of await io.listDir(dir)) {
        if (!BACKUP_FILE.test(name)) continue;
        const path = joinPath(dir, name);
        const save = await parseOrNull(io, path, mtimeMs);
        if (save) saves.push({ slot, path, save });
      }
    }
    return saves;
  }

  /** Every run, with its states backed up or still live; the same state may be in several files. */
  async function allParties(io: Io): Promise<Partie[]> {
    const states = new Map<string, FoundSave>();
    for (const found of [...(await backedUpSaves(io)), ...(await liveSaves(io))]) {
      if (!states.has(saveId(found))) states.set(saveId(found), found);
    }
    const parties = new Map<string, Partie>();
    for (const found of [...states.values()].sort((a, b) => a.save.savedAtMs - b.save.savedAtMs)) {
      const { slot, save } = found;
      const id = partieId(slot, save.cycle);
      const partie = parties.get(id) ?? { id, slot, cycle: save.cycle, saves: [] };
      partie.saves.push(found);
      parties.set(id, partie);
    }
    return [...parties.values()];
  }

  /** The last state of the run a New Game+ came from, when there is one. */
  function runBefore(parties: Partie[], { slot, cycle }: Partie): MortalShellSave | undefined {
    const [before] = parties.filter((p) => p.slot === slot && p.cycle < cycle).sort((a, b) => b.cycle - a.cycle);
    return before?.saves[before.saves.length - 1].save;
  }

  /** What was there at the end of the run before, and still at the start of this one. */
  function carriedInto(parties: Partie[], partie: Partie): Carried {
    const before = runBefore(parties, partie);
    if (!before) return NOTHING_CARRIED;
    const first = partie.saves[0].save;
    return {
      storyTags: inBoth(first.storyTags, before.storyTags),
      places: inBoth(first.places, before.places),
      cleansedPlaces: inBoth(first.cleansedPlaces, before.cleansedPlaces),
      equipment: inBoth(first.equipment, before.equipment),
      memories: inBoth(first.memories, before.memories),
      deaths: before.deaths,
    };
  }

  // The archives are large: what they say is read once per app run, their texts once per language.
  let gameData: Promise<GameData> | undefined;
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  async function readGame(io: Io, language: Language): Promise<{ data: GameData; texts: GameTexts }> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("Mortal Shell II install folder not found");
    if (!gameData) {
      gameData = loadGameData(io, dir);
      gameData.catch(() => (gameData = undefined));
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

  function summaryOf({ id, slot, cycle, saves }: Partie): CharacterSummary {
    const { save } = saves[saves.length - 1];
    const newGamePlus = cycle > 0 ? ` — New Game+${cycle > 1 ? ` ${cycle}` : ""}` : "";
    return {
      id,
      name: `${SLOT_WORD[uiLanguage]} ${slot + 1}${newGamePlus}`,
      level: save.level,
      lastPlayedMs: save.savedAtMs,
      saveCount: saves.length,
    };
  }

  /**
   * The story tags known at each save. The game takes some back later: those of the saves
   * before it, on the way that leads to the last one, are kept.
   */
  function storyTagsBySave(infos: SaveInfo[], saves: FoundSave[], carried: Carried): Map<string, string[]> {
    const tagsOf = new Map(saves.map((s) => [saveId(s), s.save.storyTags.filter((t) => !carried.storyTags.includes(t))]));
    let known: string[] = [];
    for (const { file } of canonicalChain(infos)) {
      known = [...new Set([...known, ...tagsOf.get(file)!])];
      tagsOf.set(file, known);
    }
    return tagsOf;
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
      const existing = new Set<string>();
      for (const folder of await backupDirs(io)) {
        for (const { name } of await io.listDir(joinPath(settings.backupRoot, folder))) existing.add(`${folder}\\${name}`);
      }
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      for (const found of await liveSaves(io)) {
        const copy = `${partieId(found.slot, found.save.cycle)}\\${backupName(found)}`;
        if (existing.has(copy) || now - found.mtimeMs <= SETTLE_MS) {
          skipped++;
          continue;
        }
        await io.copyFile(found.path, joinPath(settings.backupRoot, copy));
        existing.add(copy);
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
      const playedBefore = runBefore(parties, partie)?.playtimeSec ?? 0;
      // A dialogue that could not be read may record the tag of another one, whose lines are then in doubt.
      const isUnreadable = ({ save }: FoundSave) => !game || save.storyTags.some((tag) => game.data.unreadNames.has(tag));
      const saves = partie.saves.map((found): SaveInfo => ({
        file: saveId(found),
        realTimeMs: found.save.savedAtMs,
        playtimeSec: Math.max(0, found.save.playtimeSec - playedBefore),
        level: found.save.level,
        location: game ? placeName(found.save.respawnPlace, game.data, game.texts) : undefined,
        ...(isUnreadable(found) ? { isDialogueUnreadable: true } : {}),
      }));
      const historyBySave = new Map<string, DialogueEntry[]>();
      if (game) {
        for (const [file, tags] of storyTagsBySave(saves, partie.saves, carriedInto(parties, partie))) {
          historyBySave.set(file, dialogueEntries(tags, game.data, game.texts));
        }
      }
      return { character: { ...summaryOf(partie), location: saves[saves.length - 1].location }, saves, historyBySave };
    },

    async readProgress(io, characterId, saveFiles, language) {
      const progress = new Map<string, ProgressItem[]>();
      const parties = await allParties(io);
      const partie = parties.find((p) => p.id === characterId);
      if (!partie) return progress;
      const { data, texts } = await readGame(io, language);
      const carried = carriedInto(parties, partie);
      const last = partie.saves[partie.saves.length - 1];
      const hasNewGamePlus = parties.some((p) => p.slot === partie.slot && p.cycle > partie.cycle);
      const wanted = new Set(saveFiles);
      for (const found of partie.saves.filter((s) => wanted.has(saveId(s)))) {
        progress.set(saveId(found), progressItems(found.save, carried, hasNewGamePlus && found === last, data, texts));
      }
      return progress;
    },
  };
}

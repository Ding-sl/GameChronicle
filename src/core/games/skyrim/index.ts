import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import type {
  BackupReport,
  CharacterData,
  CharacterSummary,
  Death,
  DialogueEntry,
  GameModule,
  Quest,
  SaveInfo,
  SettingField,
} from "../../types";
import { savesWithoutEss } from "./cleanup";
import { SKYRIM_COVERAGE } from "./coverage";
import { nameDeaths, readDeadActors, withoutKinds } from "./deaths";
import { parseDialogueHistory } from "./dialogueHistory";
import {
  findDataDir,
  GameNames,
  readGameLanguage,
  resolveDialogueNames,
  UNNAMED_PLACE,
  type NameSources,
} from "./names";
import { nameQuests, readRawJournals } from "./quests";
import { HEADER_READ_BYTES, parseSaveHeader, parseSaveName, type SaveName } from "./saveFile";
import { warn } from "../../warnings";
import { readCachedSaves } from "../bethesda/saveCache";
import { copySave } from "../copySave";

export interface SkyrimSettings {
  /** Documents\My Games\Skyrim Special Edition */
  documentsDir: string;
  /** Where each character's saves and histories are copied. */
  backupRoot: string;
  /** The game's Data folder (plugins, for real names); empty means found through Steam. */
  gameDataDir: string;
}

/** Folders the defaults are derived from; never hard-code a machine's own layout. */
export type BasePaths = Pick<Io, "homeDir" | "dataDir">;

export function defaultSkyrimSettings({ homeDir, dataDir }: BasePaths): SkyrimSettings {
  return {
    documentsDir: joinPath(homeDir, "Documents", "My Games", "Skyrim Special Edition"),
    backupRoot: joinPath(dataDir, "backups", "skyrim-se"),
    gameDataDir: "",
  };
}

function settingFields(defaults: SkyrimSettings): SettingField[] {
  return [
    {
      key: "documentsDir",
      label: {
        fr: "Dossier de Skyrim dans Mes documents",
        en: "Skyrim folder in Documents",
        "zh-CN": "“文档”中的 Skyrim 文件夹",
        ru: "Папка Skyrim в «Документах»",
        es: "Carpeta de Skyrim en Documentos",
        "pt-BR": "Pasta do Skyrim em Documentos",
      },
      help: {
        fr: "Contient Saves, ses sous-dossiers de profils et DialogueHistory.",
        en: "Holds Saves, its profile subfolders and DialogueHistory.",
        "zh-CN": "包含 Saves 及其配置文件子文件夹，以及 DialogueHistory。",
        ru: "Содержит Saves с подпапками профилей и DialogueHistory.",
        es: "Contiene Saves, sus subcarpetas de perfiles y DialogueHistory.",
        "pt-BR": "Contém Saves, suas subpastas de perfis e DialogueHistory.",
      },
      defaultValue: defaults.documentsDir,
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
        fr: "Un sous-dossier par personnage y reçoit ses sauvegardes et historiques.",
        en: "Each character gets a subfolder there for its saves and dialogue histories.",
        "zh-CN": "每个角色在此有一个子文件夹，存放其存档和对话记录。",
        ru: "Для каждого персонажа здесь создаётся подпапка с его сохранениями и историями диалогов.",
        es: "Cada personaje tiene allí una subcarpeta con sus partidas guardadas e historiales.",
        "pt-BR": "Cada personagem tem ali uma subpasta com seus jogos salvos e históricos.",
      },
      defaultValue: defaults.backupRoot,
    },
    {
      key: "gameDataDir",
      label: {
        fr: "Dossier Data du jeu",
        en: "Game's Data folder",
        "zh-CN": "游戏的 Data 文件夹",
        ru: "Папка Data игры",
        es: "Carpeta Data del juego",
        "pt-BR": "Pasta Data do jogo",
      },
      help: {
        fr: "Contient Skyrim.esm et les plugins des mods ; il sert à retrouver le nom des personnages et des lieux.",
        en: "Holds Skyrim.esm and the mods' plugins; used to find the names of characters and places.",
        "zh-CN": "包含 Skyrim.esm 和模组插件，用于查找人物和地点的名称。",
        ru: "Содержит Skyrim.esm и плагины модов; по ним определяются имена персонажей и названия мест.",
        es: "Contiene Skyrim.esm y los plugins de los mods; sirve para encontrar los nombres de personajes y lugares.",
        "pt-BR": "Contém o Skyrim.esm e os plugins dos mods; serve para encontrar os nomes de personagens e lugares.",
      },
      defaultValue: "",
      defaultDescription: {
        fr: "détection automatique par Steam",
        en: "found automatically through Steam",
        "zh-CN": "通过 Steam 自动检测",
        ru: "определяется автоматически через Steam",
        es: "detección automática a través de Steam",
        "pt-BR": "detecção automática pela Steam",
      },
    },
  ];
}

const HISTORY_DIRS = ["DialogueHistory", "ConversationHistory"] as const;
const SAVE_EXTENSION = ".ess";
/** The script data SKSE keeps beside a save. The game never deletes it with the save. */
const SCRIPT_EXTENSION = ".skse";
const SAVE_EXTENSIONS = [SAVE_EXTENSION, SCRIPT_EXTENSION];
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;
/** Name the game (and Alternate Perspective) gives a character before it is named. */
const PLACEHOLDER_NAME = "Player";

interface FoundSave {
  name: SaveName;
  /** Absent when only the dialogue history of a rotated-out save remains. */
  essPath?: string;
}

function stripExt(file: string): string {
  return file.replace(/\.[^.]+$/, "");
}

const extensionOf = (file: string) => file.slice(file.lastIndexOf(".")).toLowerCase();

/** Names of the saves whose .ess is among these files, in lower case and without extension. */
const essNames = (files: { name: string }[]): Set<string> =>
  new Set(files.filter((f) => extensionOf(f.name) === SAVE_EXTENSION).map((f) => stripExt(f.name).toLowerCase()));

/** Path of the .ess of each wanted save; none for those the game rotated out before any copy. */
function essPathsOf(saves: Map<string, FoundSave>, files: string[]): Map<string, string> {
  const paths = new Map<string, string>();
  for (const file of files) {
    const path = saves.get(file)?.essPath;
    if (path) paths.set(file, path);
  }
  return paths;
}

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** `overrides` come from the user's config; empty values fall back to the defaults. */
export function createSkyrimModule(paths: BasePaths, overrides: Record<string, string> = {}): GameModule {
  const defaults = defaultSkyrimSettings(paths);
  const settings: SkyrimSettings = {
    documentsDir: overrides.documentsDir?.trim() || defaults.documentsDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
    gameDataDir: overrides.gameDataDir?.trim() || defaults.gameDataDir,
  };
  const savesRoot = joinPath(settings.documentsDir, "Saves");

  /** Saves root plus its profile subfolders (Vortex profile-local saves). */
  async function liveSaveDirs(io: Io): Promise<string[]> {
    const entries = await listDirSafe(io, savesRoot);
    const skip = new Set<string>([...HISTORY_DIRS, "PhotoMode"]);
    return [
      savesRoot,
      ...entries.filter((e) => e.isDir && !skip.has(e.name)).map((e) => joinPath(savesRoot, e.name)),
    ];
  }

  async function backupDirFor(io: Io, characterId: string, name: string): Promise<string> {
    const existing = (await listDirSafe(io, settings.backupRoot)).find(
      (e) => e.isDir && e.name.endsWith(`_${characterId}`),
    );
    const folder = existing?.name ?? `${name.replace(/[<>:"/\\|?*]/g, "")}_${characterId}`;
    return joinPath(settings.backupRoot, folder);
  }

  async function historyDirsFor(io: Io, characterId: string, name: string): Promise<string[]> {
    const backupDir = await backupDirFor(io, characterId, name);
    return [joinPath(backupDir, "DialogueHistory"), joinPath(savesRoot, "DialogueHistory")];
  }

  /**
   * Every save known for a character (or all): .ess files, live then backed up, plus
   * saves the game already rotated out but whose dialogue history file remains.
   */
  async function collectSaves(io: Io, characterId?: string): Promise<Map<string, FoundSave>> {
    const found = new Map<string, FoundSave>();
    const addFrom = async (dir: string, ext: ".ess" | ".json") => {
      for (const e of await listDirSafe(io, dir)) {
        if (e.isDir || !e.name.toLowerCase().endsWith(ext)) continue;
        const name = parseSaveName(stripExt(e.name));
        if (!name || (characterId && name.characterId !== characterId)) continue;
        const known = found.get(name.base);
        if (ext === ".ess" && !known?.essPath) found.set(name.base, { name, essPath: joinPath(dir, e.name) });
        else if (!known) found.set(name.base, { name });
      }
    };
    const backupDirs = (await listDirSafe(io, settings.backupRoot))
      .filter((e) => e.isDir && (!characterId || e.name.endsWith(`_${characterId}`)))
      .map((e) => joinPath(settings.backupRoot, e.name));
    for (const dir of await liveSaveDirs(io)) await addFrom(dir, ".ess");
    for (const dir of backupDirs) await addFrom(joinPath(dir, "saves"), ".ess");
    await addFrom(joinPath(savesRoot, "DialogueHistory"), ".json");
    for (const dir of backupDirs) await addFrom(joinPath(dir, "DialogueHistory"), ".json");
    return found;
  }

  async function readHeader(io: Io, save: FoundSave) {
    if (!save.essPath) return null;
    try {
      return parseSaveHeader(await io.readBytes(save.essPath, HEADER_READ_BYTES));
    } catch (error) {
      warn("saves", "Skyrim save header not read", error, save.essPath);
      return null;
    }
  }

  /**
   * Names speakers and places from the game's data. Optional: without a Data folder, or
   * if anything fails, the transcript keeps what Dialogue History recorded.
   */
  async function addRealNames(io: Io, saves: FoundSave[], entries: DialogueEntry[]): Promise<void> {
    try {
      const sources = await nameSources(io);
      if (!sources) return;
      // The latest save's form table covers every reference recorded before it.
      const savePath = [...saves].reverse().find((s) => s.essPath)?.essPath;
      await resolveDialogueNames(io, { ...sources, savePath }, entries);
    } catch (error) {
      warn("names", "Character and place names not resolved", error);
    }
  }

  /**
   * Names of places known only by their cell EditorID, from the plugins. Optional: an
   * empty map without the game's data or on failure, and the EditorIDs stay.
   */
  async function placeNames(io: Io, editorIds: string[]): Promise<Map<string, string | null>> {
    try {
      const sources = await nameSources(io);
      const names = sources && (await GameNames.open(io, sources));
      if (!names) return new Map();
      const result = await names.placeNames(editorIds);
      await names.save();
      return result;
    } catch (error) {
      warn("names", "Place names not resolved", error);
      return new Map();
    }
  }

  /** The game's Data folder and language; null when the Data folder is not found. */
  async function nameSources(io: Io): Promise<NameSources | null> {
    const dataDir = settings.gameDataDir || (await findDataDir(io));
    if (!dataDir) return null;
    return { dataDir, language: await readGameLanguage(io, settings.documentsDir) };
  }

  /** Null without a history. */
  async function readHistory(io: Io, dirs: string[], base: string): Promise<DialogueEntry[] | "unreadable" | null> {
    for (const dir of dirs) {
      const path = joinPath(dir, `${base}.json`);
      if (!(await io.exists(path))) continue;
      try {
        return parseDialogueHistory(await io.readBytes(path));
      } catch (error) {
        warn("dialogue", "Dialogue history not read", error, path);
        return "unreadable";
      }
    }
    return null;
  }

  const game: GameModule = {
    id: "skyrim-se",
    name: "The Elder Scrolls V: Skyrim",
    tagline: {
      fr: "Édition spéciale · historique de dialogues",
      en: "Special Edition · dialogue history",
      "zh-CN": "特别版 · 对话记录",
      ru: "Special Edition · история диалогов",
      es: "Special Edition · historial de diálogos",
      "pt-BR": "Special Edition · histórico de diálogos",
    },
    coverage: SKYRIM_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDataDir: settings.gameDataDir || (await findDataDir(io)) };
    },
    // Also what SKSE's loader starts.
    processNames: ["SkyrimSE.exe"],
    steamAppIds: ["489830"],

    async installDir(io) {
      // The game folder holds the Data folder.
      const dataDir = settings.gameDataDir || (await findDataDir(io));
      return dataDir ? dataDir.replace(/[\\/]+[^\\/]+[\\/]*$/, "") : null;
    },

    async detect(io) {
      return (await io.exists(savesRoot)) || (await findDataDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await listDirSafe(io, settings.backupRoot))
        .filter((e) => e.isDir && /_[0-9A-F]{8}$/i.test(e.name))
        .map((e) => joinPath(settings.backupRoot, e.name));
    },

    async listCharacters(io) {
      const byCharacter = new Map<string, FoundSave[]>();
      for (const save of (await collectSaves(io)).values()) {
        const list = byCharacter.get(save.name.characterId) ?? [];
        list.push(save);
        byCharacter.set(save.name.characterId, list);
      }
      const characters: CharacterSummary[] = [];
      for (const [id, saves] of byCharacter) {
        const latest = saves.reduce((a, b) => (b.name.realTimeMs > a.name.realTimeMs ? b : a));
        const header = await readHeader(io, latest);
        const name = header?.playerName || latest.name.characterName;
        characters.push({
          id,
          name,
          isProvisional: name === PLACEHOLDER_NAME,
          level: header?.level ?? latest.name.level,
          // No plugin scan here: the list must stay quick.
          location: header?.location === UNNAMED_PLACE ? undefined : header?.location || latest.name.cell,
          lastPlayedMs: latest.name.realTimeMs,
          saveCount: saves.length,
        });
      }
      return characters.sort((a, b) => b.lastPlayedMs - a.lastPlayedMs);
    },

    async backup(io, characterId): Promise<BackupReport> {
      const now = Date.now();
      const sources: { dir: string; sub: string; entry: DirEntry }[] = [];
      let name = characterId;
      for (const dir of await liveSaveDirs(io)) {
        for (const entry of await listDirSafe(io, dir)) {
          if (entry.isDir || !SAVE_EXTENSIONS.includes(extensionOf(entry.name))) continue;
          const parsed = parseSaveName(stripExt(entry.name));
          if (parsed?.characterId !== characterId) continue;
          name = parsed.characterName;
          sources.push({ dir, sub: "saves", entry });
        }
      }
      for (const sub of HISTORY_DIRS) {
        const dir = joinPath(savesRoot, sub);
        for (const entry of await listDirSafe(io, dir)) {
          if (!entry.isDir && parseSaveName(stripExt(entry.name))?.characterId === characterId) {
            sources.push({ dir, sub, entry });
          }
        }
      }

      const backupDir = await backupDirFor(io, characterId, name);
      const existing = new Map<string, number>();
      const copies: DirEntry[] = [];
      for (const sub of ["saves", ...HISTORY_DIRS]) {
        for (const e of await listDirSafe(io, joinPath(backupDir, sub))) {
          existing.set(`${sub}/${e.name}`, e.size);
          if (sub === "saves") copies.push(e);
        }
      }
      const saves = essNames([...sources.map((s) => s.entry), ...copies]);

      let copied = 0;
      let skipped = 0;
      for (const { dir, sub, entry } of sources) {
        // Script data without its save is of no use.
        if (extensionOf(entry.name) === SCRIPT_EXTENSION && !saves.has(stripExt(entry.name).toLowerCase())) continue;
        const isSettled = now - entry.mtimeMs > SETTLE_MS;
        if (existing.get(`${sub}/${entry.name}`) === entry.size || !isSettled) {
          skipped++;
          continue;
        }
        if (await copySave(io, joinPath(dir, entry.name), joinPath(backupDir, sub, entry.name), entry)) copied++;
        else skipped++;
      }
      return { copied, skipped, backupDir };
    },

    async loadCharacter(io, characterId): Promise<CharacterData> {
      const found = [...(await collectSaves(io, characterId)).values()].sort(
        (a, b) => a.name.realTimeMs - b.name.realTimeMs,
      );
      if (found.length === 0) throw new AppError({ code: "noSaves", characterId });
      const historyDirs = await historyDirsFor(io, characterId, found[0].name.characterName);

      const headers = await Promise.all(found.map((save) => readHeader(io, save)));
      // A file name only gives the cell's EditorID. Its display name comes from the header
      // of any save made in that cell ("???" when the place has none), else from the
      // plugins. null: a place without a name, left out of the chronicle.
      const cellNames = new Map<string, string | null>();
      found.forEach((save, i) => {
        const location = headers[i]?.location;
        if (location) cellNames.set(save.name.cell, location === UNNAMED_PLACE ? null : location);
      });
      const unknownCells = [...new Set(found.map((save) => save.name.cell))].filter((cell) => !cellNames.has(cell));
      if (unknownCells.length > 0) {
        for (const [cell, name] of await placeNames(io, unknownCells)) cellNames.set(cell, name);
      }
      const placeOf = (cell: string) => (cellNames.has(cell) ? cellNames.get(cell) ?? undefined : cell);

      const saves: SaveInfo[] = [];
      const historyBySave = new Map<string, DialogueEntry[]>();
      let header = null;
      for (const [i, save] of found.entries()) {
        const saveHeader = headers[i];
        header = saveHeader ?? header;
        const history = await readHistory(io, historyDirs, save.name.base);
        saves.push({
          file: save.name.base,
          realTimeMs: save.name.realTimeMs,
          playtimeSec: saveHeader?.playtimeSec ?? save.name.playtimeSec,
          level: saveHeader?.level ?? save.name.level,
          location: placeOf(save.name.cell),
          ...(history === "unreadable" ? { isDialogueUnreadable: true } : {}),
        });
        if (history && history !== "unreadable") historyBySave.set(save.name.base, history);
      }
      await addRealNames(io, found, [...historyBySave.values()].flat());

      const last = found[found.length - 1];
      return {
        character: {
          id: characterId,
          name: header?.playerName || last.name.characterName,
          level: saves[saves.length - 1].level,
          location: saves[saves.length - 1].location,
          lastPlayedMs: last.name.realTimeMs,
          saveCount: found.length,
        },
        saves,
        historyBySave,
      };
    },

    async readJournals(io, characterId, saveFiles) {
      const journals = new Map<string, Quest[]>();
      const sources = await nameSources(io);
      const names = sources && (await GameNames.open(io, sources));
      if (!names) return journals;
      const essPaths = essPathsOf(await collectSaves(io, characterId), saveFiles);
      const raw = await readRawJournals(io, `skyrim-se-journals-${characterId}.json`, essPaths);
      for (const [file, quests] of raw) journals.set(file, await nameQuests(quests, names));
      await names.save();
      return journals;
    },

    async readDeaths(io, characterId, saveFiles) {
      const deaths = new Map<string, Death[]>();
      const sources = await nameSources(io);
      const names = sources && (await GameNames.open(io, sources));
      if (!names) return deaths;
      const saves = await collectSaves(io, characterId);
      const cacheName = `skyrim-se-deaths-${characterId}.json`;
      const failure = { area: "progress", message: "Deaths not read" } as const;
      const raw = await readCachedSaves(io, cacheName, essPathsOf(saves, saveFiles), readDeadActors, failure);
      for (const [file, dead] of raw) {
        const historyDirs = await historyDirsFor(io, characterId, saves.get(file)!.name.characterName);
        const history = await readHistory(io, historyDirs, file);
        // Without knowing who has spoken, a character would pass for one never met.
        if (history === "unreadable") continue;
        const speakers = new Map<string, string | undefined>();
        for (const { speakerId, speaker } of history ?? []) {
          if (speakerId) speakers.set(speakerId, speaker ?? speakers.get(speakerId));
        }
        deaths.set(file, await nameDeaths(dead, names, speakers));
      }
      await names.save();
      return withoutKinds(deaths);
    },

    async unneededCopies(io, characterId) {
      const sources = await nameSources(io);
      if (!sources || !(await GameNames.open(io, sources))) {
        throw new Error("Skyrim's Data folder not found: quests and deaths cannot be compared");
      }
      const data = await game.loadCharacter(io, characterId);
      const backupDir = await backupDirFor(io, characterId, data.character.name);
      const savesDir = joinPath(backupDir, "saves");
      const copies = (await listDirSafe(io, savesDir)).filter((e) => !e.isDir);
      const live: DirEntry[] = [];
      for (const dir of await liveSaveDirs(io)) live.push(...(await listDirSafe(io, dir)));
      const isLive = essNames(live);
      const isCopied = essNames(copies);
      const histories = new Set((await listDirSafe(io, joinPath(backupDir, "DialogueHistory"))).map((e) => e.name.toLowerCase()));

      // The dialogue history keeps a save in the timeline once its .ess is gone.
      const candidates = new Set<string>();
      for (const [base, save] of await collectSaves(io, characterId)) {
        const name = base.toLowerCase();
        if (!isCopied.has(name) || isLive.has(name) || !histories.has(`${name}.json`)) continue;
        if (data.historyBySave.has(base) && (await readHeader(io, save))) candidates.add(base);
      }
      const removed = new Set([...savesWithoutEss(data.saves, candidates)].map((base) => base.toLowerCase()));
      const isUnneeded = ({ name }: DirEntry) => {
        const base = stripExt(name).toLowerCase();
        if (parseSaveName(stripExt(name))?.characterId !== characterId) return false;
        if (removed.has(base)) return SAVE_EXTENSIONS.includes(extensionOf(name));
        return extensionOf(name) === SCRIPT_EXTENSION && !isCopied.has(base) && !isLive.has(base);
      };
      return { files: copies.filter(isUnneeded).map((e) => joinPath(savesDir, e.name)), liveSavesDir: savesRoot };
    },
  };
  return game;
}

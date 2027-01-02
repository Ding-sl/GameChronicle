/**
 * Mass Effect Legendary Edition: the trilogy as one game. A partie is a Shepard, followed
 * from one game to the next through the imported saves. The saves give the journal, the
 * story's choices and the squad; the games' packages give the missions' texts. See
 * docs/mass-effect.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language, type Localized } from "../../language";
import type { BackupReport, CharacterData, CharacterSummary, GameModule, ProgressItem, Quest, SettingField } from "../../types";
import { findSteamGame } from "../steam";
import { linkCareers, shepardSaves, type Career, type Shepard, type ShepardSave } from "./careers";
import { MASS_EFFECT_COVERAGE } from "./coverage";
import { loadQuestMap, loadTexts, textLanguage, type QuestMap } from "./gameData";
import { placeOf } from "./places";
import { GAME_TITLE, journalOf, progressItems, type GameData } from "./progress";
import { readSave, type GameNumber, type MassEffectSave } from "./saveFile";
import type { TalkTable } from "./talk";
import { warn } from "../../warnings";
import { copySave } from "../copySave";

export const MASS_EFFECT_ID = "mass-effect-legendary-edition";
const GAMES: GameNumber[] = [1, 2, 3];
const LAST_NAME = "Shepard";
const STEAM_APP_ID = "1328670";
const STEAM_FOLDER = "Mass Effect Legendary Edition";
/** In the install folder of every store. */
const INSTALL_PROBE = ["Game", "ME1"];
/** The original Mass Effect 2 and 3 have executables of the same names, straight in `Binaries` or in its `Win32`. */
const RECOGNIZED_EXE = /^(.+)[\\/]Game[\\/]ME[123][\\/]Binaries[\\/]Win64[\\/]MassEffect[123]\.exe$/i;
/** Mass Effect 1: where it exports every Shepard who finished the game, whatever the career. */
const EXPORT_DIR = "Char";
/** Files beside the careers' saves that are not any. */
const NOT_A_CAREER = /^(Char|PROFILE)$/i;
const SAVE_FILE = /\.pcsav$/i;
const PROFILE_FILE = /profile/i;
const CAREER_ID = /^ME([123])-(.+)$/;
/** Backed-up save: `<time of the file in seconds>-<its name>`. */
const BACKUP_FILE = /^(\d+)-(.+\.pcsav)$/i;
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;
/** A Shepard played less than this was only a try. */
const MIN_PLAYTIME_SEC = 15 * 60;

export interface MassEffectSettings {
  /** The games' `Save` folder (ME1, ME2 and ME3 inside). */
  saveDir: string;
  /** Install folder (`Game` inside); empty means found through Steam or Windows. */
  gameDir: string;
  /** Where the saves are copied, one folder per career. */
  backupRoot: string;
}

export function defaultMassEffectSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): MassEffectSettings {
  return {
    saveDir: joinPath(homeDir, "Documents", "BioWare", "Mass Effect Legendary Edition", "Save"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", MASS_EFFECT_ID),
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

function settingFields(defaults: MassEffectSettings): SettingField[] {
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
        fr: "Contient les dossiers ME1, ME2 et ME3.",
        en: "Holds the folders ME1, ME2 and ME3.",
        "zh-CN": "包含 ME1、ME2 和 ME3 文件夹。",
        ru: "Содержит папки ME1, ME2 и ME3.",
        es: "Contiene las carpetas ME1, ME2 y ME3.",
        "pt-BR": "Contém as pastas ME1, ME2 e ME3.",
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
        fr: "Contient le dossier Game ; les fichiers des trois jeux donnent le nom et le texte des missions, ainsi que le nom des lieux.",
        en: "Holds the folder Game; the files of the three games give the names and texts of missions, and the names of places.",
        "zh-CN": "包含 Game 文件夹；三款游戏的文件提供任务名称和文本以及地点名称。",
        ru: "Содержит папку Game; из файлов трёх игр берутся названия и тексты заданий и названия мест.",
        es: "Contiene la carpeta Game; los archivos de los tres juegos dan el nombre y el texto de las misiones, y el nombre de los lugares.",
        "pt-BR": "Contém a pasta Game; os arquivos dos três jogos dão o nome e o texto das missões e o nome dos lugares.",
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
        fr: "Un sous-dossier par carrière y garde chaque sauvegarde, avant que le jeu ne la remplace.",
        en: "Each career gets a subfolder there that keeps every save before the game replaces it.",
        "zh-CN": "每个生涯在此有一个子文件夹，在游戏覆盖之前保存每个存档。",
        ru: "Для каждой карьеры здесь создаётся подпапка, где хранится каждое сохранение, пока игра его не перезаписала.",
        es: "Cada carrera tiene allí una subcarpeta que guarda cada partida guardada antes de que el juego la reemplace.",
        "pt-BR": "Cada carreira tem ali uma subpasta que guarda cada jogo salvo antes que o jogo o substitua.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

/** A save file, live or backed up. */
interface SaveFile {
  /** `ME1-<save folder>`. */
  careerId: string;
  path: string;
  name: string;
  mtimeMs: number;
  size: number;
}

/** The name of a save file's copy; also tells a live file from one already copied. */
const backupName = ({ mtimeMs, name }: SaveFile) => `${Math.floor(mtimeMs / 1000)}-${name}`;

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

const isSave = (entry: DirEntry) => !entry.isDir && SAVE_FILE.test(entry.name) && !PROFILE_FILE.test(entry.name);

/** `overrides` come from the user's config; `uiLanguage` names the places of the list. */
export function createMassEffectModule(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
  uiLanguage: Language = FALLBACK_LANGUAGE,
): GameModule {
  const defaults = defaultMassEffectSettings(paths);
  const settings: MassEffectSettings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };

  /** The setting, else Steam, else the uninstall list, else where Windows saw the game run. */
  async function gameDir(io: Io): Promise<string | null> {
    if (settings.gameDir) return settings.gameDir;
    const fromSteam = await findSteamGame(io, STEAM_FOLDER, INSTALL_PROBE);
    if (fromSteam) return fromSteam;
    const registry = await io.readGameRegistry?.().catch(() => null);
    const candidates = [
      ...(registry?.installedPrograms ?? []).map((p) => p.path),
      ...(registry?.recognizedExes ?? []).map((exe) => RECOGNIZED_EXE.exec(exe)?.[1] ?? ""),
    ];
    for (const dir of candidates) if (dir && (await io.exists(joinPath(dir, ...INSTALL_PROBE)))) return dir;
    return null;
  }

  // A save file is read once per app run.
  const parsed = new Map<string, Promise<MassEffectSave>>();
  function parse(io: Io, file: SaveFile): Promise<MassEffectSave> {
    const key = `${file.path}|${file.mtimeMs}|${file.size}`;
    let save = parsed.get(key);
    if (!save) {
      save = io.readBytes(file.path).then(readSave);
      save.catch(() => parsed.delete(key));
      parsed.set(key, save);
    }
    return save;
  }

  /** Null, with a warning, for a file that cannot be read. */
  async function parseOrNull(io: Io, file: SaveFile): Promise<MassEffectSave | null> {
    try {
      return await parse(io, file);
    } catch (error) {
      warn("saves", "Mass Effect save not read", error, file.path);
      return null;
    }
  }

  async function backedUpFiles(io: Io): Promise<SaveFile[]> {
    const files: SaveFile[] = [];
    for (const folder of await listDirSafe(io, settings.backupRoot)) {
      if (!folder.isDir || !CAREER_ID.test(folder.name)) continue;
      const dir = joinPath(settings.backupRoot, folder.name);
      for (const entry of await io.listDir(dir)) {
        const match = BACKUP_FILE.exec(entry.name);
        if (!match) continue;
        files.push({
          careerId: folder.name,
          path: joinPath(dir, entry.name),
          name: match[2],
          mtimeMs: Number(match[1]) * 1000,
          size: entry.size,
        });
      }
    }
    return files;
  }

  async function liveFiles(io: Io, backedUp: SaveFile[]): Promise<SaveFile[]> {
    const files: SaveFile[] = [];
    for (const game of GAMES) {
      const root = joinPath(settings.saveDir, `ME${game}`);
      for (const folder of await listDirSafe(io, root)) {
        if (!folder.isDir || NOT_A_CAREER.test(folder.name)) continue;
        const dir = joinPath(root, folder.name);
        for (const { name, mtimeMs, size } of (await io.listDir(dir)).filter(isSave)) {
          files.push({ careerId: `ME${game}-${folder.name}`, path: joinPath(dir, name), name, mtimeMs, size });
        }
      }
    }
    // The export of a Shepard who finished Mass Effect 1 belongs to the career it names,
    // when that one is known: a save's content never makes up a path.
    const careers = new Map([...backedUp, ...files].map((f) => [f.careerId.toLowerCase(), f.careerId]));
    const exportDir = joinPath(settings.saveDir, "ME1", EXPORT_DIR);
    for (const { name, mtimeMs, size } of (await listDirSafe(io, exportDir)).filter(isSave)) {
      const file = { careerId: "", path: joinPath(exportDir, name), name, mtimeMs, size };
      const save = await parseOrNull(io, file);
      const careerId = careers.get(`me1-${save?.careerId ?? ""}`.toLowerCase());
      if (careerId) files.push({ ...file, careerId });
    }
    return files;
  }

  /** Every save file, live or only backed up. */
  async function allFiles(io: Io): Promise<SaveFile[]> {
    const backedUp = await backedUpFiles(io);
    const files = new Map<string, SaveFile>();
    for (const file of [...backedUp, ...(await liveFiles(io, backedUp))]) {
      const key = `${file.careerId}\\${backupName(file)}`;
      if (!files.has(key)) files.set(key, file);
    }
    return [...files.values()];
  }

  async function shepards(io: Io): Promise<Shepard[]> {
    const careers = new Map<string, Career>();
    const files = await allFiles(io);
    const saves = await Promise.all(files.map((file) => parseOrNull(io, file)));
    saves.forEach((save, i) => {
      const id = files[i].careerId;
      const game = Number(CAREER_ID.exec(id)?.[1]) as GameNumber;
      if (!save || save.game !== game) return;
      const career = careers.get(id) ?? { id, game, saves: [] };
      career.saves.push(save);
      careers.set(id, career);
    });
    for (const career of careers.values()) career.saves.sort((a, b) => a.realTimeMs - b.realTimeMs);
    return linkCareers([...careers.values()]);
  }

  // The packages are large: what they say is read once per app run.
  const questMaps = new Map<GameNumber, Promise<QuestMap>>();
  const talkTables = new Map<string, Promise<TalkTable>>();

  function once<K, V>(cache: Map<K, Promise<V>>, key: K, load: () => Promise<V>): Promise<V> {
    let value = cache.get(key);
    if (!value) {
      value = load();
      value.catch(() => cache.delete(key));
      cache.set(key, value);
    }
    return value;
  }

  async function installDir(io: Io): Promise<string> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("Mass Effect Legendary Edition install folder not found");
    return dir;
  }

  const textsFor = (io: Io, { game, isFemale }: MassEffectSave, language: Language): Promise<TalkTable> =>
    once(talkTables, `${game}|${language}|${isFemale}`, async () =>
      loadTexts(io, await installDir(io), game, language, isFemale),
    );

  async function gameData(io: Io, save: MassEffectSave, language: Language): Promise<GameData> {
    const quests = await once(questMaps, save.game, async () => loadQuestMap(io, await installDir(io), save.game));
    return { quests, texts: await textsFor(io, save, language) };
  }

  /** `Mass Effect 2 · Omega`; undefined for a place without a name. */
  async function locationOf(io: Io, save: MassEffectSave, language: Language): Promise<string | undefined> {
    const place = placeOf(save.game, save.map);
    if (!place) return undefined;
    // Without the game's texts, the English names do.
    const texts = await textsFor(io, save, language).catch(() => undefined);
    return `${GAME_TITLE[save.game]} · ${(place.text && texts?.(place.text)) || place.name}`;
  }

  async function summaryOf(
    io: Io,
    shepard: Shepard,
    saves: ShepardSave[],
    language: Language,
  ): Promise<CharacterSummary> {
    const { save, playtimeSec } = saves[saves.length - 1];
    return {
      id: shepard.id,
      name: `${save.firstName} ${LAST_NAME}`,
      level: save.level,
      location: await locationOf(io, save, language),
      lastPlayedMs: save.realTimeMs,
      saveCount: saves.length,
      isProvisional: playtimeSec < MIN_PLAYTIME_SEC,
    };
  }

  async function savesOf(io: Io, characterId: string): Promise<{ shepard: Shepard; saves: ShepardSave[] } | null> {
    const shepard = (await shepards(io)).find((s) => s.id === characterId);
    return shepard ? { shepard, saves: shepardSaves(shepard) } : null;
  }

  /**
   * Calls `read` on each of the wanted saves with its game's data; those of a game that
   * cannot be read are left out, with a warning.
   */
  async function readEach<T>(
    io: Io,
    saves: ShepardSave[],
    language: Language,
    read: (save: MassEffectSave, data: GameData) => T,
  ): Promise<Map<string, T>> {
    const results = new Map<string, T>();
    const unreadable = new Set<GameNumber>();
    for (const { id, save } of saves) {
      if (unreadable.has(save.game)) continue;
      try {
        results.set(id, read(save, await gameData(io, save, language)));
      } catch (error) {
        unreadable.add(save.game);
        warn("progress", `Mass Effect ${save.game}: missions not read`, error);
      }
    }
    return results;
  }

  return {
    id: MASS_EFFECT_ID,
    name: "Mass Effect Legendary Edition",
    tagline: {
      fr: "Shepard, d'un jeu à l'autre : missions, choix et équipage",
      en: "Shepard, from one game to the next: missions, choices and squad",
      "zh-CN": "薛帕德跨越三部曲的旅程：任务、抉择与队友",
      ru: "Шепард от игры к игре: задания, решения и отряд",
      es: "Shepard, de un juego al siguiente: misiones, decisiones y escuadrón",
      "pt-BR": "Shepard, de um jogo ao outro: missões, escolhas e esquadrão",
    },
    coverage: MASS_EFFECT_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: ["MassEffect1.exe", "MassEffect2.exe", "MassEffect3.exe"],
    async isOwnExe(_io, path) {
      return RECOGNIZED_EXE.test(path);
    },
    steamAppIds: [STEAM_APP_ID],
    installDir: gameDir,

    async detect(io) {
      return (await liveFiles(io, [])).length > 0 || (await gameDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await listDirSafe(io, settings.backupRoot))
        .filter((e) => e.isDir && CAREER_ID.test(e.name))
        .map((e) => joinPath(settings.backupRoot, e.name));
    },

    async listCharacters(io) {
      const summaries: CharacterSummary[] = [];
      for (const shepard of await shepards(io)) {
        summaries.push(await summaryOf(io, shepard, shepardSaves(shepard), uiLanguage));
      }
      return summaries;
    },

    /** Every career's saves: a Shepard's own go on in another career later. */
    async backup(io): Promise<BackupReport> {
      const backedUp = await backedUpFiles(io);
      const existing = new Map(backedUp.map((f) => [`${f.careerId}\\${backupName(f)}`, f.size]));
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      for (const file of await liveFiles(io, backedUp)) {
        const copy = `${file.careerId}\\${backupName(file)}`;
        const isMissing = existing.get(copy) !== file.size && now - file.mtimeMs > SETTLE_MS;
        if (isMissing && (await copySave(io, file.path, joinPath(settings.backupRoot, copy), file))) copied++;
        else skipped++;
      }
      return { copied, skipped, backupDir: settings.backupRoot };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const found = await savesOf(io, characterId);
      if (!found) throw new AppError({ code: "noSaves", characterId });
      const { shepard, saves } = found;
      return {
        character: await summaryOf(io, shepard, saves, language),
        saves: await Promise.all(
          saves.map(async ({ id, save, playtimeSec }) => ({
            file: id,
            realTimeMs: save.realTimeMs,
            playtimeSec,
            level: save.level,
            location: await locationOf(io, save, language),
          })),
        ),
        historyBySave: new Map(),
      };
    },

    async readJournals(io, characterId, saveFiles, language): Promise<Map<string, Quest[]>> {
      const saves = (await savesOf(io, characterId))?.saves ?? [];
      const wanted = new Set(saveFiles);
      const inLanguage = textLanguage(language);
      return readEach(io, saves.filter((s) => wanted.has(s.id)), language, (save, data) =>
        journalOf(save, data).map((quest) => ({ ...quest, language: inLanguage })),
      );
    },

    async readProgress(io, characterId, saveFiles, language): Promise<Map<string, ProgressItem[]>> {
      const saves = (await savesOf(io, characterId))?.saves ?? [];
      const wanted = new Set(saveFiles);
      // The last save of each game counts in the next ones: nothing is lost when a game is
      // finished and the next one begun in the same session.
      const lastOfGame = new Map(saves.map((s) => [s.save.game, s]));
      const needed = saves.filter((s) => wanted.has(s.id) || lastOfGame.get(s.save.game) === s);
      const own = await readEach(io, needed, language, progressItems);
      const progress = new Map<string, ProgressItem[]>();
      for (const { id, save } of saves) {
        const items = own.get(id);
        if (!wanted.has(id) || !items) continue;
        const before = GAMES.filter((game) => game < save.game).flatMap((game) => {
          const last = lastOfGame.get(game);
          return (last && own.get(last.id)) ?? [];
        });
        progress.set(id, [...before, ...items]);
      }
      return progress;
    },
  };
}

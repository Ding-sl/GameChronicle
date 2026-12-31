/**
 * Star Wars Galactic Racer (2026). One profile save, overwritten as the player goes: the
 * conversations played, the act reached, the runs and the planets raced on. The game's
 * archives give the dialogue lines and names. One partie, Shade. See
 * docs/galactic-racer.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language, type Localized } from "../../language";
import { MIN_EPISODE_PLAYTIME_SEC } from "../../timeline";
import type { BackupReport, CharacterData, DialogueEntry, GameModule, ProgressItem, SaveInfo, SettingField } from "../../types";
import { GALACTIC_RACER_COVERAGE } from "./coverage";
import { dialogueEntries, HERO, progressItems } from "./progress";
import { readProfile, type Profile } from "./saveFile";
import { loadGameTexts, type GameTexts } from "./texts";
import { warn } from "../../warnings";
import { copySave } from "../copySave";

export const GALACTIC_RACER_ID = "star-wars-galactic-racer";
const CHARACTER_ID = "shade";
const LAUNCHER_EXE = "SWGR.exe";
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;
const PROFILE_FILE = /^GriffinSave\.\d+\.sav$/i;
const RUN_FILE = /^GriffinRun\.\d+\.\d+\.sav$/i;
/** Backed-up profile: `<save time in seconds>-GriffinSave.<n>.sav`. */
const BACKUP_PROFILE = /^(\d+)-(GriffinSave\.\d+\.sav)$/i;
/**
 * The profile records no playtime: each step of progress (a conversation, an event
 * started, a run ended) counts as this much in-game clock, so that one step is enough for
 * an episode and a profile that went back (another account, a reset) drops out.
 */
const CLOCK_SEC_PER_STEP = MIN_EPISODE_PLAYTIME_SEC;

export interface GalacticRacerSettings {
  /** The game's `SaveGames` folder (one folder per account inside); empty means the default. */
  saveDir: string;
  /** The game's install folder (archives, for the texts); empty means found among installed programs. */
  gameDir: string;
  /** Where the saves are copied. */
  backupRoot: string;
}

export function defaultGalacticRacerSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): GalacticRacerSettings {
  return {
    saveDir: joinPath(homeDir, "AppData", "Local", "StarWarsGalacticRacer", "Saved", "SaveGames"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", GALACTIC_RACER_ID),
  };
}

const FOUND_AMONG_PROGRAMS: Localized = {
  fr: "détection automatique parmi les programmes installés",
  en: "found automatically among installed programs",
  "zh-CN": "在已安装的程序中自动检测",
  ru: "определяется автоматически среди установленных программ",
  es: "detección automática entre los programas instalados",
  "pt-BR": "detecção automática entre os programas instalados",
};

function settingFields(defaults: GalacticRacerSettings): SettingField[] {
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
        fr: "Contient un dossier par compte, avec le fichier GriffinSave du profil.",
        en: "Holds one folder per account, with the profile's GriffinSave file.",
        "zh-CN": "每个账户一个文件夹，其中有档案的 GriffinSave 文件。",
        ru: "Содержит по папке на учётную запись с файлом профиля GriffinSave.",
        es: "Contiene una carpeta por cuenta, con el archivo GriffinSave del perfil.",
        "pt-BR": "Contém uma pasta por conta, com o arquivo GriffinSave do perfil.",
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
        fr: "Contient SWGR.exe ; les archives du jeu donnent les répliques des conversations et le nom des personnages et des planètes.",
        en: "Holds SWGR.exe; the game's archives give the lines of the conversations and the names of characters and planets.",
        "zh-CN": "包含 SWGR.exe；游戏资源包提供对话台词以及角色和星球的名称。",
        ru: "Содержит SWGR.exe; из архивов игры берутся реплики разговоров и имена персонажей и планет.",
        es: "Contiene SWGR.exe; los archivos del juego dan las réplicas de las conversaciones y los nombres de personajes y planetas.",
        "pt-BR": "Contém SWGR.exe; os arquivos do jogo dão as falas das conversas e os nomes de personagens e planetas.",
      },
      defaultValue: defaults.gameDir,
      defaultDescription: FOUND_AMONG_PROGRAMS,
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
        fr: "Chaque état du profil y est gardé, avant que le jeu ne le remplace.",
        en: "Every state of the profile is kept there before the game replaces it.",
        "zh-CN": "档案的每个状态都会在游戏覆盖之前保存在此。",
        ru: "Здесь хранится каждое состояние профиля, пока игра его не перезаписала.",
        es: "Cada estado del perfil se conserva allí antes de que el juego lo reemplace.",
        "pt-BR": "Cada estado do perfil é guardado ali antes que o jogo o substitua.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

/** One state of the profile, live or backed up. */
interface FoundSave {
  /** `griffin_<save time in seconds>`. */
  id: string;
  profilePath: string;
  /** The run in progress beside it, when there is one (copied, not read). */
  runPath?: string;
  realTimeMs: number;
}

const saveId = (seconds: number) => `griffin_${seconds}`;

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** `overrides` come from the user's config. */
export function createGalacticRacerModule(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
): GameModule {
  const defaults = defaultGalacticRacerSettings(paths);
  const settings: GalacticRacerSettings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };
  const backupDir = joinPath(settings.backupRoot, CHARACTER_ID);

  /** The setting, else a program of Windows' uninstall list whose folder holds the game. */
  async function gameDir(io: Io): Promise<string | null> {
    if (settings.gameDir) return settings.gameDir;
    const programs = (await io.readGameRegistry?.().catch(() => null))?.installedPrograms ?? [];
    for (const program of programs) {
      if (program.path && (await io.exists(joinPath(program.path, LAUNCHER_EXE)))) return program.path;
    }
    return null;
  }

  /** Folders holding a profile: the save folder itself, or its account folders. */
  async function profileDirs(io: Io): Promise<{ dir: string; entries: DirEntry[] }[]> {
    const entries = await listDirSafe(io, settings.saveDir);
    if (entries.some((e) => !e.isDir && PROFILE_FILE.test(e.name))) return [{ dir: settings.saveDir, entries }];
    const found = [];
    for (const account of entries.filter((e) => e.isDir)) {
      const dir = joinPath(settings.saveDir, account.name);
      const files = await listDirSafe(io, dir);
      if (files.some((e) => !e.isDir && PROFILE_FILE.test(e.name))) found.push({ dir, entries: files });
    }
    return found;
  }

  /** The newest profile of each folder, with its files. */
  async function liveSaves(io: Io): Promise<(FoundSave & { profile: DirEntry; run?: DirEntry })[]> {
    const saves = [];
    for (const { dir, entries } of await profileDirs(io)) {
      const newest = (pattern: RegExp) =>
        entries.filter((e) => !e.isDir && pattern.test(e.name)).sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
      const profile = newest(PROFILE_FILE);
      const run = newest(RUN_FILE);
      if (!profile) continue;
      saves.push({
        id: saveId(Math.floor(profile.mtimeMs / 1000)),
        profilePath: joinPath(dir, profile.name),
        runPath: run && joinPath(dir, run.name),
        realTimeMs: profile.mtimeMs,
        profile,
        run,
      });
    }
    return saves;
  }

  async function backedUpSaves(io: Io): Promise<FoundSave[]> {
    const saves: FoundSave[] = [];
    for (const entry of await listDirSafe(io, backupDir)) {
      const match = BACKUP_PROFILE.exec(entry.name);
      if (!match) continue;
      const seconds = Number(match[1]);
      saves.push({ id: saveId(seconds), profilePath: joinPath(backupDir, entry.name), realTimeMs: seconds * 1000 });
    }
    return saves;
  }

  /** Every state of the profile, backed up or still live, oldest first. */
  async function allSaves(io: Io): Promise<FoundSave[]> {
    const found = new Map<string, FoundSave>();
    for (const save of await backedUpSaves(io)) found.set(save.id, save);
    for (const save of await liveSaves(io)) if (!found.has(save.id)) found.set(save.id, save);
    return [...found.values()].sort((a, b) => a.realTimeMs - b.realTimeMs);
  }

  // A profile is read once per app run.
  const profiles = new Map<string, Promise<Profile>>();
  function profileOf(io: Io, save: FoundSave): Promise<Profile> {
    let profile = profiles.get(save.id);
    if (!profile) {
      profile = io.readBytes(save.profilePath).then(readProfile);
      profile.catch(() => profiles.delete(save.id));
      profiles.set(save.id, profile);
    }
    return profile;
  }

  // The archives are large: their texts are read once per language.
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  async function gameTexts(io: Io, language: Language): Promise<GameTexts> {
    let texts = textsByLanguage.get(language);
    if (!texts) {
      texts = gameDir(io).then((dir) => {
        if (!dir) throw new Error("Star Wars Galactic Racer install folder not found");
        return loadGameTexts(io, dir, language);
      });
      texts.catch(() => textsByLanguage.delete(language));
      textsByLanguage.set(language, texts);
    }
    return texts;
  }

  /** Readable saves with their profile; the others are left out with a warning. */
  async function readSaves(io: Io, saves: FoundSave[]): Promise<{ save: FoundSave; profile: Profile }[]> {
    const read = [];
    for (const save of saves) {
      try {
        read.push({ save, profile: await profileOf(io, save) });
      } catch (error) {
        warn("saves", "Galactic Racer profile not read", error, save.profilePath);
      }
    }
    return read;
  }

  const progressSteps = (profile: Profile) =>
    profile.conversations.length +
    profile.runsFinished +
    profile.runsFailed +
    profile.planets.reduce((sum, p) => sum + p.eventsStarted, 0);

  return {
    id: GALACTIC_RACER_ID,
    name: "Star Wars Galactic Racer",
    tagline: {
      fr: "Les courses, les actes et les conversations de Shade",
      en: "Shade's races, acts and conversations",
      "zh-CN": "Shade 的比赛、章节与对话",
      ru: "Гонки, акты и разговоры Шейда",
      es: "Las carreras, los actos y las conversaciones de Shade",
      "pt-BR": "As corridas, os atos e as conversas de Shade",
    },
    coverage: GALACTIC_RACER_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: [LAUNCHER_EXE, "SWGR-Win64-Shipping.exe"],
    installDir: gameDir,

    async detect(io) {
      return (await profileDirs(io)).length > 0 || (await gameDir(io)) !== null;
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
      let copied = 0;
      let skipped = 0;
      for (const { id, profile, run, profilePath, runPath } of await liveSaves(io)) {
        const copyName = (file: DirEntry) => `${id.replace(/^griffin_/, "")}-${file.name}`;
        const copyRun = async () => !run || !runPath || (await copySave(io, runPath, joinPath(backupDir, copyName(run)), run));
        // The profile last: a state counts as backed up once its profile is there, whole.
        const isCopied = existing.get(copyName(profile)) === profile.size;
        const isSettled = now - Math.max(profile.mtimeMs, run?.mtimeMs ?? 0) > SETTLE_MS;
        const isMade =
          !isCopied && isSettled && (await copyRun()) && (await copySave(io, profilePath, joinPath(backupDir, copyName(profile)), profile));
        const files = run ? 2 : 1;
        if (isMade) copied += files;
        else skipped += files;
      }
      return { copied, skipped, backupDir };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const all = await allSaves(io);
      if (characterId !== CHARACTER_ID || all.length === 0) throw new AppError({ code: "noSaves", characterId });
      const read = await readSaves(io, all);
      let texts: GameTexts | null = null;
      try {
        texts = await gameTexts(io, language);
      } catch (error) {
        warn("texts", "Galactic Racer texts not read: no dialogue", error);
      }
      const saves: SaveInfo[] = [];
      const historyBySave = new Map<string, DialogueEntry[]>();
      for (const { save, profile } of read) {
        saves.push({
          file: save.id,
          realTimeMs: save.realTimeMs,
          gameClockSec: progressSteps(profile) * CLOCK_SEC_PER_STEP,
          ...(texts ? {} : { isDialogueUnreadable: true }),
        });
        if (texts) historyBySave.set(save.id, dialogueEntries(profile.conversations, texts));
      }
      return {
        character: { id: CHARACTER_ID, name: HERO, lastPlayedMs: all[all.length - 1].realTimeMs, saveCount: all.length },
        saves,
        historyBySave,
      };
    },

    async readProgress(io, characterId, saveFiles, language) {
      const progress = new Map<string, ProgressItem[]>();
      if (characterId !== CHARACTER_ID) return progress;
      const wanted = new Set(saveFiles);
      const read = await readSaves(io, (await allSaves(io)).filter((s) => wanted.has(s.id)));
      if (read.length === 0) return progress;
      const texts = await gameTexts(io, language);
      for (const { save, profile } of read) progress.set(save.id, progressItems(profile, texts));
      return progress;
    },
  };
}

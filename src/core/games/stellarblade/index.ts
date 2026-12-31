/**
 * Stellar Blade (2025). One save, overwritten as the player goes. It dates every quest and
 * lists the scenes played; the game's archives give what is said in them, and the names. A
 * partie is a run: each New Game+ is another one. See docs/stellar-blade.md.
 */
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import { FALLBACK_LANGUAGE, type Language } from "../../language";
import type { BackupReport, CharacterData, CharacterSummary, GameModule, ProgressItem, Quest, SaveInfo } from "../../types";
import { warn } from "../../warnings";
import { findSteamGame } from "../steam";
import { STELLAR_BLADE_COVERAGE } from "./coverage";
import { runId, runsOf, type Run, type RunPoint } from "./runs";
import { readSave, type StellarBladeSave } from "./saveFile";
import { loadScenes, type Scenes } from "./scenes";
import { defaultStellarBladeSettings, settingFields, STELLAR_BLADE_ID, type StellarBladeSettings } from "./settings";
import { campName, dialogueEntries, isStoryScene, journalOf, progressItems } from "./story";
import { loadGameTexts, PAKS_DIR, type GameTexts } from "./texts";

export { STELLAR_BLADE_ID } from "./settings";
const STEAM_APP_ID = "3489700";
const STEAM_FOLDER = "StellarBlade";
const RECOGNIZED_EXE = /^(.+)\\SB\\Binaries\\Win64\\SB[^\\]*\.exe$/i;
const HERO = "EVE";
/** The save, and the state before it that the game keeps in `Backup`. */
const SAVE_FILE = /^StellarBladeSave\d+(?:_Old)?\.sav$/i;
const GAME_BACKUP_DIR = "Backup";
/** Backed-up save: `<save time in seconds>-StellarBladeSave.sav`. */
const BACKUP_FILE = /^\d+-StellarBladeSave\.sav$/i;
const RUN_DIR = /^run-\d+$/;
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;

interface SaveFile {
  path: string;
  mtimeMs: number;
  size: number;
}
interface FoundSave extends SaveFile {
  save: StellarBladeSave;
}
/** A copy, in the folder of its run. */
interface CopiedFile extends SaveFile {
  runId: string;
}
interface UnreadCopy {
  copy: CopiedFile;
  detail: string;
}

const isSameState = (a: StellarBladeSave, b: StellarBladeSave) => a.run === b.run && a.savedAtMs === b.savedAtMs;

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** `overrides` come from the user's config. */
export function createStellarBladeModule(paths: Pick<Io, "dataDir" | "homeDir">, overrides: Record<string, string> = {}): GameModule {
  const defaults = defaultStellarBladeSettings(paths);
  const settings: StellarBladeSettings = {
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
  const parsed = new Map<string, Promise<StellarBladeSave>>();
  /** The saves of these files; one that cannot be read is left out, with a warning. */
  async function readSaves<T extends SaveFile>(io: Io, files: T[], onUnread?: (file: T, detail: string) => void): Promise<FoundSave[]> {
    const saves: FoundSave[] = [];
    for (const file of files) {
      const { path, mtimeMs, size } = file;
      const key = `${path}|${mtimeMs}|${size}`;
      let save = parsed.get(key);
      if (!save) {
        save = io.readBytes(path).then(readSave);
        save.catch(() => parsed.delete(key));
        parsed.set(key, save);
      }
      try {
        saves.push({ ...file, save: await save });
      } catch (error) {
        onUnread?.(file, error instanceof Error ? error.message : String(error));
        warn("saves", "Stellar Blade save not read", error, path);
      }
    }
    return saves;
  }

  /** What was read of a file written since: its date and size may not tell. */
  function forget(path: string): void {
    const start = `${path}|`.toLowerCase();
    for (const key of parsed.keys()) if (key.toLowerCase().startsWith(start)) parsed.delete(key);
  }

  /** In the save folder itself, or in its account folders, with the game's own copies. */
  async function liveFiles(io: Io): Promise<SaveFile[]> {
    const accounts = (await listDirSafe(io, settings.saveDir)).filter((e) => e.isDir).map((e) => joinPath(settings.saveDir, e.name));
    const files: SaveFile[] = [];
    for (const dir of [settings.saveDir, ...accounts].flatMap((d) => [d, joinPath(d, GAME_BACKUP_DIR)])) {
      for (const { name, isDir, mtimeMs, size } of await listDirSafe(io, dir)) {
        const path = joinPath(dir, name);
        if (!isDir && SAVE_FILE.test(name) && !files.some((f) => f.path === path)) files.push({ path, mtimeMs, size });
      }
    }
    return files;
  }

  async function backupDirs(io: Io): Promise<string[]> {
    return (await listDirSafe(io, settings.backupRoot)).filter((e) => e.isDir && RUN_DIR.test(e.name)).map((e) => e.name);
  }

  async function backedUpFiles(io: Io): Promise<CopiedFile[]> {
    const files: CopiedFile[] = [];
    for (const runId of await backupDirs(io)) {
      const dir = joinPath(settings.backupRoot, runId);
      for (const { name, mtimeMs, size } of await io.listDir(dir)) {
        if (BACKUP_FILE.test(name)) files.push({ runId, path: joinPath(dir, name), mtimeMs, size });
      }
    }
    return files;
  }

  async function allRuns(io: Io): Promise<{ runs: Run[]; unread: UnreadCopy[] }> {
    const unread: UnreadCopy[] = [];
    const copies = await readSaves(io, await backedUpFiles(io), (copy, detail) => unread.push({ copy, detail }));
    return { runs: runsOf([...copies, ...(await readSaves(io, await liveFiles(io)))].map((f) => f.save)), unread };
  }

  /**
   * Fails while a copy it depends on cannot be read: without it the sessions would be cut
   * otherwise, and episodes already written would change.
   */
  async function findRun(io: Io, id: string): Promise<Run> {
    const { runs, unread } = await allRuns(io);
    const run = runs.find((r) => r.id === id);
    // Of a run without any other save, nothing tells which one it came from.
    const isKnown = (runId: string) => runs.some((r) => r.id === runId);
    const missing = unread.find(({ copy }) => !run || run.readFrom.includes(copy.runId) || !isKnown(copy.runId));
    if (missing) throw new AppError({ code: "unreadableFile", path: missing.copy.path, detail: missing.detail });
    if (!run) throw new AppError({ code: "noSaves", characterId: id });
    return run;
  }

  // The texts are read once per language, and again when the archives change: the app may be
  // left open while the game is updated.
  let archives = "";
  const textsByLanguage = new Map<Language, Promise<GameTexts>>();
  async function gameTexts(io: Io, language: Language): Promise<GameTexts> {
    const dir = await installedDir(io);
    const files = await listDirSafe(io, joinPath(dir, ...PAKS_DIR));
    const found = files.map((f) => `${f.name}|${f.mtimeMs}|${f.size}`).join("\n");
    if (found !== archives) textsByLanguage.clear();
    archives = found;
    let texts = textsByLanguage.get(language);
    if (!texts) {
      texts = loadGameTexts(io, dir, language);
      texts.catch(() => textsByLanguage.delete(language));
      textsByLanguage.set(language, texts);
    }
    return texts;
  }

  async function installedDir(io: Io): Promise<string> {
    const dir = await gameDir(io);
    if (!dir) throw new Error("Stellar Blade install folder not found");
    return dir;
  }

  /** Whether a file holds this state: the game may replace its own at any moment, even while it is copied. */
  async function holds(io: Io, path: string, save: StellarBladeSave): Promise<boolean> {
    try {
      return isSameState(readSave(await io.readBytes(path)), save);
    } catch (error) {
      warn("saves", "Stellar Blade save not read", error, path);
      return false;
    }
  }

  function summaryOf({ id, cycle, saveCount, points }: Run): CharacterSummary {
    return {
      id,
      name: cycle === 0 ? HERO : `${HERO} — New Game+${cycle > 1 ? ` ${cycle}` : ""}`,
      lastPlayedMs: points[points.length - 1].info.realTimeMs,
      saveCount: Math.max(1, saveCount),
    };
  }

  async function readEach<T>(io: Io, id: string, files: string[], language: Language, read: (point: RunPoint, run: Run, texts: GameTexts) => T): Promise<Map<string, T>> {
    const run = await findRun(io, id);
    const texts = await gameTexts(io, language);
    const wanted = new Set(files);
    return new Map(run.points.filter((p) => wanted.has(p.info.file)).map((p) => [p.info.file, read(p, run, texts)]));
  }

  return {
    id: STELLAR_BLADE_ID,
    name: "Stellar Blade",
    tagline: {
      fr: "Les scènes, les quêtes et les boss de chaque partie",
      en: "Each game's scenes, quests and bosses",
      "zh-CN": "每个存档的剧情、任务与首领",
      ru: "Сцены, задания и боссы каждой игры",
      es: "Las escenas, las misiones y los jefes de cada partida",
      "pt-BR": "As cenas, as missões e os chefes de cada jogo",
    },
    coverage: STELLAR_BLADE_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, gameDir: await gameDir(io) };
    },
    processNames: ["SB.exe", "SB-Win64-Shipping.exe"],
    steamAppIds: [STEAM_APP_ID],
    installDir: gameDir,

    async detect(io) {
      return (await liveFiles(io)).length > 0 || (await gameDir(io)) !== null;
    },

    async backupFolders(io) {
      return (await backupDirs(io)).map((name) => joinPath(settings.backupRoot, name));
    },

    async listCharacters(io) {
      return (await allRuns(io)).runs.map(summaryOf);
    },

    /** Whatever the partie: a New Game+ starts another one in the same file. */
    async backup(io): Promise<BackupReport> {
      // By what they hold, not by their name: one cut short, or taken as the game was saving, is made again.
      const files = await backedUpFiles(io);
      const copies = new Map((await readSaves(io, files)).map((f) => [f.path.toLowerCase(), f]));
      const existing = new Set(files.map((f) => f.path.toLowerCase()));
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      for (const found of await readSaves(io, await liveFiles(io))) {
        const { path, mtimeMs, save } = found;
        const copy = joinPath(settings.backupRoot, runId(save), `${Math.floor(save.savedAtMs / 1000)}-StellarBladeSave.sav`);
        const known = copies.get(copy.toLowerCase());
        const isCopied = known !== undefined && isSameState(known.save, save);
        if (isCopied || now - mtimeMs <= SETTLE_MS || !(await holds(io, path, save))) {
          skipped++;
          continue;
        }
        try {
          await io.copyFile(path, copy);
        } catch (error) {
          // Where there is none yet, the backup folder itself fails: the player must know.
          if (!existing.has(copy.toLowerCase())) throw error;
          // One in use by another program is left for the next time.
          warn("saves", "Stellar Blade copy not made again", error, copy);
          skipped++;
          continue;
        } finally {
          forget(copy);
        }
        if (!(await holds(io, copy, save))) {
          skipped++;
          continue;
        }
        copies.set(copy.toLowerCase(), found);
        copied++;
      }
      return { copied, skipped, backupDir: settings.backupRoot };
    },

    async loadCharacter(io, characterId, language = FALLBACK_LANGUAGE): Promise<CharacterData> {
      const run = await findRun(io, characterId);
      // Every state lists its scenes from the start of the run: the last one has them all, but
      // for those of a branch that the playtime did not tell apart.
      const scenes = [...new Set([...run.points].reverse().flatMap((p) => p.state.scenes))].filter(isStoryScene);
      const game = await Promise.all([gameTexts(io, language), installedDir(io).then((dir) => loadScenes(io, dir, scenes))]).catch(
        (error: unknown): [GameTexts, Scenes] | null => {
          warn("texts", "Stellar Blade archives not read: no dialogue", error);
          return null;
        },
      );
      const saves = run.points.map(({ info, state }): SaveInfo => ({
        ...info,
        ...(game ? { location: campName(state.lastCamp, game[0]) } : { isDialogueUnreadable: true }),
      }));
      const historyBySave: CharacterData["historyBySave"] = new Map();
      if (game) {
        const entries = dialogueEntries(scenes, game[1], game[0]);
        for (const { info, state } of run.points) historyBySave.set(info.file, state.scenes.flatMap((scene) => entries.get(scene) ?? []));
      }
      return { character: { ...summaryOf(run), location: saves[saves.length - 1].location }, saves, historyBySave };
    },

    readJournals: (io, characterId, saveFiles, language): Promise<Map<string, Quest[]>> =>
      readEach(io, characterId, saveFiles, language, ({ state }, _run, texts) => journalOf(state, texts, language)),

    readProgress: (io, characterId, saveFiles, language): Promise<Map<string, ProgressItem[]>> =>
      readEach(io, characterId, saveFiles, language, ({ state }, run, texts) => progressItems(state, run.undatedCamps, texts)),
  };
}

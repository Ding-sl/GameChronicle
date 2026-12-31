/**
 * An example to copy when adding a game (docs/adding-a-game.md). The game is made up and
 * the module is not registered: it never shows in the app. Its saves are JSON files, one
 * per slot (`slot1.json`), which the game overwrites; they hold no dialogue, so the story
 * is told from the quests.
 */
import { NO_DIALOGUE } from "../../coverage";
import { AppError } from "../../errors";
import { joinPath, type DirEntry, type Io } from "../../io";
import type { GameModule, ProgressItem, SettingField } from "../../types";
import { warn } from "../../warnings";
import { copySave } from "../copySave";
import { readSave, type ExampleSave } from "./saveFile";

/** Names the game in the config and in the data folder: it can never change. */
export const EXAMPLE_ID = "example-game";
/** Files changed more recently than this may still be being written by the game. */
const SETTLE_MS = 15_000;
const LIVE_FILE = /^(slot\d+)\.json$/;
const BACKUP_FILE = /^\d+\.json$/;

function settingFields(saveDir: string, backupRoot: string): SettingField[] {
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
        fr: "Contient les fichiers slot1.json, slot2.json…",
        en: "Holds the files slot1.json, slot2.json…",
        "zh-CN": "包含 slot1.json、slot2.json 等文件。",
        ru: "Содержит файлы slot1.json, slot2.json…",
        es: "Contiene los archivos slot1.json, slot2.json…",
        "pt-BR": "Contém os arquivos slot1.json, slot2.json…",
      },
      defaultValue: saveDir,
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
      defaultValue: backupRoot,
    },
  ];
}

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** A save that can be read, in the game's folder or among the copies. */
interface FoundSave {
  /** `slot1-1767225600000`: unique even once the game has overwritten the slot. */
  id: string;
  path: string;
  /** The file as its folder lists it. */
  entry: DirEntry;
  save: ExampleSave;
}

/** `overrides` are the folders the user set, empty or missing for the default ones. */
export function createExampleModule(
  paths: Pick<Io, "dataDir" | "homeDir">,
  overrides: Record<string, string> = {},
): GameModule {
  const defaultSaveDir = joinPath(paths.homeDir, "Documents", "Example Game");
  const defaultBackupRoot = joinPath(paths.dataDir, "backups", EXAMPLE_ID);
  const saveDir = overrides.saveDir?.trim() || defaultSaveDir;
  const backupRoot = overrides.backupRoot?.trim() || defaultBackupRoot;

  async function slots(io: Io): Promise<string[]> {
    const live = (await listDirSafe(io, saveDir)).map((e) => LIVE_FILE.exec(e.name)?.[1]);
    const backedUp = (await listDirSafe(io, backupRoot)).filter((e) => e.isDir).map((e) => e.name);
    return [...new Set([...live, ...backedUp])].filter((slot) => slot !== undefined).sort();
  }

  async function readFound(io: Io, slot: string, dir: string, entry: DirEntry): Promise<FoundSave | null> {
    const path = joinPath(dir, entry.name);
    try {
      const save = readSave(await io.readBytes(path));
      return { id: `${slot}-${save.savedAtMs}`, path, entry, save };
    } catch (error) {
      // Shown by the diagnostics; the path is for the screen only, never in the report.
      warn("saves", "Example save not read", error, path);
      return null;
    }
  }

  async function liveSave(io: Io, slot: string): Promise<FoundSave | null> {
    const entry = (await listDirSafe(io, saveDir)).find((e) => e.name === `${slot}.json`);
    return entry ? readFound(io, slot, saveDir, entry) : null;
  }

  /** The saves of a slot, copies and live, oldest first. */
  async function allSaves(io: Io, slot: string): Promise<FoundSave[]> {
    const dir = joinPath(backupRoot, slot);
    const copies = (await listDirSafe(io, dir)).filter((e) => BACKUP_FILE.test(e.name));
    const found = [...(await Promise.all(copies.map((e) => readFound(io, slot, dir, e)))), await liveSave(io, slot)];
    const byId = new Map<string, FoundSave>();
    for (const save of found) if (save && !byId.has(save.id)) byId.set(save.id, save);
    return [...byId.values()].sort((a, b) => a.save.savedAtMs - b.save.savedAtMs);
  }

  /** The partie of a slot, from its saves, oldest first. */
  function summary(slot: string, saves: FoundSave[]) {
    const latest = saves[saves.length - 1].save;
    return {
      id: slot,
      name: latest.hero,
      level: latest.level,
      location: latest.place,
      lastPlayedMs: latest.savedAtMs,
      saveCount: saves.length,
    };
  }

  return {
    id: EXAMPLE_ID,
    name: "Example Game",
    tagline: {
      fr: "Les quêtes d'un jeu qui n'existe pas",
      en: "The quests of a game that does not exist",
      "zh-CN": "一款不存在的游戏的任务",
      ru: "Задания игры, которой нет",
      es: "Las misiones de un juego que no existe",
      "pt-BR": "As missões de um jogo que não existe",
    },
    coverage: {
      topics: { dialogue: "no", quests: "yes", places: "yes", deaths: "no", level: "yes", playtime: "yes" },
      told: [
        {
          fr: "Les quêtes commencées et terminées",
          en: "The quests started and completed",
          "zh-CN": "已开始和已完成的任务",
          ru: "Начатые и завершённые задания",
          es: "Las misiones empezadas y terminadas",
          "pt-BR": "As missões iniciadas e concluídas",
        },
      ],
      notInSaves: [NO_DIALOGUE],
      notRead: [],
      goodToKnow: [],
    },
    settingFields: settingFields(defaultSaveDir, defaultBackupRoot),
    async resolveFolders() {
      return { saveDir, backupRoot };
    },
    processNames: ["ExampleGame.exe"],

    async detect(io) {
      return io.exists(saveDir);
    },

    async listCharacters(io) {
      const parties = [];
      for (const slot of await slots(io)) {
        const saves = await allSaves(io, slot);
        if (saves.length > 0) parties.push(summary(slot, saves));
      }
      return parties;
    },

    async backup(io, slot) {
      const backupDir = joinPath(backupRoot, slot);
      const save = await liveSave(io, slot);
      if (!save) return { copied: 0, skipped: 0, backupDir };
      const copyName = `${save.save.savedAtMs}.json`;
      // A copy of another size was cut short: it is made again.
      const isCopied = (await listDirSafe(io, backupDir)).some((e) => e.name === copyName && e.size === save.entry.size);
      const isSettled = Date.now() - save.entry.mtimeMs > SETTLE_MS;
      // False when the game has just replaced it: the next backup has the new one.
      const isMade = !isCopied && isSettled && (await copySave(io, save.path, joinPath(backupDir, copyName), save.entry));
      return { copied: isMade ? 1 : 0, skipped: isMade ? 0 : 1, backupDir };
    },

    async backupFolders(io) {
      return (await listDirSafe(io, backupRoot)).filter((e) => e.isDir).map((e) => joinPath(backupRoot, e.name));
    },

    async loadCharacter(io, slot) {
      const saves = await allSaves(io, slot);
      if (saves.length === 0) throw new AppError({ code: "noSaves", characterId: slot });
      return {
        character: summary(slot, saves),
        saves: saves.map(({ id, save }) => ({
          file: id,
          realTimeMs: save.savedAtMs,
          playtimeSec: save.playtimeSec,
          level: save.level,
          location: save.place,
        })),
        historyBySave: new Map(),
      };
    },

    /** Everything recorded so far in each save: the core works out what is new in an episode. */
    async readProgress(io, slot, saveFiles) {
      const progress = new Map<string, ProgressItem[]>();
      for (const { id, save } of await allSaves(io, slot)) {
        if (!saveFiles.includes(id)) continue;
        progress.set(
          id,
          save.quests.map((quest) =>
            quest.isDone
              ? { id: `quest-done:${quest.id}`, text: `Quest completed: «${quest.name}»`, detail: quest.summary }
              : { id: `quest-active:${quest.id}`, text: `Quest under way: «${quest.name}»`, isOngoing: true },
          ),
        );
      }
      return progress;
    },
  };
}

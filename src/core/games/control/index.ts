/**
 * CONTROL Resonant (Remedy, 2026). Saves record no dialogue and no journal, only "world
 * facts"; the chronicle tells the game's progress read from them (quests, choices,
 * Resonants), with the game's own texts. One character per save slot: the hero is always
 * Dylan Faden. See docs/control-resonant.md.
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
import { findSteamCloudDirs, findSteamGame } from "../steam";
import { CONTROL_COVERAGE } from "./coverage";
import { keyHex, loadFactNames, type FactNames } from "./facts";
import { progressItems } from "./quests";
import { parseSaveFileName, parseSaveHeader, parseWorldFacts, SAVE_PARTS, type SaveHeader } from "./saveFile";
import { placeOf, readStringTable } from "./texts";
import { warn } from "../../warnings";
import { copySave } from "../copySave";

export const CONTROL_ID = "control-resonant";
const STEAM_APP_ID = "3669870";
const STEAM_FOLDER = "CONTROL Resonant";
const ARCHIVE_DIR = ["data_pack2", "pc"];
const HERO = "Dylan Faden";
/** Files touched more recently than this may still be written by the game. */
const SETTLE_MS = 15_000;

/** "Dylan Faden — partie 1": the word for a save slot, in the interface language. */
const SLOT_WORD: Localized = { fr: "partie", en: "game", "zh-CN": "存档", ru: "игра", es: "partida", "pt-BR": "jogo" };

export interface ControlSettings {
  /** Steam Cloud folder of the game's saves; empty means found through Steam. */
  saveDir: string;
  /** The game's install folder (archives, for texts and fact names); empty means found through Steam. */
  gameDir: string;
  /** Where each slot's saves are copied. */
  backupRoot: string;
}

export function defaultControlSettings({ dataDir }: Pick<Io, "dataDir">): ControlSettings {
  return { saveDir: "", gameDir: "", backupRoot: joinPath(dataDir, "backups", CONTROL_ID) };
}

const FOUND_THROUGH_STEAM: Localized = {
  fr: "détection automatique par Steam",
  en: "found automatically through Steam",
  "zh-CN": "通过 Steam 自动检测",
  ru: "определяется автоматически через Steam",
  es: "detección automática a través de Steam",
  "pt-BR": "detecção automática pela Steam",
};

function settingFields(defaults: ControlSettings): SettingField[] {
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
        fr: "Contient les fichiers slot-0_auto-0-header, slot-0_auto-0-persi-global… (dossier remote de Steam).",
        en: "Holds the files slot-0_auto-0-header, slot-0_auto-0-persi-global… (Steam's remote folder).",
        "zh-CN": "包含 slot-0_auto-0-header、slot-0_auto-0-persi-global 等文件（Steam 的 remote 文件夹）。",
        ru: "Содержит файлы slot-0_auto-0-header, slot-0_auto-0-persi-global… (папка remote в Steam).",
        es: "Contiene los archivos slot-0_auto-0-header, slot-0_auto-0-persi-global… (carpeta remote de Steam).",
        "pt-BR": "Contém os arquivos slot-0_auto-0-header, slot-0_auto-0-persi-global… (pasta remote da Steam).",
      },
      defaultValue: defaults.saveDir,
      defaultDescription: FOUND_THROUGH_STEAM,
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
        fr: "Contient data_pack2 ; ses archives donnent le nom des quêtes, des lieux et des choix enregistrés.",
        en: "Holds data_pack2; its archives give the names of quests, places and recorded choices.",
        "zh-CN": "包含 data_pack2，其中的资源包提供任务、地点和已记录选择的名称。",
        ru: "Содержит data_pack2; из его архивов берутся названия заданий, мест и сделанных выборов.",
        es: "Contiene data_pack2; sus archivos dan los nombres de misiones, lugares y decisiones registradas.",
        "pt-BR": "Contém data_pack2; seus arquivos dão os nomes de missões, lugares e escolhas registradas.",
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
        fr: "Un sous-dossier par partie y garde chaque sauvegarde, avant que le jeu ne la remplace.",
        en: "Each game slot gets a subfolder there that keeps every save before the game replaces it.",
        "zh-CN": "每个存档位在此有一个子文件夹，在游戏覆盖之前保存每个存档。",
        ru: "Для каждой игры здесь создаётся подпапка, где хранится каждое сохранение, пока игра его не перезаписала.",
        es: "Cada partida tiene allí una subcarpeta que guarda cada partida guardada antes de que el juego la reemplace.",
        "pt-BR": "Cada jogo tem ali uma subpasta que guarda cada jogo salvo antes que o jogo o substitua.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

/** One save (four files), live or backed up. */
interface FoundSave {
  /** `auto-3_1760000000`: the save and its time, unique even after the game reuses the name. */
  id: string;
  dir: string;
  /** File name before `-header`, `-persi-global`… */
  prefix: string;
  header: SaveHeader;
}

/** The files of one save, by part. */
type SaveFiles = Record<(typeof SAVE_PARTS)[number], DirEntry>;

const hasEveryPart = (files: Partial<SaveFiles>): files is SaveFiles => SAVE_PARTS.every((part) => files[part]);

const BACKUP_NAME = /^((?:auto-\d+)|(?:key-\d+)|return)_(\d+)-(header|persi-global|bundle-container|player)$/;
const SLOT_DIR = /^slot-(\d+)$/;
const characterIdOf = (slot: number) => `slot-${slot}`;
const slotOf = (characterId: string) => Number(SLOT_DIR.exec(characterId)?.[1] ?? Number.NaN);

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** `overrides` come from the user's config; `uiLanguage` names slots and places. */
export function createControlModule(
  paths: Pick<Io, "dataDir">,
  overrides: Record<string, string> = {},
  uiLanguage: Language = "en",
): GameModule {
  const defaults = defaultControlSettings(paths);
  const settings: ControlSettings = {
    saveDir: overrides.saveDir?.trim() || defaults.saveDir,
    gameDir: overrides.gameDir?.trim() || defaults.gameDir,
    backupRoot: overrides.backupRoot?.trim() || defaults.backupRoot,
  };
  const characterName = (slot: number) => `${HERO} — ${SLOT_WORD[uiLanguage]} ${slot + 1}`;

  async function saveDir(io: Io): Promise<string | null> {
    return settings.saveDir || (await findSteamCloudDirs(io, STEAM_APP_ID))[0] || null;
  }

  async function gameDir(io: Io): Promise<string | null> {
    return settings.gameDir || (await findSteamGame(io, STEAM_FOLDER, [...ARCHIVE_DIR, "base-generic.rmdtoc"]));
  }

  async function archiveDir(io: Io): Promise<string | null> {
    const dir = await gameDir(io);
    return dir && joinPath(dir, ...ARCHIVE_DIR);
  }

  // The archives are large: their tables are read once per module.
  const stringTables = new Map<Language, Promise<Map<string, string>>>();
  async function strings(io: Io, language: Language): Promise<Map<string, string>> {
    const dir = await archiveDir(io);
    if (!dir) throw new Error("CONTROL Resonant install folder not found");
    let table = stringTables.get(language);
    if (!table) {
      table = readStringTable(io, dir, language);
      table.catch(() => stringTables.delete(language));
      stringTables.set(language, table);
    }
    return table;
  }
  let factNames: Promise<FactNames> | null = null;
  async function facts(io: Io): Promise<FactNames> {
    const dir = await archiveDir(io);
    if (!dir) throw new Error("CONTROL Resonant install folder not found");
    if (!factNames) {
      factNames = loadFactNames(io, dir);
      factNames.catch(() => (factNames = null));
    }
    return factNames;
  }

  async function readHeader(io: Io, dir: string, prefix: string): Promise<SaveHeader | null> {
    try {
      return parseSaveHeader(await io.readBytes(joinPath(dir, `${prefix}-header`)));
    } catch (error) {
      warn("saves", "CONTROL Resonant save header not read", error, joinPath(dir, prefix));
      return null;
    }
  }

  /** Complete saves in the live folder, with their files. */
  async function liveSaves(io: Io, slot?: number): Promise<(FoundSave & { slot: number; files: SaveFiles })[]> {
    const dir = await saveDir(io);
    if (!dir) return [];
    const groups = new Map<string, { slot: number; save: string; files: Partial<SaveFiles> }>();
    for (const entry of await listDirSafe(io, dir)) {
      const name = entry.isDir ? null : parseSaveFileName(entry.name);
      if (!name || (slot !== undefined && name.slot !== slot)) continue;
      const key = `slot-${name.slot}_${name.save}`;
      const group = groups.get(key) ?? { slot: name.slot, save: name.save, files: {} };
      group.files[name.part] = entry;
      groups.set(key, group);
    }
    const saves = [];
    for (const [prefix, group] of groups) {
      const { files } = group;
      if (!hasEveryPart(files)) continue;
      const header = await readHeader(io, dir, prefix);
      if (!header) continue;
      const id = `${group.save}_${Math.floor(header.realTimeMs / 1000)}`;
      saves.push({ id, dir, prefix, header, slot: group.slot, files });
    }
    return saves;
  }

  /** Slot folders of the backup, by slot number. */
  async function backupSlots(io: Io): Promise<Map<number, string>> {
    const slots = new Map<number, string>();
    for (const entry of await listDirSafe(io, settings.backupRoot)) {
      const m = entry.isDir ? SLOT_DIR.exec(entry.name) : null;
      if (m) slots.set(Number(m[1]), joinPath(settings.backupRoot, entry.name));
    }
    return slots;
  }

  async function backedUpSaves(io: Io, dir: string): Promise<FoundSave[]> {
    const parts = new Map<string, number>();
    for (const entry of await listDirSafe(io, dir)) {
      const m = entry.isDir ? null : BACKUP_NAME.exec(entry.name);
      if (m) parts.set(`${m[1]}_${m[2]}`, (parts.get(`${m[1]}_${m[2]}`) ?? 0) + 1);
    }
    const saves: FoundSave[] = [];
    for (const [id, count] of parts) {
      if (count < SAVE_PARTS.length) continue;
      const header = await readHeader(io, dir, id);
      if (header) saves.push({ id, dir, prefix: id, header });
    }
    return saves;
  }

  /** Every save of a slot, backed up or still live, oldest first. */
  async function slotSaves(io: Io, slot: number): Promise<FoundSave[]> {
    const found = new Map<string, FoundSave>();
    const backupDir = (await backupSlots(io)).get(slot);
    if (backupDir) for (const save of await backedUpSaves(io, backupDir)) found.set(save.id, save);
    for (const save of await liveSaves(io, slot)) if (!found.has(save.id)) found.set(save.id, save);
    return [...found.values()].sort((a, b) => a.header.realTimeMs - b.header.realTimeMs);
  }

  /** Place names in the interface language. Optional: without the game's texts, none. */
  async function placeNames(io: Io): Promise<Map<string, string>> {
    try {
      return await strings(io, uiLanguage);
    } catch (error) {
      warn("names", "CONTROL Resonant place names not read", error);
      return new Map();
    }
  }

  return {
    id: CONTROL_ID,
    name: "CONTROL Resonant",
    tagline: {
      fr: "Quêtes, choix et Résonants des sauvegardes",
      en: "Quests, choices and Resonants from the saves",
      "zh-CN": "存档中的任务、选择与共振体",
      ru: "Задания, выборы и Резонанты из сохранений",
      es: "Misiones, decisiones y Resonantes de las partidas",
      "pt-BR": "Missões, escolhas e Ressonantes dos jogos salvos",
    },
    coverage: CONTROL_COVERAGE,
    settingFields: settingFields(defaults),
    async resolveFolders(io) {
      return { ...settings, saveDir: await saveDir(io), gameDir: await gameDir(io) };
    },
    processNames: ["CONTROLResonant.exe"],
    steamAppIds: [STEAM_APP_ID],
    installDir: gameDir,

    async detect(io) {
      const dir = await saveDir(io);
      return (dir !== null && (await io.exists(dir))) || (await archiveDir(io)) !== null;
    },

    async backupFolders(io) {
      return [...(await backupSlots(io)).values()];
    },

    async listCharacters(io) {
      const slots = new Set<number>((await backupSlots(io)).keys());
      for (const save of await liveSaves(io)) slots.add(save.slot);
      const strings = await placeNames(io);
      const characters: CharacterSummary[] = [];
      for (const slot of slots) {
        const saves = await slotSaves(io, slot);
        const latest = saves[saves.length - 1];
        if (!latest) continue;
        characters.push({
          id: characterIdOf(slot),
          name: characterName(slot),
          location: placeOf(latest.header.savePoint, strings),
          lastPlayedMs: latest.header.realTimeMs,
          saveCount: saves.length,
        });
      }
      return characters.sort((a, b) => b.lastPlayedMs - a.lastPlayedMs);
    },

    async backup(io, characterId): Promise<BackupReport> {
      const slot = slotOf(characterId);
      const backupDir = joinPath(settings.backupRoot, characterIdOf(slot));
      const existing = new Map((await listDirSafe(io, backupDir)).map((e) => [e.name, e.size]));
      const now = Date.now();
      let copied = 0;
      let skipped = 0;
      for (const save of await liveSaves(io, slot)) {
        const isSettled = SAVE_PARTS.every((part) => now - save.files[part].mtimeMs > SETTLE_MS);
        // The header last: a save counts as backed up once its header is there, whole.
        const isCopied = existing.get(`${save.id}-header`) === save.files.header.size;
        const missing = isCopied || !isSettled ? [] : [...SAVE_PARTS].reverse();
        let done = 0;
        for (const part of missing) {
          const src = joinPath(save.dir, `${save.prefix}-${part}`);
          // Replaced by the game meanwhile: the parts would not be of the same save.
          if (!(await copySave(io, src, joinPath(backupDir, `${save.id}-${part}`), save.files[part]))) break;
          done++;
        }
        copied += done;
        skipped += SAVE_PARTS.length - done;
      }
      return { copied, skipped, backupDir };
    },

    async loadCharacter(io, characterId): Promise<CharacterData> {
      const found = await slotSaves(io, slotOf(characterId));
      if (found.length === 0) throw new AppError({ code: "noSaves", characterId });
      const strings = await placeNames(io);
      const saves: SaveInfo[] = found.map((save) => ({
        file: save.id,
        realTimeMs: save.header.realTimeMs,
        playtimeSec: save.header.playtimeSec,
        location: placeOf(save.header.savePoint, strings),
      }));
      const last = saves[saves.length - 1];
      return {
        character: {
          id: characterId,
          name: characterName(slotOf(characterId)),
          location: last.location,
          lastPlayedMs: last.realTimeMs,
          saveCount: saves.length,
        },
        saves,
        historyBySave: new Map(),
      };
    },

    async readProgress(io, characterId, saveFiles, language) {
      const progress = new Map<string, ProgressItem[]>();
      const wanted = new Set(saveFiles);
      const saves = (await slotSaves(io, slotOf(characterId))).filter((s) => wanted.has(s.id));
      if (saves.length === 0) return progress;
      const names = await facts(io);
      const texts = await strings(io, language);
      for (const save of saves) {
        try {
          const world = parseWorldFacts(await io.readBytes(joinPath(save.dir, `${save.prefix}-persi-global`)));
          const paths = new Set<string>();
          for (const [key, isSet] of world.flags) {
            const path = isSet ? names.get(keyHex(key)) : undefined;
            if (path) paths.add(path);
          }
          progress.set(save.id, progressItems(paths, (key) => texts.get(key)));
        } catch (error) {
          warn("saves", "CONTROL Resonant save not read", error, save.id);
        }
      }
      return progress;
    },
  };
}

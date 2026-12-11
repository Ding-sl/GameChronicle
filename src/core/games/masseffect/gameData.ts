/**
 * What the installed games say: their quests and their texts, with their DLC and mods in
 * the order the games load them. See docs/mass-effect.md.
 */
import { joinPath, type DirEntry, type Io } from "../../io";
import type { Language } from "../../language";
import { openPackage } from "./package";
import { readQuestMap, type QuestDefinition } from "./questMap";
import type { GameNumber } from "./saveFile";
import { readTalkFile, readTalkObject, type TalkTable } from "./talk";
import { warn } from "../../warnings";

export type QuestMap = Map<number, QuestDefinition>;

/** A DLC or mod, or the game itself. */
interface Content {
  name: string;
  /** Where its packages are. */
  dir: string;
  files: DirEntry[];
  /** Mass Effect 1: number of the mod's own name among its texts, which may be one of the game's. */
  nameText?: number;
}

const COOKED_DIR = "CookedPCConsole";
/** Where a DLC's `Mount.dlc` keeps its rank in the load order. */
const MOUNT_OFFSET: Record<2 | 3, number> = { 2: 0x0c, 3: 0x10 };
const MOUNT_SETTING = /^\s*ModMount\s*=\s*(\d+)/im;
const NAME_SETTING = /^\s*NameStrRef\s*=\s*(\d+)/im;

/** The name the game gives its languages in files; English where it has none of ours. */
const LANGUAGE_IN_TALK_FILES: Record<Language, string> = {
  fr: "FRA", en: "INT", "zh-CN": "INT", ru: "RUS", es: "ESN", "pt-BR": "INT",
};
const LANGUAGE_IN_PACKAGES: Record<Language, string> = {
  fr: "FR", en: "INT", "zh-CN": "INT", ru: "RU", es: "ES", "pt-BR": "INT",
};
const FALLBACK_IN_PACKAGES = "INT";

/** The language a game's texts are in when asked for in `language`. */
export const textLanguage = (language: Language): Language =>
  LANGUAGE_IN_PACKAGES[language] === FALLBACK_IN_PACKAGES ? "en" : language;

/** Packages of the game that hold its quests; a DLC's may be in any of `DLC_QUEST_PACKAGES`. */
const BASE_QUEST_PACKAGES: Record<GameNumber, RegExp> = {
  1: /^(BIOC_Materials|PlotManager\w*)\.pcc$/i,
  2: /^Startup_INT\.pcc$/i,
  3: /^SFXGameInfoSP_SF\.pcc$/i,
};
const DLC_QUEST_PACKAGES: Record<GameNumber, RegExp> = {
  1: /^(BIOC_Materials|PlotManager\w*)\.pcc$/i,
  2: /^(Startup|PlotMan)\w*\.pcc$/i,
  3: /^(Startup\w*|PlotMan\w*|SFXGameInfoSP_SF)\.pcc$/i,
};
/** The same package once per language: only one copy is read. */
const OTHER_LANGUAGES = /_LOC_|_(DEU|ESN|FRA|ITA|JPN|POL|RUS)\.pcc$/i;

const QUEST_MAP_CLASS = "BioQuestMap";
const TALK_CLASS = "BioTlkFile";
const GLOBAL_TALK = "GlobalTlk_tlk";

async function listDirSafe(io: Io, path: string): Promise<DirEntry[]> {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/** A DLC's rank in the load order and, for Mass Effect 1, the number of its name. */
async function mountOf(io: Io, game: GameNumber, dlcDir: string): Promise<{ mount: number; nameText?: number }> {
  if (game === 1) {
    const ini = (await io.readText(joinPath(dlcDir, "AutoLoad.ini"))) ?? "";
    const name = NAME_SETTING.exec(ini);
    return { mount: Number(MOUNT_SETTING.exec(ini)?.[1] ?? 0), nameText: name ? Number(name[1]) : undefined };
  }
  const path = joinPath(dlcDir, COOKED_DIR, "Mount.dlc");
  if (!(await io.exists(path))) return { mount: 0 };
  const bytes = await io.readBytes(path, 4, MOUNT_OFFSET[game]);
  return { mount: bytes.length < 4 ? 0 : new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true) };
}

/** The game, then its DLC and mods, first loaded first: the last one wins. */
async function loadOrder(io: Io, installDir: string, game: GameNumber): Promise<Content[]> {
  const root = joinPath(installDir, "Game", `ME${game}`, "BioGame");
  const baseDir = joinPath(root, COOKED_DIR);
  const base: Content = { name: "", dir: baseDir, files: await io.listDir(baseDir) };
  const dlcRoot = joinPath(root, "DLC");
  const dlcs: (Content & { mount: number })[] = [];
  for (const entry of await listDirSafe(io, dlcRoot)) {
    if (!entry.isDir || !/^DLC_/i.test(entry.name)) continue;
    const dir = joinPath(dlcRoot, entry.name, COOKED_DIR);
    const files = await listDirSafe(io, dir);
    if (files.length === 0) continue;
    dlcs.push({ name: entry.name, dir, files, ...(await mountOf(io, game, joinPath(dlcRoot, entry.name))) });
  }
  dlcs.sort((a, b) => a.mount - b.mount || a.name.localeCompare(b.name));
  return [base, ...dlcs];
}

const filesNamed = ({ dir, files }: Content, pattern: RegExp): string[] =>
  files.filter((f) => !f.isDir && pattern.test(f.name)).map((f) => joinPath(dir, f.name));

async function questMapsIn(io: Io, path: string, game: GameNumber): Promise<QuestMap[]> {
  const pack = await openPackage(io, path, game);
  const maps: QuestMap[] = [];
  for (const object of pack.exports) {
    if (object.className !== QUEST_MAP_CLASS || object.name.startsWith("Default__")) continue;
    maps.push(readQuestMap(await pack.binary(object)));
  }
  return maps;
}

/** Every quest of a game. */
export async function loadQuestMap(io: Io, installDir: string, game: GameNumber): Promise<QuestMap> {
  const quests: QuestMap = new Map();
  for (const content of await loadOrder(io, installDir, game)) {
    const pattern = content.name === "" ? BASE_QUEST_PACKAGES[game] : DLC_QUEST_PACKAGES[game];
    for (const path of filesNamed(content, pattern).filter((p) => !OTHER_LANGUAGES.test(p))) {
      try {
        for (const map of await questMapsIn(io, path, game)) for (const [id, quest] of map) quests.set(id, quest);
      } catch (error) {
        // The game's own quests are its progress; a DLC or a mod can be done without.
        if (content.name === "") throw error;
        warn("quests", "Mass Effect quests not read", error, path);
      }
    }
  }
  if (quests.size === 0) throw new Error(`No quest found in Mass Effect ${game}`);
  return quests;
}

async function talkObject(io: Io, path: string): Promise<TalkTable> {
  const pack = await openPackage(io, path, 1);
  const tables = pack.exports.filter((e) => e.className === TALK_CLASS);
  const object = tables.find((e) => e.name === GLOBAL_TALK) ?? tables[0];
  if (!object) throw new Error("no talk table in it");
  return readTalkObject(await pack.binary(object));
}

/** Mass Effect 1: a DLC's English texts are in the file without a language. */
function talkPackages(content: Content, language: string): string[] {
  if (content.name === "") return filesNamed(content, new RegExp(`^Startup_${language}\\.pcc$`, "i"));
  const suffix = language === FALLBACK_IN_PACKAGES ? "" : `_${language}`;
  return filesNamed(content, new RegExp(`_GlobalTlk${suffix}\\.pcc$`, "i"));
}

/** Mass Effect 2 and 3: the main table, then the updates. */
function talkFiles(content: Content, language: string): string[] {
  return filesNamed(content, new RegExp(`_${language}\\.tlk$`, "i"))
    .filter((path) => !/_Test_/i.test(path))
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
}

/** The games' markup in texts: variables, line breaks, styles. */
function cleanText(text: string): string {
  return text
    .replace(/<CUSTOM\d*>/gi, "…")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^<>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The texts of a game in a language; undefined for a number without a text. */
export async function loadTexts(
  io: Io,
  installDir: string,
  game: GameNumber,
  language: Language,
  isFemale: boolean,
): Promise<TalkTable> {
  const tables: TalkTable[] = [];
  for (const content of await loadOrder(io, installDir, game)) {
    const paths =
      game === 1
        ? talkPackages(content, LANGUAGE_IN_PACKAGES[language])
        : talkFiles(content, LANGUAGE_IN_TALK_FILES[language]);
    for (const path of paths) {
      try {
        const table = game === 1 ? await talkObject(io, path) : readTalkFile(await io.readBytes(path), isFemale);
        tables.push((id) => (id === content.nameText ? undefined : table(id)));
      } catch (error) {
        if (content.name === "") throw error;
        warn("texts", "Mass Effect texts not read", error, path);
      }
    }
  }
  if (tables.length === 0) throw new Error(`No text found in Mass Effect ${game} (${language})`);
  tables.reverse(); // the last loaded wins
  return (id) => {
    if (id <= 0) return undefined;
    for (const table of tables) {
      const text = cleanText(table(id) ?? "");
      if (text) return text;
    }
    return undefined;
  };
}

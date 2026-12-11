/**
 * The game's texts for quests, missions and knowledge, in one language: each static-info
 * record holds the 64-bit keys of its texts, whose low 32 bits tell which text it is.
 */
import type { Io } from "../../io";
import type { Language } from "../../language";
import { findEntries, parsePaloc, parseStaticTable, readEntry, type StaticTable } from "./archive";

/** Low 32 bits of a text key: which text of its record it is. */
export const TEXT = {
  questName: 0x100,
  missionName: 0x101,
  missionObjective: 0x102,
  missionSummary: 0x105,
  knowledgeName: 0x49d,
  knowledgeDescription: 0x49e,
} as const;

/** Folder of each interface language in the game's string tables. */
const GAME_LANGUAGE: Record<Language, string> = {
  fr: "fre",
  en: "eng",
  "zh-CN": "zho-cn",
  ru: "rus",
  es: "spa-es",
  "pt-BR": "por-br",
};

const TABLE_DIR = "gamedata/binarystaticinfo__/bin";
const STRING_DIR = "gamedata/stringtable/binary__";
const TABLES = ["questinfo", "missioninfo", "knowledgeinfo"] as const;
const STRING_FILES = ["quest.paloc", "knowledge.paloc"] as const;

export type TableName = (typeof TABLES)[number];

/** Texts of one record by text code, in a record whose texts may be in any order. */
export function recordTexts(record: Uint8Array, strings: Map<string, string>): Map<number, string> {
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const codes = new Set<number>(Object.values(TEXT));
  const texts = new Map<number, string>();
  for (let i = 0; i + 8 <= record.length; i++) {
    const low = view.getUint32(i, true);
    if (!codes.has(low) || texts.has(low)) continue;
    const key = ((BigInt(view.getUint32(i + 4, true)) << 32n) | BigInt(low)).toString();
    const text = strings.get(key);
    if (text !== undefined) texts.set(low, text);
  }
  return texts;
}

export interface GameTexts {
  /** Texts of a record of this table, by `TEXT` code; empty when it has none. */
  texts(table: TableName, key: number): Map<number, string>;
  /** Quest a mission belongs to, when its record names one. */
  questOfMission(missionKey: number): number | undefined;
  /** Developer name of a record (`Knowledge_Oats`). */
  internalName(table: TableName, key: number): string | undefined;
}

/** Where a mission record holds the key of its quest. */
const MISSION_QUEST_OFFSET = 41;

export async function loadGameTexts(io: Io, gameDir: string, language: Language): Promise<GameTexts> {
  const lang = GAME_LANGUAGE[language];
  const tablePaths = TABLES.flatMap((t) => [`${TABLE_DIR}/${t}.staticinfoheader`, `${TABLE_DIR}/${t}.staticinfobody`]);
  const stringPaths = STRING_FILES.map((f) => `${STRING_DIR}/${lang}/${f}`);
  const entries = await findEntries(io, gameDir, [...tablePaths, ...stringPaths]);
  const read = async (path: string) => {
    const entry = entries.get(path);
    if (!entry) throw new Error(`Crimson Desert archive file not found: ${path}`);
    return readEntry(io, entry);
  };
  const tables = new Map<TableName, StaticTable>();
  for (const table of TABLES) {
    tables.set(
      table,
      parseStaticTable(
        await read(`${TABLE_DIR}/${table}.staticinfoheader`),
        await read(`${TABLE_DIR}/${table}.staticinfobody`),
      ),
    );
  }
  const strings = new Map<string, string>();
  for (const file of STRING_FILES) {
    for (const [key, text] of parsePaloc(await read(`${STRING_DIR}/${lang}/${file}`), file)) strings.set(key, text);
  }
  const cache = new Map<string, Map<number, string>>();
  return {
    texts(table, key) {
      const id = `${table}:${key}`;
      let texts = cache.get(id);
      if (!texts) {
        const record = tables.get(table)!.record(key);
        texts = record ? recordTexts(record, strings) : new Map();
        cache.set(id, texts);
      }
      return texts;
    },
    questOfMission(missionKey) {
      const record = tables.get("missioninfo")!.record(missionKey);
      if (!record || MISSION_QUEST_OFFSET + 4 > record.length) return undefined;
      const quest = new DataView(record.buffer, record.byteOffset, record.byteLength).getUint32(MISSION_QUEST_OFFSET, true);
      return tables.get("questinfo")!.has(quest) ? quest : undefined;
    },
    internalName: (table, key) => tables.get(table)!.name(key),
  };
}

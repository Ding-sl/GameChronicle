/** Stellar Blade's own texts in one language, from its archives. See docs/stellar-blade.md. */
import { joinPath, type Io } from "../../io";
import type { Language } from "../../language";
import { readLocres } from "../unreal/locres";
import { readFromPaks } from "../unreal/pak";

export const PAKS_DIR = ["SB", "Content", "Paks"];
/** The archive that holds the texts in the known versions; the others are tried after it. */
const FIRST_PAK = "pakchunk0-windowsnoeditor.pak";
const GAME_LOCALE: Record<Language, string> = {
  fr: "fr",
  en: "en",
  "zh-CN": "zh-Hans",
  ru: "ru",
  es: "es",
  "pt-BR": "pt-BR",
};

export const LINES = "StringTable_Seq";
export const QUESTS = "QuestStringTable";
export const DOCUMENTS = "StringTable_Records";
export const CHARACTERS = "CharacterStringTable";
export const AREAS = "StringTable_Activity";
export const INTERFACE = "StringTable_UI";
const TABLES = new Set([LINES, QUESTS, DOCUMENTS, CHARACTERS, AREAS, INTERFACE]);

export interface GameTexts {
  /** Without the game's markup; undefined when it has none under that key. */
  text(table: string, key: string): string | undefined;
  keys(table: string): string[];
}

/** Removes the game's markup (`<Eve>EVE</>`) and line breaks. */
export function plainText(text: string): string {
  return text
    .replace(/<[^<>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function loadGameTexts(io: Io, gameDir: string, language: Language): Promise<GameTexts> {
  const path = `SB/Content/Localization/Game/${GAME_LOCALE[language]}/Game.locres`;
  const bytes = await readFromPaks(io, joinPath(gameDir, ...PAKS_DIR), path, FIRST_PAK);
  if (!bytes) throw new Error(`Stellar Blade texts not found for ${GAME_LOCALE[language]}`);
  const texts = readLocres(bytes, TABLES);
  for (const table of TABLES) if (!texts.has(table)) throw new Error(`Stellar Blade texts without ${table}`);
  return {
    text(table, key) {
      const text = texts.get(table)?.get(key);
      return (text && plainText(text)) || undefined;
    },
    keys: (table) => [...(texts.get(table)?.keys() ?? [])],
  };
}

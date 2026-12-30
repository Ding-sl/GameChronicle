/**
 * Star Wars Galactic Racer's own texts (dialogue lines, names of characters and planets,
 * acts), read from the localization file in its archives. See docs/galactic-racer.md.
 */
import { joinPath, type Io } from "../../io";
import type { Language } from "../../language";
import { readLocres, type LocresTexts } from "../unreal/locres";
import { readPakFile, readPakIndex } from "../unreal/pak";

/** The game's folder for each writing language; it has no Russian texts, English stands in. */
export const GAME_LOCALE: Record<Language, string> = {
  fr: "fr",
  en: "en",
  "zh-CN": "zh-Hans",
  ru: "en",
  es: "es",
  "pt-BR": "pt-BR",
};

export const NAMESPACES = new Set([
  "Dialogue",
  "CharacterText",
  "PlanetText",
  "CampaignText",
  "EndOfTourText",
  "FavorText",
  "MysteryInteractionText",
]);

const PAKS_DIR = ["Griffin", "Content", "Paks"];
/** The archive that holds the texts in the known versions; the others are tried after it. */
const FIRST_PAK = "pakchunk0-windows.pak";
/** Dialogue keys: `VO_ML_<conversation, dots as underscores>_<line number>_<speaker code>`. */
const DIALOGUE_KEY = /^(.+)_(\d+)_([A-Za-z0-9]+)$/;

export interface ConversationLine {
  number: number;
  /** The game's code for the speaker (`Promoter`); `DarkEnigma` is the player, Shade. */
  speaker: string;
  text: string;
}

export interface GameTexts {
  /** A text without the game's markup; undefined when the game has none under that key. */
  text(namespace: string, key: string): string | undefined;
  /** The lines of a conversation (`VO.ML.Promoter.InitialWelcome`), in script order. */
  conversation(id: string): ConversationLine[];
}

/** Removes the game's markup: style tags (`<I>…</>`), icons and widgets, line breaks. */
export function plainText(text: string): string {
  return text
    .replace(/<[^<>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const conversationPrefix = (id: string) => id.replace(/\./g, "_");

export function gameTexts(texts: LocresTexts): GameTexts {
  const conversations = new Map<string, ConversationLine[]>();
  for (const [key, text] of texts.get("Dialogue") ?? []) {
    const match = DIALOGUE_KEY.exec(key);
    if (!match) continue;
    const lines = conversations.get(match[1]) ?? [];
    lines.push({ number: Number(match[2]), speaker: match[3], text: plainText(text) });
    conversations.set(match[1], lines);
  }
  for (const lines of conversations.values()) lines.sort((a, b) => a.number - b.number);
  return {
    text(namespace, key) {
      const text = texts.get(namespace)?.get(key);
      return text === undefined ? undefined : plainText(text);
    },
    conversation: (id) => conversations.get(conversationPrefix(id)) ?? [],
  };
}

export async function loadGameTexts(io: Io, gameDir: string, language: Language): Promise<GameTexts> {
  const target = `griffin/content/localization/game/${GAME_LOCALE[language]}/game.locres`.toLowerCase();
  const paksDir = joinPath(gameDir, ...PAKS_DIR);
  const paks = (await io.listDir(paksDir))
    .filter((e) => !e.isDir && e.name.toLowerCase().endsWith(".pak"))
    .sort((a, b) => Number(b.name.toLowerCase() === FIRST_PAK) - Number(a.name.toLowerCase() === FIRST_PAK));
  for (const pak of paks) {
    const index = await readPakIndex(io, joinPath(paksDir, pak.name), pak.size, (path) => path === target);
    const bytes = await readPakFile(io, index, target);
    if (bytes) return gameTexts(readLocres(bytes, NAMESPACES));
  }
  throw new Error(`Galactic Racer texts not found for ${GAME_LOCALE[language]}`);
}

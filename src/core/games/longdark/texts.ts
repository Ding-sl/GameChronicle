/** The game's texts: one bundle holds every language, as an object with a text per key. */
import { joinPath, type Io } from "../../io";
import type { Language } from "../../language";
import { BinaryReader, bundleObjects, MONO_BEHAVIOUR } from "./unityBundle";

/** In the install folder. */
export const TEXTS_FILE = ["tld_Data", "StreamingAssets", "Bundles", "Windows", "ui", "localization"];

const GAME_LANGUAGES: Record<Language, string> = {
  fr: "French (France)",
  en: "English",
  "zh-CN": "Simplified Chinese",
  ru: "Russian",
  es: "Spanish (Spain)",
  "pt-BR": "Portuguese (Brazil)",
};

/** Owner, state and script of an object, before its name. */
const NAME_OFFSET = 28;
/** Enough for the longest name of a language. */
const NAME_RANGE = NAME_OFFSET + 64;
/** Flags, tags and date of a text. */
const ENTRY_TAIL_SIZE = 16;

export type GameTexts = Map<string, string>;

export async function loadGameTexts(io: Io, gameDir: string, language: Language): Promise<GameTexts> {
  const objects = bundleObjects(await io.readBytes(joinPath(gameDir, ...TEXTS_FILE)), MONO_BEHAVIOUR);
  const name = GAME_LANGUAGES[language];
  const table = objects.find((object) => object.size > NAME_RANGE && nameOf(object.read(NAME_RANGE)) === name);
  if (!table) throw new Error(`The Long Dark texts without ${name}`);
  return readTable(table.read());
}

/** Empty when it does not fit, which no language's does. */
function nameOf(start: Uint8Array): string {
  const reader = new BinaryReader(start, NAME_OFFSET);
  const length = reader.int32();
  return length > 0 && length <= NAME_RANGE - NAME_OFFSET - 4 ? new TextDecoder().decode(reader.slice(length)) : "";
}

function readTable(data: Uint8Array): GameTexts {
  const reader = new BinaryReader(data, NAME_OFFSET);
  reader.text(); // name
  const texts: GameTexts = new Map();
  for (let count = reader.int32(); count > 0; count--) {
    const key = reader.text();
    const versions = [];
    for (let left = reader.int32(); left > 0; left--) versions.push(reader.text());
    reader.skip(ENTRY_TAIL_SIZE);
    const text = plainText(versions[0] ?? "");
    if (text) texts.set(key, text);
  }
  return texts;
}

/** On one line, a value the game fills in shown as an ellipsis. */
const plainText = (text: string) => text.replace(/\{[^}]*\}/g, "…").replace(/\s+/g, " ").trim();

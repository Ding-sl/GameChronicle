/**
 * What the game's archives say of a save's internal names: dialogues, bosses, equipment,
 * shell memories, places, and their texts in each language. See docs/mortal-shell-2.md.
 */
import { joinPath, type Io } from "../../io";
import type { Language } from "../../language";
import { warn } from "../../warnings";
import { openIoStore, readIoStoreFiles } from "../unreal/ioStore";
import { readLocres } from "../unreal/locres";
import { readPakFile, readPakIndex } from "../unreal/pak";
import { readDialogue, type Dialogue } from "./dialogues";
import { findTexts, nameAt, readPackage, readTextAt, type GamePackage, type TextRef } from "./package";

export const PAKS_DIR = ["MortalShell2", "Content", "Paks"];
const GAME_LOCALE: Record<Language, string> = {
  fr: "fr",
  en: "en",
  "zh-CN": "zh-Hans",
  ru: "ru",
  es: "es",
  "pt-BR": "pt-BR",
};
/** The archive that holds the texts in the known versions; the others are tried after it. */
const FIRST_PAK = "pakchunk0-windows.pak";
const TOC_FILE = /^pakchunk.*\.utoc$/i;

const DIALOGUE_ASSET = /\/Dialogue\/.*\/(Dlg_[^/]+)\.uasset$/i;
/** Records of the characters, bosses included. */
const CHARACTER_RECORD = /\/Characters\/.*\/CD_[^/]+\.uasset$/i;
/** Records of what the player carries. */
const EQUIPMENT_RECORD = /\/Items\/(Weapons|Sidearms|Seals|Shells)\/ID_[^/]+\.uasset$/i;
/** Variants used inside the shell memories, under other names. */
const MEMORY_VARIANT = /_Memor(y|ies)/i;
const MEMORY_TABLE = /\/DT_ShellMemories\.uasset$/i;
const WORLD_MAP = /\/Core_Levels\/L_Core_World_01\.umap$/i;
const PLACE_OBJECT = /^BP_LandingArea/;
const PLACE_TABLE = "ST_Core_LandingAreaNames";
/** Tables whose translations are filed under another name. */
const TRANSLATED_AS: Record<string, string> = {
  [PLACE_TABLE]: "ST_LandingAreaNames",
  ST_Dialogue_Gorf: "ST_GorfDialogues",
};
const translationsOf = (table: string) => TRANSLATED_AS[table] ?? table;
const ENEMY_TAG = /^CharacterId\.Enemy\./;
const EQUIPMENT_TAG = /^(Weapon|CharacterId\.Player\.Shell)\./;
export const SHELL_TABLE = "ST_Core_Shells";
export const NPC_TABLE = "ST_Core_NpcNames";
const ENEMY_TABLES = new Set(["ST_Core_Bosses", "ST_Core_MiniBosses"]);
const EQUIPMENT_TABLES = new Set(["ST_Core_Weapons", "ST_Core_Sidearms", "ST_Core_Seals", SHELL_TABLE]);

export interface ShellMemory {
  title?: TextRef;
  /** A later part of the memory of that title. */
  isSequel?: boolean;
  /** The shell's tag. */
  shell: string;
}

export interface GameData {
  dialogues: Dialogue[];
  /** Names, story tags included, in the dialogues that could not be read. */
  unreadNames: Set<string>;
  /** Names of bosses and equipment, by tag. */
  names: Map<string, TextRef>;
  /** By internal name (`TheRash_1`). */
  memories: Map<string, ShellMemory>;
  places: Map<string, TextRef>;
}

/** A text of the game in one language, without markup; undefined when it has none. */
export type GameTexts = (ref: TextRef | undefined) => string | undefined;

/** Removes the game's markup (`<Bold>…</>`), line breaks, and the dashes left after some names. */
export function plainText(text: string): string {
  return text
    .replace(/<[^<>]*>/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*--\s*$/, "")
    .trim();
}

const refKey = ({ table, key }: TextRef) => `${table}|${key}`;

/**
 * Names given by records to the tags they hold. A record also holds tags of others: the name
 * equal to the tag's last part wins, else the one most records agree on, those with few
 * tags counting more. A tag still in doubt has no name.
 */
export function namesByTag(records: GamePackage[], tagPattern: RegExp, tables: ReadonlySet<string>): Map<string, TextRef> {
  const votes = new Map<string, Map<string, { ref: TextRef; weight: number }>>();
  for (const { names, exports } of records) {
    const tags = names.filter((name) => tagPattern.test(name));
    const text = tags.length > 0 && exports.flatMap((e) => findTexts(e.data, names)).find((t) => tables.has(t.table));
    if (!text) continue;
    const ref = { table: text.table, key: text.key };
    for (const tag of tags) {
      const candidates = votes.get(tag) ?? new Map<string, { ref: TextRef; weight: number }>();
      const weight = (candidates.get(refKey(ref))?.weight ?? 0) + 1 / tags.length;
      candidates.set(refKey(ref), { ref, weight });
      votes.set(tag, candidates);
    }
  }
  const named = new Map<string, TextRef>();
  for (const [tag, candidates] of votes) {
    const sorted = [...candidates.values()].sort((a, b) => b.weight - a.weight);
    const exact = sorted.find((c) => c.ref.key === tag.split(".").pop());
    if (exact) named.set(tag, exact.ref);
    else if (sorted.length === 1 || sorted[0].weight > sorted[1].weight) named.set(tag, sorted[0].ref);
  }
  return named;
}

/**
 * Rows of the table of memories: its name, a mark, its shell, then its title. The later parts
 * of a memory have no title: they follow the row that has it, under the same name.
 */
export function readMemories({ names, exports }: GamePackage): Map<string, ShellMemory> {
  const ROW_MARK = 3;
  const memories = new Map<string, ShellMemory>();
  const titles = new Map<string, TextRef>();
  for (const { data } of exports) {
    for (let at = 0; at + 23 <= data.length; at++) {
      if (data[at + 8] !== 0 || data[at + 9] !== ROW_MARK) continue;
      const row = nameAt(data, at, names);
      const shell = nameAt(data, at + 10, names);
      const title = shell?.startsWith("CharacterId.Player.Shell.") ? readTextAt(data, at + 18, names) : null;
      if (!row || !shell || !title) continue;
      const memory = row.replace(/_\d+$/, "");
      if (title.ref) titles.set(memory, title.ref);
      memories.set(row, title.ref ? { shell, title: title.ref } : { shell, title: titles.get(memory), isSequel: true });
    }
  }
  return memories;
}

/** Each place's object in the world's map holds its internal name and the key of its text. */
export function readPlaces({ names, exports }: GamePackage): Map<string, TextRef> {
  const places = new Map<string, TextRef | null>();
  for (const { name, data } of exports) {
    if (!PLACE_OBJECT.test(name)) continue;
    const text = findTexts(data, names).find((t) => t.table === PLACE_TABLE);
    if (!text) continue;
    const ref = { table: text.table, key: text.key };
    for (let at = 0; at + 8 <= data.length; at++) {
      const id = nameAt(data, at, names);
      if (!id) continue;
      const known = places.get(id);
      // A name shared by several places is no place's own.
      places.set(id, known === undefined || known?.key === ref.key ? ref : null);
    }
  }
  return new Map([...places].filter((entry): entry is [string, TextRef] => entry[1] !== null));
}

function readDialogues(assets: Map<string, Uint8Array>): Pick<GameData, "dialogues" | "unreadNames"> {
  const dialogues: Dialogue[] = [];
  const unreadNames = new Set<string>();
  for (const [path, bytes] of assets) {
    const id = DIALOGUE_ASSET.exec(path)![1];
    const asset = readPackage(bytes);
    try {
      dialogues.push(readDialogue(id, asset));
    } catch (error) {
      warn("texts", "Mortal Shell II dialogue not read", error, id);
      for (const name of asset.names) unreadNames.add(name);
    }
  }
  if (dialogues.length === 0) throw new Error("Mortal Shell II dialogues not read");
  return { dialogues, unreadNames };
}

export async function loadGameData(io: Io, gameDir: string): Promise<GameData> {
  const wanted = [DIALOGUE_ASSET, CHARACTER_RECORD, EQUIPMENT_RECORD, MEMORY_TABLE, WORLD_MAP];
  const dir = joinPath(gameDir, ...PAKS_DIR);
  const files = new Map<string, Uint8Array>();
  for (const entry of await io.listDir(dir)) {
    if (entry.isDir || !TOC_FILE.test(entry.name)) continue;
    const store = await openIoStore(io, joinPath(dir, entry.name), (path) => wanted.some((w) => w.test(path)));
    for (const [path, bytes] of await readIoStoreFiles(io, store)) files.set(path, bytes);
  }
  const matching = (pattern: RegExp) => new Map([...files].filter(([path]) => pattern.test(path)));
  const packages = (pattern: RegExp) => [...matching(pattern)].filter(([path]) => !MEMORY_VARIANT.test(path)).map(([, bytes]) => readPackage(bytes));
  const single = (pattern: RegExp) => {
    const [bytes] = matching(pattern).values();
    if (!bytes) throw new Error(`Mortal Shell II asset not found: ${pattern.source}`);
    return readPackage(bytes);
  };
  return {
    ...readDialogues(matching(DIALOGUE_ASSET)),
    names: new Map([
      ...namesByTag(packages(CHARACTER_RECORD), ENEMY_TAG, ENEMY_TABLES),
      ...namesByTag(packages(EQUIPMENT_RECORD), EQUIPMENT_TAG, EQUIPMENT_TABLES),
    ]),
    memories: readMemories(single(MEMORY_TABLE)),
    places: readPlaces(single(WORLD_MAP)),
  };
}

/** Every table of translations the data refers to. */
function tablesOf({ dialogues, names, memories }: GameData): Set<string> {
  const tables = new Set([PLACE_TABLE, SHELL_TABLE, NPC_TABLE].map(translationsOf));
  const refs = [
    ...dialogues.flatMap((d) => d.nodes.flatMap((n) => [n.line, n.speaker])),
    ...names.values(),
    ...[...memories.values()].map((m) => m.title),
  ];
  for (const ref of refs) if (ref) tables.add(translationsOf(ref.table));
  return tables;
}

export async function loadGameTexts(io: Io, gameDir: string, data: GameData, language: Language): Promise<GameTexts> {
  const target = `mortalshell2/content/localization/game/${GAME_LOCALE[language]}/game.locres`.toLowerCase();
  const dir = joinPath(gameDir, ...PAKS_DIR);
  const paks = (await io.listDir(dir))
    .filter((e) => !e.isDir && e.name.toLowerCase().endsWith(".pak"))
    .sort((a, b) => Number(b.name.toLowerCase() === FIRST_PAK) - Number(a.name.toLowerCase() === FIRST_PAK));
  for (const pak of paks) {
    const index = await readPakIndex(io, joinPath(dir, pak.name), pak.size, (path) => path === target);
    const bytes = await readPakFile(io, index, target);
    if (!bytes) continue;
    const texts = readLocres(bytes, tablesOf(data));
    return (ref) => {
      const text = ref && (texts.get(translationsOf(ref.table))?.get(ref.key) ?? ref.source);
      return (text && plainText(text)) || undefined;
    };
  }
  throw new Error(`Mortal Shell II texts not found for ${GAME_LOCALE[language]}`);
}

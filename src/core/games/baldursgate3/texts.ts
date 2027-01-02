/** The game's texts (`Data\Localization`, `.loca` files). See docs/baldurs-gate-3.md#texts. */
import { joinPath, type Io } from "../../io";
import type { Language } from "../../language";
import { LarianPackage, viewOf } from "./package";

const SIGNATURE = 0x41434f4c; // "LOCA"
const ENTRY_SIZE = 70;
const ID_SIZE = 64;
const LENGTH_AT = 66;
const ENGLISH = "English";
/** Name of the folder, of the archive in it and, in lower case, of the texts. */
const LANGUAGE_FOLDER: Record<Language, string> = {
  fr: "French",
  en: ENGLISH,
  "zh-CN": "Chinese",
  ru: "Russian",
  es: "Spanish",
  "pt-BR": "BrazilianPortuguese",
};

/** Gender a character is addressed with: male, female or neither. */
export type Identity = "M" | "F" | "X";

/** Files of the lines that change with who speaks, then who listens; `%` is the common file, without its extension. */
const VERSION_FILES: Partial<Record<`${Identity}${Identity}`, string>> = {
  MF: "%_to_F",
  MX: "%_M_to_X",
  FM: "Gender/Female/%",
  FF: "Gender/Female/%_to_F",
  FX: "Gender/Female/%_F_to_X",
  XM: "Gender/Neutral/%_X_to_M",
  XF: "Gender/Neutral/%_X_to_F",
  XX: "Gender/Neutral/%_X_to_X",
};

/** A line, said by someone to someone: some languages have several versions of it. */
export interface Speech {
  textId: string;
  speaker: Identity;
  listener: Identity;
}

const utf8 = new TextDecoder();
const latin1 = new TextDecoder("latin1");

/** The texts of these ids in a `.loca` file. */
export function parseLoca(bytes: Uint8Array, wanted: ReadonlySet<string>): Map<string, string> {
  const view = viewOf(bytes);
  if (view.getUint32(0, true) !== SIGNATURE) throw new Error("Not a text table");
  const count = view.getUint32(4, true);
  let at = 12;
  let textAt = view.getUint32(8, true);
  const texts = new Map<string, string>();
  for (let i = 0; i < count; i++, at += ENTRY_SIZE) {
    const length = view.getUint32(at + LENGTH_AT, true);
    if (textAt + length > bytes.length) throw new Error("Text table cut short");
    const id = latin1.decode(bytes.subarray(at, at + ID_SIZE)).replace(/\0.*$/s, "");
    // Texts end with a zero.
    if (wanted.has(id)) texts.set(id, utf8.decode(bytes.subarray(textAt, textAt + length)).replace(/\0+$/, ""));
    textAt += length;
  }
  return texts;
}

/** Where to look for a line, the most precise first: a line that only changes with one of the two is in that one's file. */
const versionsOf = ({ speaker, listener }: Speech) =>
  [VERSION_FILES[`${speaker}${listener}`], VERSION_FILES[`${speaker}M`], VERSION_FILES[`M${listener}`]].filter(
    (file) => file !== undefined,
  );

/** A language's archive; null when it is not installed. */
async function openLanguage(io: Io, gameDir: string, folder: string): Promise<LarianPackage | null> {
  const dir = joinPath(gameDir, "Data", "Localization");
  const path = folder === ENGLISH ? joinPath(dir, `${folder}.pak`) : joinPath(dir, folder, `${folder}.pak`);
  return (await io.exists(path)) ? LarianPackage.open(io, path) : null;
}

/** Texts by id, of each file read. */
type Tables = Map<string, Map<string, string>>;

/**
 * The game's texts in one language, looked up for the ids asked for: the tables hold tens of
 * megabytes. Besides English, the game only installs the language chosen for it.
 */
export class GameTexts {
  private readonly asked = new Set<string>();
  private readonly english: Tables = new Map();
  private readonly translated: Tables = new Map();
  /** One search at a time, so that a table is not read twice at once. */
  private pending: Promise<void> = Promise.resolve();

  private constructor(
    private readonly englishArchive: LarianPackage,
    private readonly archive: LarianPackage | null,
    private readonly folder: string,
    /** The language the texts are in: English when the one asked for is not installed. */
    readonly language: Language,
  ) {}

  static async open(io: Io, gameDir: string, language: Language): Promise<GameTexts> {
    const english = await openLanguage(io, gameDir, ENGLISH);
    if (!english) throw new Error("Missing game texts");
    const folder = LANGUAGE_FOLDER[language];
    const archive = folder === ENGLISH ? null : await openLanguage(io, gameDir, folder);
    return new GameTexts(english, archive, folder, archive ? language : "en");
  }

  /** Looks these ids up; `text` and `speech` only know the ones asked for. */
  async load(ids: Iterable<string>): Promise<void> {
    const wanted = [...ids];
    const search = this.pending.then(() => this.search(new Set(wanted.filter((id) => !this.asked.has(id)))));
    this.pending = search.catch(() => undefined);
    return search;
  }

  /**
   * Whether there is a text is told from the English one, always installed: what an episode
   * holds must not depend on the language.
   */
  text(id: string): string | undefined {
    const english = this.english.get(commonFile(ENGLISH))?.get(id);
    return english && (this.translated.get(commonFile(this.folder))?.get(id) || english);
  }

  /** A line of dialogue, in the version its speaker would say to this listener. */
  speech(line: Speech): string | undefined {
    const common = this.text(line.textId);
    if (!common) return undefined;
    const tables = this.archive ? this.translated : this.english;
    const names = versionsOf(line).map((file) => versionFile(this.archive ? this.folder : ENGLISH, file));
    return names.map((name) => tables.get(name)?.get(line.textId)).find((text) => text) ?? common;
  }

  private async search(ids: Set<string>): Promise<void> {
    if (ids.size === 0) return;
    const english = await readTables(this.englishArchive, ENGLISH, ids);
    const translated = this.archive ? await readTables(this.archive, this.folder, ids) : null;
    addTables(this.english, english);
    if (translated) addTables(this.translated, translated);
    for (const id of ids) this.asked.add(id);
  }
}

const versionFile = (folder: string, file: string) =>
  `Localization/${folder}/${file.replace("%", folder.toLowerCase())}.loca`;
const commonFile = (folder: string) => versionFile(folder, "%");

async function readTables(archive: LarianPackage, folder: string, ids: Set<string>): Promise<Tables> {
  const tables: Tables = new Map([[commonFile(folder), parseLoca(await archive.read(commonFile(folder)), ids)]]);
  for (const file of Object.values(VERSION_FILES).map((version) => versionFile(folder, version))) {
    if (archive.has(file)) tables.set(file, parseLoca(await archive.read(file), ids));
  }
  return tables;
}

function addTables(known: Tables, found: Tables): void {
  for (const [file, texts] of found) known.set(file, new Map([...(known.get(file) ?? []), ...texts]));
}

/** The game's texts (`Localization\<Language>_xml.pak`). See docs/kingdom-come-2.md#texts. */
import { joinPath, type Io } from "../../io";
import type { Language } from "../../language";
import { detached, unescapeXml } from "../xml";
import { ZipArchive } from "./zip";

const LANGUAGE_ARCHIVE: Record<Language, string> = {
  fr: "French_xml.pak",
  en: "English_xml.pak",
  "zh-CN": "Chineses_xml.pak",
  ru: "Russian_xml.pak",
  es: "Spanish_xml.pak",
  "pt-BR": "Portuguese_xml.pak",
};
/** Lines, then quests with the journal and places, then characters. */
export type TextTable = "text_ui_dialog.xml" | "text_ui_quest.xml" | "text_ui_soul.xml";
/** Id, English text, then the text in the archive's language. */
const ROW = /<Row>\s*<Cell>([^<]*)<\/Cell>\s*(?:<Cell>([^<]*)<\/Cell>|<Cell\s*\/>)\s*(?:<Cell>([^<]*)<\/Cell>|<Cell\s*\/>)?/g;
/** `<…>`, `<laughs>`: a note for the actors, or a silence. */
const STAGE_DIRECTION = /^<[^>]*>$/;

/** Opens an archive of the game, whose size the folder listing gives. */
export async function openArchive(io: Io, dir: string, name: string): Promise<ZipArchive> {
  const entry = (await io.listDir(dir)).find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (!entry) throw new Error(`Missing game archive ${name}`);
  return ZipArchive.open(io, joinPath(dir, entry.name), entry.size);
}

/**
 * Whether there is a text is told from the English one, the same in every archive: what an
 * episode holds must not depend on the language.
 */
function spokenText(english = "", translation = ""): string | null {
  const isText = (text: string) => text !== "" && !STAGE_DIRECTION.test(text);
  const source = unescapeXml(english).trim();
  if (!isText(source)) return null;
  const text = unescapeXml(translation).trim();
  return detached(isText(text) ? text : source);
}

/** Texts in one language, looked up for the ids asked for: the tables hold tens of megabytes. */
export class GameTexts {
  private readonly texts = new Map<TextTable, Map<string, string | null>>();
  /** One table at a time, so that the same is not read twice at once. */
  private pending: Promise<void> = Promise.resolve();

  private constructor(private readonly archive: ZipArchive) {}

  static async open(io: Io, gameDir: string, language: Language): Promise<GameTexts> {
    return new GameTexts(await openArchive(io, joinPath(gameDir, "Localization"), LANGUAGE_ARCHIVE[language]));
  }

  /** The texts of these ids; those without any are missing from the answer. */
  async find(table: TextTable, ids: Iterable<string>): Promise<Map<string, string>> {
    const wanted = new Set(ids);
    const load = this.pending.then(() => this.load(table, wanted));
    this.pending = load.then(
      () => undefined,
      () => undefined,
    );
    const known = await load;
    const found = new Map<string, string>();
    for (const id of wanted) {
      const text = known.get(id);
      if (text) found.set(id, text);
    }
    return found;
  }

  private async load(table: TextTable, wanted: Set<string>): Promise<Map<string, string | null>> {
    let known = this.texts.get(table);
    if (!known) this.texts.set(table, (known = new Map()));
    const missing = new Set([...wanted].filter((id) => !known.has(id)));
    if (missing.size === 0) return known;
    const xml = await this.archive.readText(table);
    this.archive.release();
    if (xml === null) throw new Error(`Missing text table ${table}`);
    for (const [, id, english, translation] of xml.matchAll(ROW)) {
      if (!missing.has(id)) continue;
      known.set(detached(id), spokenText(english, translation));
      missing.delete(id);
      if (missing.size === 0) break;
    }
    for (const id of missing) known.set(id, null);
    return known;
  }
}

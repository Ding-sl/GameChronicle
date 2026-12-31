/**
 * The game's plugins and their texts, read by parts: Starfield.esm alone takes 1.5 GB, its
 * quests 45 MB. See docs/starfield.md#the-games-files.
 */
import { joinPath, type DirEntry, type Io } from "../../io";
import type { Language } from "../../language";
import { LIGHT_INDEX, MEDIUM_INDEX, type FormKey } from "../bethesda/forms";
import {
  parsePluginHeader,
  readRecordAt,
  RECORD_HEADER_SIZE,
  typeAt,
  zstring,
  type PluginHeader,
  type PluginRecord,
} from "../bethesda/plugin";
import { parseStrings } from "../bethesda/strings";
import { Ba2Archive } from "./ba2";

/** The game has no Russian. */
const TEXT_LANGUAGE: Record<Language, string> = { fr: "fr", en: "en", "zh-CN": "zhhans", ru: "en", es: "es", "pt-BR": "ptbr" };
const ENGLISH = "en";

/** Language of the texts read for a language of the app. */
export const languageOfTexts = (language: Language): Language => (TEXT_LANGUAGE[language] === ENGLISH ? "en" : language);

/** Tables of texts: names, journal entries, lines. */
export type TextKind = "strings" | "dlstrings" | "ilstrings";

/** Each kind of plugin is numbered apart in the form ids. */
type PluginKind = "full" | "medium" | "light";
const FLAG_LIGHT = 0x100;
const FLAG_MEDIUM = 0x400;
const OBJECT_BITS: Record<PluginKind, number> = { full: 24, medium: 16, light: 12 };

export interface PlacedRecord {
  type: string;
  at: number;
  /** Form ids of the quest and of the topic it is in, for scenes and lines. */
  quest: number;
  topic: number;
}

const QUEST_CHILDREN = 10;
const TOPIC_CHILDREN = 7;

interface GroupRecords {
  bytes: Uint8Array;
  /** By form id, as written in the plugin. */
  records: Map<number, PlacedRecord>;
}

const NO_RECORDS: GroupRecords = { bytes: new Uint8Array(), records: new Map() };

/**
 * Every record of a top-level group, with the quest and the topic around it. The errors of this
 * file never name the plugin: the copied diagnostics would tell which mods are installed.
 */
function indexGroup(bytes: Uint8Array): GroupRecords {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const records = new Map<number, PlacedRecord>();
  const walk = (start: number, end: number, quest: number, topic: number): void => {
    let p = start;
    while (p + RECORD_HEADER_SIZE <= end) {
      const size = view.getUint32(p + 4, true);
      const type = typeAt(bytes, p);
      const next = type === "GRUP" ? p + size : p + RECORD_HEADER_SIZE + size;
      if (next > end || next < p + RECORD_HEADER_SIZE) throw new Error("Malformed group in a plugin");
      if (type === "GRUP") {
        const label = view.getUint32(p + 8, true);
        const kind = view.getUint32(p + 12, true);
        walk(p + RECORD_HEADER_SIZE, next, kind === QUEST_CHILDREN ? label : quest, kind === TOPIC_CHILDREN ? label : topic);
      } else {
        records.set(view.getUint32(p + 12, true), { type, at: p, quest, topic });
      }
      p = next;
    }
  };
  walk(RECORD_HEADER_SIZE, bytes.length, 0, 0);
  return { bytes, records };
}

export class PluginFile {
  private readonly groups = new Map<string, Promise<GroupRecords>>();
  private places: Promise<Map<string, { at: number; size: number }>> | null = null;

  private constructor(
    private readonly io: Io,
    private readonly path: string,
    readonly name: string,
    private readonly fileSize: number,
    private readonly header: PluginHeader,
    private readonly kind: PluginKind,
    /** Masters of each kind, in order: their position there is their index in form ids. */
    private readonly masters: Record<PluginKind, string[]>,
  ) {}

  /** `kindOf`: of a master, from its own header. */
  static async open(io: Io, dir: string, file: DirEntry, kindOf: (master: string) => Promise<PluginKind>): Promise<PluginFile> {
    const path = joinPath(dir, file.name);
    const header = await readPluginHeader(io, path);
    const masters: Record<PluginKind, string[]> = { full: [], medium: [], light: [] };
    for (const master of header.masters) masters[await kindOf(master)].push(master);
    return new PluginFile(io, path, file.name, file.size, header, kindFromFlags(header.flags), masters);
  }

  get isLocalized(): boolean {
    return this.header.isLocalized;
  }

  private async groupPlaces(): Promise<Map<string, { at: number; size: number }>> {
    const places = new Map<string, { at: number; size: number }>();
    let at = this.header.size;
    while (at < this.fileSize) {
      const start = await this.io.readBytes(this.path, RECORD_HEADER_SIZE, at);
      if (start.length < RECORD_HEADER_SIZE || typeAt(start, 0) !== "GRUP") throw new Error("Malformed plugin");
      const size = new DataView(start.buffer, start.byteOffset).getUint32(4, true);
      if (size < RECORD_HEADER_SIZE) throw new Error("Malformed plugin");
      places.set(typeAt(start, 8), { at, size });
      at += size;
    }
    return places;
  }

  private async readGroup(type: string): Promise<GroupRecords> {
    this.places ??= this.groupPlaces();
    const place = (await this.places).get(type);
    if (!place) return NO_RECORDS;
    const bytes = await this.io.readBytes(this.path, place.size, place.at);
    if (bytes.length < place.size) throw new Error("Plugin cut short");
    return indexGroup(bytes);
  }

  /** Records of a top-level group ("QUST", "NPC_"…), by form id; none without that group. */
  group(type: string): Promise<GroupRecords> {
    let group = this.groups.get(type);
    if (!group) this.groups.set(type, (group = this.readGroup(type)));
    return group;
  }

  async record(group: string, formId: number): Promise<PluginRecord | null> {
    const { bytes, records } = await this.group(group);
    const place = records.get(formId);
    return place ? readRecordAt(bytes, place.at) : null;
  }

  /** Plugin and object id of a form id written in this plugin. */
  keyOf(formId: number): FormKey {
    const top = formId >>> 24;
    const kind: PluginKind = top === LIGHT_INDEX ? "light" : top === MEDIUM_INDEX ? "medium" : "full";
    const bits = OBJECT_BITS[kind];
    const index = kind === "full" ? top : (formId & 0xffffff) >>> bits;
    return { plugin: this.masters[kind][index] ?? this.name, objectId: formId & ((1 << bits) - 1) };
  }

  /** Form id a form has in this plugin; undefined when it is of a plugin unknown to it. */
  formIdOf({ plugin, objectId }: FormKey): number | undefined {
    const name = plugin.toLowerCase();
    const at = (kind: PluginKind, index: number) => {
      const top = kind === "light" ? LIGHT_INDEX << 24 : kind === "medium" ? MEDIUM_INDEX << 24 : 0;
      return (top | (index << OBJECT_BITS[kind]) | objectId) >>> 0;
    };
    if (name === this.name.toLowerCase()) return at(this.kind, this.masters[this.kind].length);
    for (const kind of ["full", "medium", "light"] as const) {
      const index = this.masters[kind].findIndex((m) => m.toLowerCase() === name);
      if (index >= 0) return at(kind, index);
    }
    return undefined;
  }
}

const kindFromFlags = (flags: number): PluginKind => (flags & FLAG_LIGHT ? "light" : flags & FLAG_MEDIUM ? "medium" : "full");

async function readPluginHeader(io: Io, path: string): Promise<PluginHeader> {
  const start = await io.readBytes(path, RECORD_HEADER_SIZE);
  if (start.length < RECORD_HEADER_SIZE || typeAt(start, 0) !== "TES4") throw new Error("Not a plugin");
  const size = RECORD_HEADER_SIZE + new DataView(start.buffer, start.byteOffset).getUint32(4, true);
  const bytes = await io.readBytes(path, size);
  if (bytes.length < size) throw new Error("Plugin cut short");
  return parsePluginHeader("The file", bytes);
}

const stemOf = (plugin: string) => plugin.replace(/\.[^.]+$/, "");

/** The game's Data folder as it is now: opened for one reading, then forgotten. */
export class GameFiles {
  private readonly plugins = new Map<string, Promise<PluginFile | null>>();
  private readonly tables = new Map<string, Promise<Map<number, string> | null>>();
  private readonly archives = new Map<string, Promise<Ba2Archive>>();

  private constructor(
    private readonly io: Io,
    private readonly dir: string,
    private readonly files: Map<string, DirEntry>,
    private readonly looseTexts: Map<string, DirEntry>,
    private readonly language: Language,
  ) {}

  static async open(io: Io, dir: string, language: Language): Promise<GameFiles> {
    const byName = (entries: DirEntry[]) => new Map(entries.filter((e) => !e.isDir).map((e) => [e.name.toLowerCase(), e]));
    const stringsDir = joinPath(dir, "Strings");
    const loose = (await io.exists(stringsDir)) ? await io.listDir(stringsDir) : [];
    return new GameFiles(io, dir, byName(await io.listDir(dir)), byName(loose), language);
  }

  /** Changes when a game update or a mod manager replaces the plugin or its texts; null without the plugin. */
  signature(plugin: string): string | null {
    const name = plugin.toLowerCase();
    if (!this.files.has(name)) return null;
    const stem = stemOf(name);
    const own = [
      ...[name, ...archiveNames(stem)].flatMap((n) => this.files.get(n) ?? []),
      ...[...this.looseTexts].filter(([n]) => n.startsWith(`${stem}_`)).map(([, e]) => e),
    ];
    return own.map((e) => `${e.name}:${e.size}:${e.mtimeMs}`).join("|");
  }

  /** Null when the Data folder has no such plugin. */
  plugin(name: string): Promise<PluginFile | null> {
    const key = name.toLowerCase();
    let plugin = this.plugins.get(key);
    if (!plugin) {
      const file = this.files.get(key);
      plugin = file ? PluginFile.open(this.io, this.dir, file, (master) => this.kindOf(master)) : Promise.resolve(null);
      this.plugins.set(key, plugin);
    }
    return plugin;
  }

  private async kindOf(plugin: string): Promise<PluginKind> {
    const file = this.files.get(plugin.toLowerCase());
    // Without its master, the game itself does not load a plugin.
    if (!file) throw new Error("A plugin needs another one that is not installed");
    return kindFromFlags((await readPluginHeader(this.io, joinPath(this.dir, file.name))).flags);
  }

  /**
   * The text of a field, in the language or in English; null when it is empty. Only the English
   * text says whether there is one, so that the language changes nothing of what is told.
   */
  async text(plugin: PluginFile, field: Uint8Array | undefined, kind: TextKind, language = this.language): Promise<string | null> {
    if (!field) return null;
    if (!plugin.isLocalized) return zstring(field).trim() || null;
    if (field.length < 4) return null;
    const id = new DataView(field.buffer, field.byteOffset).getUint32(0, true);
    if (id === 0) return null;
    const english = (await this.table(plugin.name, ENGLISH, kind))?.get(id)?.trim();
    if (!english) return null;
    const code = TEXT_LANGUAGE[language];
    return (code !== ENGLISH && (await this.table(plugin.name, code, kind))?.get(id)?.trim()) || english;
  }

  private table(plugin: string, language: string, kind: TextKind): Promise<Map<number, string> | null> {
    const name = `${stemOf(plugin).toLowerCase()}_${language}.${kind}`;
    let table = this.tables.get(name);
    if (!table) this.tables.set(name, (table = this.readTable(plugin, language, kind, name)));
    return table;
  }

  private async readTable(plugin: string, language: string, kind: TextKind, name: string): Promise<Map<number, string> | null> {
    const bytes = await this.readTextFile(plugin, name);
    if (bytes) return parseStrings(bytes, kind !== "strings");
    // A mod may come without some languages; the game's own English texts are always there.
    if (language === ENGLISH && plugin.toLowerCase() === MAIN_PLUGIN) throw new Error("The game's English texts were not found");
    return null;
  }

  private async readTextFile(plugin: string, name: string): Promise<Uint8Array | null> {
    const loose = this.looseTexts.get(name);
    if (loose) return this.io.readBytes(joinPath(this.dir, "Strings", loose.name));
    for (const archiveName of archiveNames(stemOf(plugin).toLowerCase())) {
      const file = this.files.get(archiveName);
      if (!file) continue;
      let archive = this.archives.get(archiveName);
      if (!archive) this.archives.set(archiveName, (archive = Ba2Archive.open(this.io, joinPath(this.dir, file.name))));
      const bytes = await (await archive).read(`strings/${name}`);
      if (bytes) return bytes;
    }
    return null;
  }
}

export const MAIN_PLUGIN = "starfield.esm";
/** Archives that may hold a plugin's texts. */
const archiveNames = (stem: string) => [`${stem} - localization.ba2`, `${stem} - main.ba2`];

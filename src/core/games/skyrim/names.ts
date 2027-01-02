/**
 * Real names for the speakers and places of Dialogue History, read from the game's own
 * data: the save's form table, the plugins, their localized .strings (loose or in BSA
 * archives) and the translations of Dynamic String Distributor (DSD).
 *
 * Dialogue History stores references as save RefIDs: 3 bytes whose top 2 bits give the
 * kind. 0: 1-based index into the save's form id table; 1: form of the first plugin
 * (Skyrim.esm); 2: form created during play (no record in any plugin).
 * Speakers are placed references (ACHR) whose base (NAME) is an NPC_ with a FULL name;
 * places are LCTN or CELL records with a FULL name.
 */
import { joinPath, type DirEntry, type Io } from "../../io";
import { sha256 } from "../../store";
import type { DialogueEntry } from "../../types";
import { formOfRefId, keyOf, REF_FORM_TABLE, type FormKey, type FormTables } from "../bethesda/forms";
import { originOf, ownRecordType, parsePlugin, readRecord, zstring, type Plugin, type PluginRecord } from "../bethesda/plugin";
import { parseStrings } from "../bethesda/strings";
import { findSteamGame } from "../steam";
import { readBsaFile } from "./bsa";
import { parseSaveTables } from "./saveFile";
import { warn } from "../../warnings";

export interface NameSources {
  /** The game's Data folder. */
  dataDir: string;
  /** Lower-case game language, as in the .strings file names ("french"). */
  language: string;
  /** Latest .ess of the character; needed for references to forms added by mods. */
  savePath?: string;
}

interface NamesCache {
  version: number;
  signature: string;
  /** "plugin|objectId" -> name, or null when the record has none. */
  names: Record<string, string | null>;
  /** DSD files not understood whole when the names were read, by path in its folder, as `stampOf` them. */
  damaged?: Record<string, string>;
}

const CACHE_VERSION = 1;
const FIRST_PLUGIN = "Skyrim.esm";
const INTERFACE_ARCHIVE = "Skyrim - Interface.bsa";
const DSD_DIR = ["SKSE", "Plugins", "DynamicStringDistributor"];
const PLUGIN_FILE = /\.es[mpl]$/i;
const MASTER_FILE = /\.esm$/i;
/** What names are read from in the Data folder itself. */
const NAMES_FILE = /\.(es[mpl]|bsa)$/i;
/** Records a save's place EditorID can point to: interior cells and worldspaces. */
const PLACE_TYPES = new Set(["CELL", "WRLD"]);
/** What the game shows, and puts in save headers, for a place without a name. */
export const UNNAMED_PLACE = "???";
/** DSD entry type of quest objective texts; their "index" is the objective's. */
const OBJECTIVE_TYPE = "QUST NNAM";
/** References, templates: how many records to follow before giving up. */
const MAX_DEPTH = 4;

/** Plugin and object id a RefID ("42BF9E") points to; null for created or unknown forms. */
export function refIdToForm(refId: string, tables?: FormTables): FormKey | null {
  const value = parseInt(refId, 16);
  if (refId.length !== 6 || Number.isNaN(value)) return null;
  return formOfRefId(value, tables, FIRST_PLUGIN);
}

/** A failure, with the file to repair: a name may come from another plugin than the one asked about. */
class UnreadableFile extends Error {
  constructor(
    readonly file: string,
    readonly reason: unknown,
  ) {
    super(`Unreadable ${file}`);
  }
}

const inFile = <T>(file: string, reading: Promise<T>): Promise<T> =>
  reading.catch((error: unknown) => {
    throw error instanceof UnreadableFile ? error : new UnreadableFile(file, error);
  });

/** What tells that a file was replaced, without reading it. */
const stampOf = ({ size, mtimeMs }: DirEntry) => `${size}:${mtimeMs}`;

/** What to answer this time only, as something else could not be read: the next time may tell otherwise. */
class Unsure {
  constructor(readonly text: string | null) {}
}

type Read = string | null | Unsure;

const textOf = (read: Read) => (read instanceof Unsure ? read.text : read);

interface StringTable {
  texts: Map<number, string>;
  /** Why an archive that comes before could not be opened this time: it may hold the same table, with other texts. */
  outOfReach?: unknown;
}

interface NpcCounts {
  byName: Map<string, number>;
  /** False when the name of an NPC could not be read. */
  isWhole: boolean;
  /** False when the name of an NPC is `Unsure`. */
  isSure: boolean;
}

/** Reads plugins, strings and translations on demand, each at most once. */
class NameReader {
  private plugins = new Map<string, Promise<Plugin | null>>();
  private strings = new Map<string, Promise<StringTable | null>>();
  private translations = new Map<string, Promise<Map<string, string>>>();
  private npcCounts = new Map<string, Promise<NpcCounts>>();
  /** Files warned about: every save asks for the same names. */
  private unreadable = new Set<string>();
  /** See `NamesCache.damaged`. */
  readonly damaged: Record<string, string> = {};

  constructor(
    private io: Io,
    private sources: NameSources,
    /** Lower-case plugin name -> DSD folder name. */
    private dsdFolders: Map<string, string>,
  ) {}

  /** One warning per file. */
  warnOnce(error: unknown, plugin: string): void {
    const { file, reason } = error instanceof UnreadableFile ? error : new UnreadableFile(plugin, error);
    const key = file.toLowerCase();
    if (!this.unreadable.has(key)) warn("names", "Unreadable game file", reason, file);
    this.unreadable.add(key);
  }

  async name(form: FormKey, depth = 0): Promise<Read> {
    if (depth > MAX_DEPTH) return null;
    const plugin = await this.plugin(form.plugin);
    const record = plugin && (await inFile(form.plugin, readRecord(plugin, form.objectId)));
    if (!plugin || !record) return null;
    const field = (type: string) => record.subrecords.find((s) => s.type === type)?.data;

    const base = field("NAME");
    if ((record.type === "ACHR" || record.type === "REFR") && base) {
      return this.name(originOf(plugin, new DataView(base.buffer, base.byteOffset).getUint32(0, true)), depth + 1);
    }
    const name = (await this.translation(form, record)) ?? (await this.text(plugin, field("FULL")));
    if (name) return name;
    // NPCs built from a template may take their name from it.
    const template = field("TPLT");
    if (record.type === "NPC_" && template) {
      return this.name(originOf(plugin, new DataView(template.buffer, template.byteOffset).getUint32(0, true)), depth + 1);
    }
    return null;
  }

  /**
   * Name of an actor when no other NPC of the plugin that defines it has the same: a
   * character's own ("Ralof"), not that of a kind ("Wolf"). null otherwise.
   */
  async properName(form: FormKey): Promise<Read> {
    const npc = await this.npcOf(form);
    const name = npc && textOf(await this.name(npc));
    if (!name) return null;
    const { byName, isWhole, isSure } = await this.npcNames(npc.plugin);
    const proper = byName.get(name) === 1 ? name : null;
    // A name that is missing can only be one more of those: two that are the same stay so.
    return isSure && (isWhole || !proper) ? proper : new Unsure(proper);
  }

  /** The NPC_ record a placed actor is made from. */
  private async npcOf(form: FormKey, depth = 0): Promise<FormKey | null> {
    if (depth > MAX_DEPTH) return null;
    const plugin = await this.plugin(form.plugin);
    const record = plugin && (await inFile(form.plugin, readRecord(plugin, form.objectId)));
    if (!plugin || !record) return null;
    if (record.type === "NPC_") return form;
    const base = record.type === "ACHR" ? record.subrecords.find((s) => s.type === "NAME")?.data : undefined;
    return base ? this.npcOf(originOf(plugin, new DataView(base.buffer, base.byteOffset).getUint32(0, true)), depth + 1) : null;
  }

  /** How many NPCs a plugin defines under each name: a second or so for Skyrim.esm. */
  private npcNames(pluginName: string): Promise<NpcCounts> {
    const key = pluginName.toLowerCase();
    if (!this.npcCounts.has(key)) this.npcCounts.set(key, this.countNpcNames(pluginName));
    return this.npcCounts.get(key)!;
  }

  private async countNpcNames(pluginName: string): Promise<NpcCounts> {
    const byName = new Map<string, number>();
    let isWhole = true;
    let isSure = true;
    const plugin = await this.plugin(pluginName);
    for (const objectId of plugin?.ownRecords.keys() ?? []) {
      if (ownRecordType(plugin!, objectId) !== "NPC_") continue;
      try {
        const read = await this.name({ plugin: pluginName, objectId });
        const name = textOf(read);
        if (name) byName.set(name, (byName.get(name) ?? 0) + 1);
        if (read instanceof Unsure) isSure = false;
      } catch (error) {
        // It may take its name from a damaged mod: the others keep theirs.
        this.warnOnce(error, pluginName);
        isWhole = false;
      }
    }
    return { byName, isWhole, isSure };
  }

  private plugin(name: string): Promise<Plugin | null> {
    const key = name.toLowerCase();
    if (!this.plugins.has(key)) {
      const path = joinPath(this.sources.dataDir, name);
      this.plugins.set(
        key,
        inFile(name, this.io.exists(path).then(async (found) => (found ? parsePlugin(name, await this.io.readBytes(path)) : null))),
      );
    }
    return this.plugins.get(key)!;
  }

  /** Display text of a quest objective: DSD translation, else the NNAM after its QOBJ. */
  async objective(form: FormKey, index: number): Promise<Read> {
    const translated = await this.translated(form, `${OBJECTIVE_TYPE}|${form.objectId}|${index}`);
    if (translated) return translated;
    const plugin = await this.plugin(form.plugin);
    const record = plugin && (await inFile(form.plugin, readRecord(plugin, form.objectId)));
    if (!plugin || record?.type !== "QUST") return null;
    let current: number | null = null;
    for (const { type, data } of record.subrecords) {
      if (type === "QOBJ") current = new DataView(data.buffer, data.byteOffset).getUint16(0, true);
      else if (type === "NNAM" && current === index) return this.text(plugin, data);
    }
    return null;
  }

  /**
   * The CELL or WRLD record each EditorID (lower case) is defined by, found by scanning
   * the plugins of the Data folder, masters first, until all are found. Reads the whole
   * folder in the worst case (seconds), so callers cache the result. `isWhole` is false when a
   * file could not be read this time, held by another program maybe: a place not found may be in
   * it. A damaged one reads the same until it changes, and the cache is then made again.
   */
  async findPlaces(editorIds: Set<string>): Promise<{ found: Map<string, FormKey>; isWhole: boolean }> {
    const found = new Map<string, FormKey>();
    const wanted = new Set(editorIds);
    const { dataDir } = this.sources;
    const files = (await this.io.listDir(dataDir))
      .filter((e) => !e.isDir && PLUGIN_FILE.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => Number(!MASTER_FILE.test(a)) - Number(!MASTER_FILE.test(b)));
    let isWhole = true;
    for (const name of files) {
      if (wanted.size === 0) break;
      const bytes = await orWarn(this.io.readBytes(joinPath(dataDir, name)), name);
      if (!bytes) {
        isWhole = false;
        continue;
      }
      let plugin: Plugin;
      try {
        // Not kept in `plugins`: that would hold the whole Data folder in memory.
        plugin = parsePlugin(name, bytes);
      } catch (error) {
        warn("names", "Unreadable plugin", error, name);
        continue;
      }
      for (const objectId of plugin.ownRecords.keys()) {
        if (!PLACE_TYPES.has(ownRecordType(plugin, objectId) ?? "")) continue;
        const record = await orWarn(readRecord(plugin, objectId), name);
        const editorId = record?.subrecords.find((s) => s.type === "EDID");
        const key = editorId && zstring(editorId.data).toLowerCase();
        if (key && wanted.delete(key)) found.set(key, { plugin: name, objectId });
      }
    }
    return { found, isWhole };
  }

  /** Text field (FULL, NNAM…): inline, or a string id in localized plugins. */
  private async text(plugin: Plugin, field: Uint8Array | undefined): Promise<Read> {
    if (!field || field.length === 0) return null;
    if (!plugin.isLocalized) return zstring(field) || null;
    const id = new DataView(field.buffer, field.byteOffset).getUint32(0, true);
    const table = await this.stringsOf(plugin.name);
    const text = table?.texts.get(id) || null;
    if (!table?.outOfReach) return text;
    // Missing here, it may be in the archive out of reach.
    if (!text) throw table.outOfReach;
    return new Unsure(text);
  }

  /** Loose Strings folder first, then the interface archive, then the plugin's own archive. */
  private stringsOf(pluginName: string): Promise<StringTable | null> {
    const stem = pluginName.replace(PLUGIN_FILE, "");
    const file = `${stem}_${this.sources.language}.strings`;
    const key = file.toLowerCase();
    if (!this.strings.has(key)) {
      const { dataDir } = this.sources;
      const load = async (): Promise<StringTable | null> => {
        const loose = joinPath(dataDir, "Strings", file);
        if (await this.io.exists(loose)) return { texts: await inFile(file, this.io.readBytes(loose).then(parseStrings)) };
        let failure: unknown;
        let outOfReach: unknown;
        for (const archive of [INTERFACE_ARCHIVE, `${stem}.bsa`]) {
          const path = joinPath(dataDir, archive);
          if (!(await this.io.exists(path))) continue;
          // Held by another program for instance, and not damaged: a damaged one reads the same until it changes, and the
          // cache is then made again.
          let isOpened = true;
          const readBytes: Io["readBytes"] = (...args) =>
            this.io.readBytes(...args).catch((error: unknown) => {
              isOpened = false;
              throw error;
            });
          try {
            const bytes = await inFile(archive, readBsaFile({ readBytes }, path, `strings\\${file}`));
            if (bytes) return { texts: await inFile(archive, Promise.resolve(bytes).then(parseStrings)), outOfReach };
          } catch (error) {
            // The table may be in the next one.
            this.warnOnce(error, archive);
            failure ??= error;
            if (!isOpened) outOfReach ??= error;
          }
        }
        if (failure) throw failure;
        return null;
      };
      this.strings.set(key, load());
    }
    return this.strings.get(key)!;
  }

  /** DSD text of the record's name, from the folder of the plugin that defines it. */
  private translation(form: FormKey, record: PluginRecord): Promise<string | null> {
    return this.translated(form, `${record.type} FULL|${form.objectId}`);
  }

  private async translated(form: FormKey, key: string): Promise<string | null> {
    const plugin = form.plugin.toLowerCase();
    if (!this.translations.has(plugin)) this.translations.set(plugin, this.loadTranslations(form.plugin));
    return (await this.translations.get(plugin)!).get(key) ?? null;
  }

  private async loadTranslations(plugin: string): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const folderName = this.dsdFolders.get(plugin.toLowerCase());
    if (!folderName) return out;
    const folder = joinPath(this.sources.dataDir, ...DSD_DIR, folderName);
    for (const file of await this.io.listDir(folder)) {
      if (file.isDir || !file.name.toLowerCase().endsWith(".json")) continue;
      const doWithout = (message: string, error: unknown) => {
        warn("names", message, error, file.name);
        this.damaged[joinPath(folderName, file.name)] = stampOf(file);
      };
      const text = await inFile(file.name, this.io.readText(joinPath(folder, file.name)));
      // Out of reach since the list: what would be read without it must not be kept.
      if (text === null) throw new UnreadableFile(file.name, new Error("File not found"));
      let entries: unknown;
      try {
        entries = JSON.parse(text.replace(/^\uFEFF/, ""));
      } catch (error) {
        doWithout("Unreadable DSD translation", error);
        continue;
      }
      if (!Array.isArray(entries)) {
        doWithout("Malformed DSD translation", new Error("Not a list"));
        continue;
      }
      const wanted = entries.filter((entry) => isWantedType((entry as Partial<Translation> | null)?.type));
      const understood = wanted.filter(isTranslation);
      if (understood.length < wanted.length) doWithout("Malformed DSD translation", new Error("Entry not understood"));
      for (const e of understood) {
        const isObjective = e.type === OBJECTIVE_TYPE;
        if (!e.string) continue;
        const [hex, owner] = e.form_id.split("|");
        if (owner?.toLowerCase() !== plugin.toLowerCase()) continue;
        const objectId = parseInt(hex, 16) & 0xffffff;
        out.set(isObjective ? `${e.type}|${objectId}|${e.index}` : `${e.type}|${objectId}`, e.string);
      }
    }
    return out;
  }
}

interface Translation {
  /** "00000802|Fjell.esp" */
  form_id: string;
  type: string;
  /** Empty for a text left as it is. */
  string: string;
  index?: number;
}

/** Names and objectives: the other texts of a translation are not read. */
const isWantedType = (type: unknown) => typeof type === "string" && (type.endsWith(" FULL") || type === OBJECTIVE_TYPE);

const RECORD_ID = /^(?:0x)?[0-9a-f]+\|[^|]+$/i;

const isTranslation = (entry: Partial<Translation>): entry is Translation =>
  typeof entry.form_id === "string" &&
  RECORD_ID.test(entry.form_id) &&
  typeof entry.string === "string" &&
  (entry.type !== OBJECTIVE_TYPE || typeof entry.index === "number");

/** A file or record that cannot be read must not stop the search: undefined, with a warning. */
function orWarn<T>(reading: Promise<T>, plugin: string): Promise<T | undefined> {
  return reading.catch((error: unknown) => {
    warn("names", "Unreadable plugin", error, plugin);
    return undefined;
  });
}

async function listDirIfExists(io: Io, path: string) {
  return (await io.exists(path)) ? io.listDir(path) : [];
}

/**
 * Whether these files of DSD's folder are still as they were. One repaired in place leaves the date
 * of its folder alone, and going through every translation each time could take long.
 */
async function areStillDamaged(io: Io, dsdDir: string, damaged: Record<string, string>): Promise<boolean> {
  const checks = Object.entries(damaged).map(async ([path, stamp]) => {
    const [folder, name] = path.split("\\");
    const files = await listDirIfExists(io, joinPath(dsdDir, folder)).catch(() => []);
    return files.some((file) => file.name === name && stampOf(file) === stamp);
  });
  return (await Promise.all(checks)).every(Boolean);
}

/**
 * Names and objective texts of records, cached in the app data while the plugins, their
 * archives, their translations and the language stay the same. Call `save` when done.
 */
export class GameNames {
  private isChanged = false;

  private constructor(
    private io: Io,
    private cachePath: string,
    private cache: NamesCache,
    private reader: NameReader,
  ) {}

  /** null when the Data folder holds no Skyrim.esm. */
  static async open(io: Io, sources: NameSources): Promise<GameNames | null> {
    const { dataDir } = sources;
    if (!(await io.exists(joinPath(dataDir, FIRST_PLUGIN)))) return null;
    const dsdDir = joinPath(dataDir, ...DSD_DIR);
    const dsdEntries = await listDirIfExists(io, dsdDir);
    const dsdFolders = new Map(dsdEntries.filter((e) => e.isDir).map((e) => [e.name.toLowerCase(), e.name]));
    const filesOf = (entries: DirEntry[]) => entries.filter((e) => !e.isDir).map((e) => `${e.name.toLowerCase()}:${stampOf(e)}`).sort();
    const files = filesOf((await io.listDir(dataDir)).filter((e) => NAMES_FILE.test(e.name)));
    const looseEntries = await listDirIfExists(io, joinPath(dataDir, "Strings")).catch((error: unknown) => {
      warn("names", "Folder of the loose texts not listed", error);
      return [];
    });
    const loose = filesOf(looseEntries);
    const signature = await sha256(
      JSON.stringify([CACHE_VERSION, sources.language, files, loose, dsdEntries.map((e) => `${e.name}:${e.mtimeMs}`).sort()]),
    );
    const cachePath = joinPath(io.dataDir, "cache", "skyrim-se-names.json");
    let cache: NamesCache = { version: CACHE_VERSION, signature, names: {} };
    try {
      const stored = JSON.parse((await io.readText(cachePath)) ?? "null") as NamesCache | null;
      if (stored?.version === CACHE_VERSION && stored.signature === signature && (await areStillDamaged(io, dsdDir, stored.damaged ?? {}))) cache = stored;
    } catch (error) {
      warn("cache", "Unreadable name cache; it will be rebuilt", error);
    }
    return new GameNames(io, cachePath, cache, new NameReader(io, sources, dsdFolders));
  }

  /** null for a record without a name, undefined when a file it takes it from cannot be read. */
  name(form: FormKey): Promise<string | null | undefined> {
    return this.cached(form, keyOf(form), () => this.reader.name(form));
  }

  /** Name of an actor that is a character's own, shared by no other NPC; else as `name`. */
  properName(form: FormKey): Promise<string | null | undefined> {
    return this.cached(form, `proper:${keyOf(form)}`, () => this.reader.properName(form));
  }

  objective(form: FormKey, index: number): Promise<string | null | undefined> {
    return this.cached(form, `${keyOf(form)}#${index}`, () => this.reader.objective(form, index));
  }

  /**
   * Display names of places known only by EditorID (the cell part of a save's file name).
   * null for a place without a name ("???") or found in no plugin, and nothing for one whose
   * plugin cannot be read. EditorIDs not yet in
   * the cache cost one scan of the plugins, shared by all of them.
   */
  async placeNames(editorIds: string[]): Promise<Map<string, string | null>> {
    const key = (editorId: string) => `place:${editorId.toLowerCase()}`;
    const missing = new Set(editorIds.filter((id) => !(key(id) in this.cache.names)).map((id) => id.toLowerCase()));
    /** Named from a text to use this time only: its record is not in the cache either. */
    const unsure: NamesCache["names"] = {};
    if (missing.size > 0) {
      const { found, isWhole } = await this.reader.findPlaces(missing);
      for (const editorId of missing) {
        const form = found.get(editorId);
        if (!form && !isWhole) continue;
        const name = form ? await this.name(form) : null;
        // Not read this time: it is looked for again the next one.
        if (name === undefined) continue;
        const place = name && name !== UNNAMED_PLACE ? name : null;
        if (form && !(keyOf(form) in this.cache.names)) unsure[key(editorId)] = place;
        else {
          this.cache.names[key(editorId)] = place;
          this.isChanged = true;
        }
      }
    }
    const known = { ...this.cache.names, ...unsure };
    return new Map(editorIds.filter((id) => key(id) in known).map((id) => [id, known[key(id)]]));
  }

  async save(): Promise<void> {
    const damaged = { ...this.cache.damaged, ...this.reader.damaged };
    if (this.isChanged) await this.io.writeText(this.cachePath, JSON.stringify({ ...this.cache, damaged }));
    this.isChanged = false;
  }

  /** One damaged mod must not cost the names of the others: undefined, with a warning. */
  private async cached(form: FormKey, key: string, read: () => Promise<Read>): Promise<string | null | undefined> {
    if (!(key in this.cache.names)) {
      try {
        const name = await read();
        if (name instanceof Unsure) return name.text;
        this.cache.names[key] = name;
      } catch (error) {
        this.reader.warnOnce(error, form.plugin);
        return undefined;
      }
      this.isChanged = true;
    }
    return this.cache.names[key];
  }
}

/**
 * Fills in, in place, the speaker of entries that have none and the place of every entry.
 * A speaker named by Dialogue History is kept: mods may rename NPCs during play.
 */
export async function resolveDialogueNames(io: Io, sources: NameSources, entries: DialogueEntry[]): Promise<void> {
  const refs = new Set<string>();
  for (const entry of entries) {
    if (!entry.speaker && entry.speakerId) refs.add(entry.speakerId);
    if (entry.locationId) refs.add(entry.locationId);
  }
  if (refs.size === 0) return;
  const names = await GameNames.open(io, sources);
  if (!names) return;
  const needsTables = [...refs].some((ref) => parseInt(ref, 16) >>> 22 === REF_FORM_TABLE);
  let tables: FormTables | undefined;
  if (needsTables && sources.savePath) {
    try {
      tables = parseSaveTables(await io.readBytes(sources.savePath));
    } catch (error) {
      warn("names", "Unreadable form table in the save", error);
    }
  }

  const nameOfRef = new Map<string, string | null>();
  for (const ref of refs) {
    const form = refIdToForm(ref, tables);
    if (form) nameOfRef.set(ref, (await names.name(form)) ?? null);
  }
  await names.save();

  for (const entry of entries) {
    if (!entry.speaker && entry.speakerId) entry.speaker = nameOfRef.get(entry.speakerId) ?? undefined;
    if (entry.locationId) entry.location = nameOfRef.get(entry.locationId) ?? undefined;
  }
}

/** The game's Data folder, found through Steam's library list; null when not found. */
export async function findDataDir(io: Io): Promise<string | null> {
  const gameDir = await findSteamGame(io, "Skyrim Special Edition", ["Data", FIRST_PLUGIN]);
  return gameDir && joinPath(gameDir, "Data");
}

/** Game language from sLanguage in Skyrim.ini ("FRENCH" -> "french"); English by default. */
export async function readGameLanguage(io: Io, documentsDir: string): Promise<string> {
  const ini = await io.readText(joinPath(documentsDir, "Skyrim.ini"));
  return /^\s*sLanguage\s*=\s*(\w+)/im.exec(ini ?? "")?.[1].toLowerCase() ?? "english";
}

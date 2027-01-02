/**
 * What the game's files say of the forms the saves name, kept in the app's data: finding a line
 * means reading the 45 MB of the game's quests. What came from a plugin removed since stays
 * there, so the episodes told from it do not change.
 *
 * Each language has a file with its texts. Another one, common to them, has all that was ever
 * known, each text in the language it was last read in: the ids it gives are those of every language, and it
 * stands in for what the game no longer has.
 */
import { joinPath, type Io } from "../../io";
import { LANGUAGES, type Language } from "../../language";
import { warn } from "../../warnings";
import { GameFiles, MAIN_PLUGIN } from "./gameFiles";
import { addTo } from "./lists";
import { GameRecords, splitKey, type FormName, type Perk, type QuestTexts, type SceneLine } from "./records";

const CACHE_VERSION = 1;

/** By kind of thing, then by object id in hexadecimal; null for a form that has nothing to tell. */
interface Found {
  lines: Record<string, SceneLine | null>;
  quests: Record<string, QuestTexts | null>;
  names: Record<string, FormName | null>;
  perks: Record<string, Perk | null>;
}
type Kind = keyof Found;

interface PluginTexts extends Found {
  signature: string;
  /** What the file it replaced said: a line the game no longer has was said all the same. */
  before?: Found;
}

/** The texts in a language. */
interface TextCache {
  version: number;
  plugins: Record<string, PluginTexts>;
}

/** All that was ever known, whatever the language. */
interface FormCache {
  version: number;
  plugins: Record<string, Found>;
  /** Plugins the saves name and the game's folder did not have, when it was last there. */
  removed: string[];
}

const nothingFound = (): Found => ({ lines: {}, quests: {}, names: {}, perks: {} });

/** What was known of a plugin, whichever version of it said so. */
const allKnown = ({ before, ...now }: PluginTexts): Found => ({
  lines: { ...before?.lines, ...now.lines },
  quests: { ...before?.quests, ...now.quests },
  names: { ...before?.names, ...now.names },
  perks: { ...before?.perks, ...now.perks },
});

/**
 * What a form tells after an update of its plugin: the new texts, but all that was known stays,
 * under the ids the episodes already told are made of.
 */
function updated<T>(old: T | null | undefined, now: T | null, update: (old: T, now: T) => T): T | null {
  return old && now ? update(old, now) : (now ?? old ?? null);
}

const updateLine = (old: SceneLine, now: SceneLine): SceneLine => ({
  ...old,
  text: now.text,
  ...(old.speaker && { speaker: { ...old.speaker, name: now.speaker?.name ?? old.speaker.name } }),
});

/** Name of a place, of a character or of a skill: the rest is what it is known by. */
const updateName = <T extends { name: string }>(old: T, { name }: T): T => ({ ...old, name });

function updateQuest(old: QuestTexts, now: QuestTexts): QuestTexts {
  /** Ids given before, by the ones the update would give. */
  const ids = new Map<number, number>();
  for (const [stage, { id }] of Object.entries(now.stages)) {
    const known = old.stages[Number(stage)];
    if (known && !ids.has(id)) ids.set(id, known.id);
  }
  const stages = { ...old.stages };
  for (const [stage, { id, text }] of Object.entries(now.stages)) {
    stages[Number(stage)] = { id: old.stages[Number(stage)]?.id ?? ids.get(id) ?? id, text };
  }
  return {
    kind: old.kind === "none" ? now.kind : old.kind,
    name: now.name ?? old.name,
    stages,
    objectives: { ...old.objectives, ...now.objectives },
    aliases: { ...old.aliases, ...now.aliases },
  };
}

/** Where a kind of thing is kept, and how an update of the game changes it. */
interface Table<T> {
  of: (found: Found) => Record<string, T | null>;
  update: (old: T, now: T) => T;
}
const LINES: Table<SceneLine> = { of: (found) => found.lines, update: updateLine };
const QUESTS: Table<QuestTexts> = { of: (found) => found.quests, update: updateQuest };
const NAMES: Table<FormName> = { of: (found) => found.names, update: updateName };
const PERKS: Table<Perk> = { of: (found) => found.perks, update: updateName };

/** Adds to `all` what `found` knows, under the ids `all` has. */
function addFound(all: Found, found: Found): void {
  const add = <T>({ of, update }: Table<T>) => {
    for (const [id, now] of Object.entries(of(found))) of(all)[id] = updated(of(all)[id], now, update);
  };
  add(LINES);
  add(QUESTS);
  add(NAMES);
  add(PERKS);
}

async function readCache<T extends { version: number }>(io: Io, path: string): Promise<T | null> {
  try {
    const stored = JSON.parse((await io.readText(path)) ?? "null") as T | null;
    return stored?.version === CACHE_VERSION ? stored : null;
  } catch (error) {
    warn("cache", "Unreadable cache of Starfield's texts; it will be rebuilt", error);
    return null;
  }
}

const textsPath = (io: Io, language: Language) => joinPath(io.dataDir, "cache", `starfield-texts-${language}.json`);
const formsPath = (io: Io) => joinPath(io.dataDir, "cache", "starfield-forms.json");

/** What the files of the languages know together; the ids are those of `language`, where it has some. */
async function gatherForms(io: Io, language: Language): Promise<FormCache> {
  const forms: FormCache = { version: CACHE_VERSION, plugins: {}, removed: [] };
  const removed = new Set<string>();
  for (const each of new Set([language, ...LANGUAGES])) {
    const texts = await readCache<TextCache & Partial<FormCache>>(io, textsPath(io, each));
    for (const [plugin, known] of Object.entries(texts?.plugins ?? {})) addFound((forms.plugins[plugin] ??= nothingFound()), allKnown(known));
    for (const plugin of texts?.removed ?? []) removed.add(plugin);
  }
  return { ...forms, removed: [...removed] };
}

export class GameTexts {
  private files: Promise<GameFiles | null> | null = null;
  private records: GameRecords | null = null;

  private constructor(
    private readonly io: Io,
    private readonly dataDir: string | null,
    private readonly language: Language,
    private readonly texts: TextCache,
    private readonly forms: FormCache,
    private isChanged: boolean,
  ) {}

  /** `dataDir`: the game's Data folder; without it, only what is kept is known. */
  static async open(io: Io, dataDir: string | null, language: Language): Promise<GameTexts> {
    const texts = (await readCache<TextCache>(io, textsPath(io, language))) ?? { version: CACHE_VERSION, plugins: {} };
    const forms = await readCache<FormCache>(io, formsPath(io));
    return new GameTexts(io, dataDir, language, texts, forms ?? (await gatherForms(io, language)), forms === null);
  }

  /** What is known of a form; null as well for one never looked up. */
  line = (key: string): SceneLine | null => this.known(LINES, key);
  quest = (key: string): QuestTexts | null => this.known(QUESTS, key);
  name = (key: string): FormName | null => this.known(NAMES, key);
  perk = (key: string): Perk | null => this.known(PERKS, key);

  private known<T>({ of, update }: Table<T>, key: string): T | null {
    const { plugin, id } = splitKey(key);
    return this.allOf(plugin).reduce<T | null>((old, found) => updated(old, of(found)[id] ?? null, update), null);
  }

  /** All that was ever known of a plugin, the texts in the language last. */
  private allOf(plugin: string): Found[] {
    const own = this.texts.plugins[plugin];
    return [this.forms.plugins[plugin], own?.before, own].filter((found) => found !== undefined);
  }

  /**
   * Looks up these forms in the game's files, unless they are known. An error when a file that
   * should tell cannot be read; a plugin that is no longer installed only leaves its forms out.
   */
  async find(kind: Kind, keys: Iterable<string>): Promise<void> {
    const byPlugin = new Map<string, string[]>();
    for (const key of new Set(keys)) {
      const { plugin } = splitKey(key);
      addTo(byPlugin, plugin, key);
    }
    const missingPlugins: string[] = [];
    for (const [plugin, wanted] of byPlugin) {
      const isInstalled = await this.forgetReplaced(plugin);
      const known = isInstalled ? [this.texts.plugins[plugin]] : this.allOf(plugin);
      const unknown = wanted.filter((key) => !known.some((found) => splitKey(key).id in found[kind]));
      if (unknown.length === 0) continue;
      if (!isInstalled) {
        missingPlugins.push(plugin);
        continue;
      }
      try {
        await this.lookUp(plugin, kind, unknown);
      } catch (error) {
        warn("texts", "Starfield plugin or its texts not read", error, plugin);
        throw error;
      }
    }
    await this.noteRemoved(missingPlugins);
    if (missingPlugins.length === 0) return;
    // A name or a skill of a mod gone since is not missed; what was said with it is.
    if (kind === "names" || kind === "perks") return;
    warn("texts", "Starfield plugin no longer installed: what it adds is left out", new Error("Plugin not found"), missingPlugins.join(", "));
  }

  /** Without the game's folder, a plugin is only known to be removed when it already was. */
  private async noteRemoved(plugins: string[]): Promise<void> {
    const removed = new Set(this.forms.removed);
    const unsure = plugins.filter((plugin) => !removed.has(plugin));
    if (unsure.length === 0) return;
    if (!(await this.openFiles())) throw new Error("Starfield install folder not found");
    this.forms.removed.push(...unsure);
    this.isChanged = true;
  }

  private openFiles(): Promise<GameFiles | null> {
    this.files ??= this.dataDir ? GameFiles.open(this.io, this.dataDir, this.language) : Promise.resolve(null);
    return this.files;
  }

  /** Whether the plugin is there; what is known of it is looked up again when its file is no longer the same. */
  private async forgetReplaced(plugin: string): Promise<boolean> {
    const files = await this.openFiles();
    const own = files?.signature(plugin);
    if (!files || !own) return false;
    if (this.forms.removed.includes(plugin)) {
      // Installed again: once the game's folder is gone, its lines would be missed, not left out.
      this.forms.removed = this.forms.removed.filter((name) => name !== plugin);
      this.isChanged = true;
    }
    // Its lines may be said by characters of the game itself.
    const signature = `${own}/${files.signature(MAIN_PLUGIN) ?? ""}`;
    const known = this.texts.plugins[plugin];
    if (known?.signature !== signature) this.texts.plugins[plugin] = { signature, ...nothingFound(), ...(known && { before: allKnown(known) }) };
    return true;
  }

  private async lookUp(plugin: string, kind: Kind, keys: string[]): Promise<void> {
    const files = await this.openFiles();
    if (!files) return;
    this.records ??= new GameRecords(files);
    const { records } = this;
    const known = this.texts.plugins[plugin];
    const before = known.before ?? nothingFound();
    const all = (this.forms.plugins[plugin] ??= nothingFound());
    const keep = <T>({ of, update }: Table<T>, id: string, now: T | null) => {
      const text = updated(of(before)[id], now, update);
      of(known)[id] = text;
      of(all)[id] = updated(of(all)[id], text, update);
    };
    for (const key of keys) {
      const { id } = splitKey(key);
      const form = { plugin, objectId: parseInt(id, 16) };
      if (kind === "lines") keep(LINES, id, await records.line(form));
      else if (kind === "quests") keep(QUESTS, id, await records.quest(form));
      else if (kind === "names") keep(NAMES, id, await records.name(form));
      else keep(PERKS, id, await records.perk(form));
    }
    this.isChanged = true;
  }

  async save(): Promise<void> {
    if (!this.isChanged) return;
    // The common file first: it must know all that the one of a language does.
    await this.io.writeText(formsPath(this.io), JSON.stringify(this.forms));
    await this.io.writeText(textsPath(this.io, this.language), JSON.stringify(this.texts));
    this.isChanged = false;
  }
}

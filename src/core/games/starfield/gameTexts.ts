/**
 * What the game's files say of the forms the saves name, kept in the app's data by language:
 * finding a line means reading the 45 MB of the game's quests. What came from a plugin
 * removed since stays there, so the episodes told from it do not change.
 */
import { joinPath, type Io } from "../../io";
import type { Language } from "../../language";
import { warn } from "../../warnings";
import { GameFiles, MAIN_PLUGIN } from "./gameFiles";
import { GameRecords, splitKey, type FormName, type Perk, type QuestTexts, type SceneLine } from "./records";

const CACHE_VERSION = 1;
/** Signature of no file: a plugin that comes back is read again. */
const NO_FILE = "";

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

interface TextCache {
  version: number;
  plugins: Record<string, PluginTexts>;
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

export class GameTexts {
  private files: Promise<GameFiles | null> | null = null;
  private records: GameRecords | null = null;
  private isChanged = false;

  private constructor(
    private readonly io: Io,
    private readonly dataDir: string | null,
    private readonly language: Language,
    private readonly cachePath: string,
    private readonly cache: TextCache,
  ) {}

  /** `dataDir`: the game's Data folder; without it, only what is kept is known. */
  static async open(io: Io, dataDir: string | null, language: Language): Promise<GameTexts> {
    const cachePath = joinPath(io.dataDir, "cache", `starfield-texts-${language}.json`);
    let cache: TextCache = { version: CACHE_VERSION, plugins: {}, removed: [] };
    try {
      const stored = JSON.parse((await io.readText(cachePath)) ?? "null") as TextCache | null;
      if (stored?.version === CACHE_VERSION) cache = stored;
    } catch (error) {
      warn("cache", "Unreadable cache of Starfield's texts; it will be rebuilt", error);
    }
    return new GameTexts(io, dataDir, language, cachePath, cache);
  }

  /** What is known of a form; null as well for one never looked up. */
  line = (key: string): SceneLine | null => this.known(key)?.lines[splitKey(key).id] ?? null;
  quest = (key: string): QuestTexts | null => this.known(key)?.quests[splitKey(key).id] ?? null;
  name = (key: string): FormName | null => this.known(key)?.names[splitKey(key).id] ?? null;
  perk = (key: string): Perk | null => this.known(key)?.perks[splitKey(key).id] ?? null;

  private known = (key: string): PluginTexts | undefined => this.cache.plugins[splitKey(key).plugin];

  /**
   * Looks up these forms in the game's files, unless they are known. An error when a file that
   * should tell cannot be read; a plugin that is no longer installed only leaves its forms out.
   */
  async find(kind: Kind, keys: Iterable<string>): Promise<void> {
    const byPlugin = new Map<string, string[]>();
    for (const key of new Set(keys)) {
      const { plugin } = splitKey(key);
      byPlugin.set(plugin, [...(byPlugin.get(plugin) ?? []), key]);
    }
    const missingPlugins: string[] = [];
    for (const [plugin, wanted] of byPlugin) {
      const isInstalled = await this.forgetReplaced(plugin);
      const known = this.cache.plugins[plugin]?.[kind];
      const unknown = wanted.filter((key) => !known || !(splitKey(key).id in known));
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
    const removed = new Set(this.cache.removed);
    const unsure = plugins.filter((plugin) => !removed.has(plugin));
    if (unsure.length === 0) return;
    if (!(await this.openFiles())) throw new Error("Starfield install folder not found");
    this.cache.removed.push(...unsure);
    this.isChanged = true;
  }

  private openFiles(): Promise<GameFiles | null> {
    this.files ??= this.dataDir ? GameFiles.open(this.io, this.dataDir, this.language) : Promise.resolve(null);
    return this.files;
  }

  /**
   * Whether the plugin is there. What is known of it is looked up again when its file is no longer
   * the same; when it is gone before all of it was, what its former file said still holds.
   */
  private async forgetReplaced(plugin: string): Promise<boolean> {
    const files = await this.openFiles();
    const own = files?.signature(plugin);
    const known = this.cache.plugins[plugin];
    if (!files || !own) {
      if (known?.before) {
        this.cache.plugins[plugin] = { signature: NO_FILE, ...allKnown(known) };
        this.isChanged = true;
      }
      return false;
    }
    // Its lines may be said by characters of the game itself.
    const signature = `${own}/${files.signature(MAIN_PLUGIN) ?? ""}`;
    if (known?.signature !== signature) this.cache.plugins[plugin] = { signature, ...nothingFound(), ...(known && { before: allKnown(known) }) };
    return true;
  }

  private async lookUp(plugin: string, kind: Kind, keys: string[]): Promise<void> {
    const files = await this.openFiles();
    if (!files) return;
    this.records ??= new GameRecords(files);
    const known = this.cache.plugins[plugin];
    const before = known.before ?? nothingFound();
    for (const key of keys) {
      const { id } = splitKey(key);
      const form = { plugin, objectId: parseInt(id, 16) };
      if (kind === "lines") known.lines[id] = updated(before.lines[id], await this.records.line(form), updateLine);
      else if (kind === "quests") known.quests[id] = updated(before.quests[id], await this.records.quest(form), updateQuest);
      else if (kind === "names") known.names[id] = updated(before.names[id], await this.records.name(form), (old, now) => ({ ...old, name: now.name }));
      else known.perks[id] = updated(before.perks[id], await this.records.perk(form), (old, now) => ({ ...old, name: now.name }));
    }
    this.isChanged = true;
  }

  async save(): Promise<void> {
    if (!this.isChanged) return;
    await this.io.writeText(this.cachePath, JSON.stringify(this.cache));
    this.isChanged = false;
  }
}

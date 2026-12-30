/**
 * What is said in Stellar Blade's scenes: the assets of its archives give the text key, the
 * speaker and the timing of each line. See docs/stellar-blade.md#scenes.
 */
import { joinPath, type DirEntry, type Io } from "../../io";
import { warn } from "../../warnings";
import { openIoStore, readIoStoreFiles, type IoStore } from "../unreal/ioStore";
import { PAKS_DIR } from "./texts";

export interface SceneLine {
  /** Key of the text. */
  key: string;
  /** Key of the speaker's name (`Seq_Actor_Adam`). */
  speaker?: string;
}
/** The lines of each scene, in the order they are said. */
export type Scenes = ReadonlyMap<string, SceneLine[]>;

const CACHE_FILE = "stellar-blade-scenes.json";
const CACHE_VERSION = 1;
interface SceneCache {
  version: number;
  /** Of the archives the scenes were read from. */
  signature: string;
  scenes: Record<string, SceneLine[]>;
}

const TOC_FILE = /^pakchunk.*\.utoc$/i;
const SCENE_ASSET = /\/GameDesign\/.*\.uasset$/i;
/** Assets read together, by their size. */
const MAX_READ = 64 << 20;

const LINE_KEY = /Seq_[\w-]+(?=\0)/g;
const SPEAKER_KEY = /^Seq_Actor_/;
/** A line follows its speaker's name this closely. */
const MAX_FROM_SPEAKER = 32;
/** A line's start and end are this close after its key. */
const MAX_TO_TIMING = 32;
/** In ticks, 24,000 a second: what a line's start and end can be. */
const MAX_TIME = 24_000 * 60 * 15;
const MIN_DURATION = 1000;
const TIMING_SIZE = 10;

const SCENE_REFERENCE = /\/Game\/(GameDesign\/Level\/[\w/-]+)/g;
/** Transitions shared by many scenes, which belong to none. */
const SHARED_SCENE = /\/Common\//;
/** Ways a scene can go on: the save lists the one that was played, as a scene of its own. */
const ALTERNATIVE = /^TS_|_QTE_(?:Fail|Success)/i;

export const sceneName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.uasset$/i, "").toLowerCase();

interface SceneAsset {
  lines: SceneLine[];
  /** Paths, in the archive, of the scenes it refers to. */
  scenes: string[];
}

/** The start of the line whose key ends at `from`: a bound of kind 1, then one of kind 0 or 1. */
function startOf(view: DataView, from: number): number | undefined {
  const last = Math.min(from + MAX_TO_TIMING, view.byteLength - TIMING_SIZE);
  for (let at = from; at <= last; at++) {
    if (view.getUint8(at) !== 1 || view.getUint8(at + 5) > 1) continue;
    const start = view.getInt32(at + 1, true);
    const end = view.getInt32(at + 6, true);
    if (start >= 0 && end <= MAX_TIME && end - start >= MIN_DURATION) return start;
  }
  return undefined;
}

export function readSceneAsset(bytes: Uint8Array): SceneAsset {
  const text = new TextDecoder("latin1").decode(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = new Map<string, SceneLine & { start?: number }>();
  let speaker: { key: string; end: number } | undefined;
  for (const { 0: key, index } of text.matchAll(LINE_KEY)) {
    // A text's key comes after its length, terminator included.
    if (index < 4 || view.getInt32(index - 4, true) !== key.length + 1) continue;
    const end = index + key.length + 1;
    if (SPEAKER_KEY.test(key)) {
      speaker = { key, end };
      continue;
    }
    const start = startOf(view, end);
    const known = found.get(key);
    if (known && (known.start !== undefined || start === undefined)) continue;
    const isSpoken = speaker !== undefined && index - speaker.end <= MAX_FROM_SPEAKER;
    found.set(key, { key, speaker: isSpoken ? speaker?.key : known?.speaker, start });
  }
  // A line without a time stays after the one before it.
  let previous = 0;
  const lines = [...found.values()].map((line) => ({ ...line, start: (previous = line.start ?? previous) }));
  lines.sort((a, b) => a.start - b.start);
  const scenes = [...new Set([...text.matchAll(SCENE_REFERENCE)].map((m) => `SB/Content/${m[1]}.uasset`))];
  return {
    lines: lines.map(({ key, speaker }) => (speaker ? { key, speaker } : { key })),
    scenes: scenes.filter((path) => !SHARED_SCENE.test(path)),
  };
}

const tocsOf = (entries: DirEntry[]) => entries.filter((e) => !e.isDir && TOC_FILE.test(e.name)).sort((a, b) => a.name.localeCompare(b.name));

/** Changes when the game is updated: its scenes are then read again. */
const signatureOf = (tocs: DirEntry[]) => tocs.map((e) => `${e.name}:${e.size}:${Math.round(e.mtimeMs)}`).join("|");

/** Reads assets, each one once, from the archives that hold them. */
class SceneArchives {
  private readonly assets = new Map<string, SceneAsset>();
  private readonly pathsByName = new Map<string, string[]>();
  private readonly storeOf = new Map<string, IoStore>();

  constructor(
    private readonly io: Io,
    stores: IoStore[],
  ) {
    for (const store of stores) {
      for (const path of store.files.keys()) {
        if (!this.storeOf.has(path)) this.pathsByName.set(sceneName(path), [...(this.pathsByName.get(sceneName(path)) ?? []), path]);
        this.storeOf.set(path, store);
      }
    }
    if (this.storeOf.size === 0) throw new Error("Stellar Blade scenes not found in its archives");
  }

  private async read(paths: string[]): Promise<void> {
    const wanted = paths.filter((path) => !this.assets.has(path));
    for (const store of new Set(wanted.map((path) => this.storeOf.get(path)!))) {
      let batch: string[] = [];
      let size = 0;
      const readBatch = async () => {
        for (const [path, bytes] of await readIoStoreFiles(this.io, store, batch)) this.assets.set(path, readSceneAsset(bytes));
        batch = [];
        size = 0;
      };
      for (const path of wanted.filter((p) => this.storeOf.get(p) === store)) {
        batch.push(path);
        size += store.files.get(path)!.size;
        if (size >= MAX_READ) await readBatch();
      }
      await readBatch();
    }
  }

  /** What a scene's asset leads to: the scenes inside it, not the ways it can go on. */
  private inside(path: string): string[] {
    const isPart = (other: string) => sceneName(other) === sceneName(path) || !ALTERNATIVE.test(sceneName(other));
    return this.assets.get(path)!.scenes.filter((other) => this.storeOf.has(other) && isPart(other));
  }

  async linesOf(names: string[]): Promise<Record<string, SceneLine[]>> {
    const pathsOf = (name: string) => this.pathsByName.get(name.toLowerCase()) ?? [];
    const absent = names.filter((name) => pathsOf(name).length === 0);
    if (absent.length > 0) warn("texts", "Stellar Blade scenes not found in its archives", new Error("No asset of this name"), absent.join(", "));
    for (let next = names.flatMap(pathsOf); next.length > 0; ) {
      await this.read(next);
      next = [...new Set(next.flatMap((path) => this.inside(path)))].filter((path) => !this.assets.has(path));
    }
    const scenes: Record<string, SceneLine[]> = {};
    for (const name of names) {
      const lines = new Map<string, SceneLine>();
      const seen = new Set<string>();
      const pending = [...pathsOf(name)];
      for (let i = 0; i < pending.length; i++) {
        if (seen.has(pending[i])) continue;
        seen.add(pending[i]);
        for (const line of this.assets.get(pending[i])!.lines) if (!lines.has(line.key)) lines.set(line.key, line);
        pending.push(...this.inside(pending[i]));
      }
      scenes[name] = [...lines.values()];
    }
    return scenes;
  }
}

/** The lines of these scenes: read once from the archives, then kept in the app's data. */
export async function loadScenes(io: Io, gameDir: string, names: Iterable<string>): Promise<Scenes> {
  const dir = joinPath(gameDir, ...PAKS_DIR);
  const tocs = tocsOf(await io.listDir(dir));
  const signature = signatureOf(tocs);
  const cachePath = joinPath(io.dataDir, "cache", CACHE_FILE);
  let scenes: Record<string, SceneLine[]> = {};
  try {
    const stored = JSON.parse((await io.readText(cachePath)) ?? "null") as SceneCache | null;
    if (stored?.version === CACHE_VERSION && stored.signature === signature) scenes = stored.scenes;
  } catch (error) {
    warn("cache", "Unreadable cache of Stellar Blade's scenes; it will be rebuilt", error);
  }
  const wanted = [...new Set(names)];
  const missing = wanted.filter((name) => !(name in scenes));
  if (missing.length > 0) {
    const stores: IoStore[] = [];
    for (const toc of tocs) stores.push(await openIoStore(io, joinPath(dir, toc.name), (path) => SCENE_ASSET.test(path)));
    scenes = { ...scenes, ...(await new SceneArchives(io, stores).linesOf(missing)) };
    const cache: SceneCache = { version: CACHE_VERSION, signature, scenes };
    await io.writeText(cachePath, JSON.stringify(cache));
  }
  return new Map(wanted.map((name) => [name, scenes[name]]));
}

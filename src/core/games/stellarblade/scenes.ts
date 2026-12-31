/**
 * What is said in Stellar Blade's scenes, from the assets of its archives. See
 * docs/stellar-blade.md#scenes.
 */
import { joinPath, type DirEntry, type Io } from "../../io";
import { warn } from "../../warnings";
import { openIoStore, readIoStoreFiles, type IoStore } from "../unreal/ioStore";
import { readSceneAsset, type SceneAsset, type SceneLine } from "./sceneAsset";
import { PAKS_DIR } from "./texts";

/** The lines of each scene, in the order they are said. */
export type Scenes = ReadonlyMap<string, SceneLine[]>;

const CACHE_FILE = "stellar-blade-scenes.json";
const CACHE_VERSION = 2;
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

/** Ways a scene can go on: the save lists the one that was played, as a scene of its own. */
const ALTERNATIVE = /^TS_|_QTE_(?:Fail|Success)/i;

export const sceneName = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.uasset$/i, "").toLowerCase();

/** What a patch archive (`…_0_P.utoc`) holds replaces what the others do, the highest number last. */
function patchOf(name: string): number {
  const patch = /(?:_(\d+))?_P\.utoc$/i.exec(name);
  return patch ? Number(patch[1] ?? 0) + 1 : 0;
}

/** The archives of scenes, from the one that counts least. */
const tocsOf = (entries: DirEntry[]) =>
  entries.filter((e) => !e.isDir && TOC_FILE.test(e.name)).sort((a, b) => patchOf(a.name) - patchOf(b.name) || a.name.localeCompare(b.name));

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

  /**
   * What a scene's asset leads to: the scenes inside it, not the ways it can go on. The game
   * itself refers to some it does not have.
   */
  private inside(path: string): string[] {
    const isPart = (other: string) => sceneName(other) === sceneName(path) || !ALTERNATIVE.test(sceneName(other));
    return this.assets.get(path)!.scenes.filter((other) => this.storeOf.has(other) && isPart(other));
  }

  /** A scene and all it leads to, itself first. */
  private reach(path: string): Set<string> {
    const paths = new Set([path]);
    for (const reached of paths) for (const other of this.inside(reached)) paths.add(other);
    return paths;
  }

  /** The lines of a scene and of its parts, one part after another, in the order they are played. `seen`: already told. */
  private playedLines(path: string, seen: Set<string>): SceneLine[] {
    if (seen.has(path)) return [];
    seen.add(path);
    const { lines, startsAt, placed } = this.assets.get(path)!;
    const parts = this.inside(path).flatMap((other) => {
      const id = this.assets.get(other)!.ids.find((known) => placed.has(known));
      return id === undefined ? [] : [{ at: placed.get(id)!, other }];
    });
    return [{ at: startsAt, other: undefined }, ...parts]
      .sort((a, b) => a.at - b.at)
      .flatMap(({ other }) => (other === undefined ? lines : this.playedLines(other, seen)));
  }

  async linesOf(names: string[]): Promise<Record<string, SceneLine[]>> {
    const pathsOf = (name: string) => this.pathsByName.get(name.toLowerCase()) ?? [];
    const absent = names.filter((name) => pathsOf(name).length === 0);
    // The game has them all: archives being updated, or incomplete, must not pass for silent scenes.
    if (absent.length > 0) throw new Error(`Stellar Blade scenes not found in its archives: ${absent.join(", ")}`);
    for (let next = names.flatMap(pathsOf); next.length > 0; ) {
      await this.read(next);
      next = [...new Set(next.flatMap((path) => this.inside(path)))].filter((path) => !this.assets.has(path));
    }
    const scenes: Record<string, SceneLine[]> = {};
    for (const name of names) {
      const seen = new Set<string>();
      const isSilent = (path: string) => Number(this.assets.get(path)!.lines.length === 0);
      const own = pathsOf(name)
        .map((path) => ({ path, reached: this.reach(path) }))
        // Of two assets of this name, first the one that refers to the other, else the one with lines.
        .sort((x, y) => Number(y.reached.has(x.path)) - Number(x.reached.has(y.path)) || isSilent(x.path) - isSilent(y.path));
      // Those that are only named, without a place, come after the others.
      const paths = [...own.map(({ path }) => path), ...own.flatMap(({ reached }) => [...reached])];
      const lines = new Map<string, SceneLine>();
      for (const line of paths.flatMap((path) => this.playedLines(path, seen))) if (!lines.has(line.key)) lines.set(line.key, line);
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

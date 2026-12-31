/**
 * Reader for one scene's asset: the text key, the speaker and the time of each line, and where
 * the other scenes it refers to are placed in it. See docs/stellar-blade.md#scenes.
 */
export interface SceneLine {
  /** Key of the text. */
  key: string;
  /** Key of the speaker's name (`Seq_Actor_Adam`). */
  speaker?: string;
}

export interface SceneAsset {
  /** In the order they are said. */
  lines: SceneLine[];
  /** When the first of them is said, on the same scale as `placed`. */
  startsAt: number;
  /** Paths, in the archive, of the scenes it refers to. */
  scenes: string[];
  /** What other assets know this one by. */
  ids: bigint[];
  /** Where it plays each asset it refers to, by its id. */
  placed: ReadonlyMap<bigint, number>;
}

const LINE_KEY = /Seq_[\w-]+(?=\0)/g;
const SPEAKER_KEY = /^Seq_Actor_/;
/** A line follows its speaker's name this closely. */
const MAX_FROM_SPEAKER = 32;
/** A line's start and end are this close after its key. */
const MAX_TO_TIMING = 32;
/** In ticks, 24,000 a second: how far from its zero a scene can go, either way. */
const MAX_TIME = 24_000 * 60 * 15;
const MIN_DURATION = 1000;
const TIMING_SIZE = 10;

const SCENE_REFERENCE = /\/Game\/(GameDesign\/Level\/[\w/-]+)/g;
/** Transitions shared by many scenes, which belong to none. */
const SHARED_SCENE = /\/Common\//;

/** Positions in the header, of offsets but for the last one. */
const AT_IMPORTS = 40;
const AT_EXPORTS = 44;
const AT_BUNDLES = 48;
const AT_GRAPH = 52;
const AT_GRAPH_SIZE = 56;
const HEADER_SIZE = 64;
const IMPORT_SIZE = 8;
const EXPORT_SIZE = 72;
const ID_IN_EXPORT = 56;
/** Of an object no other asset can refer to. */
const NO_ID = 0xffff_ffff_ffff_ffffn;
/** From the reference to a scene to the time it is played. */
const REFERENCE_TO_TIMING = 16;

/** When what is timed at `at` starts, if anything is: a bound of kind 1, then one of kind 0 or 1. */
function timeAt(view: DataView, at: number): number | undefined {
  if (at + TIMING_SIZE > view.byteLength || view.getUint8(at) !== 1 || view.getUint8(at + 5) > 1) return undefined;
  const start = view.getInt32(at + 1, true);
  const end = view.getInt32(at + 6, true);
  return start >= -MAX_TIME && end <= MAX_TIME && end - start >= MIN_DURATION ? start : undefined;
}

/** The start of the line whose key ends at `from`. */
function startOf(view: DataView, from: number): number | undefined {
  for (let at = from; at <= from + MAX_TO_TIMING; at++) {
    const start = timeAt(view, at);
    if (start !== undefined) return start;
  }
  return undefined;
}

/**
 * An object of another asset is written as its rank in the list of imports, from -1 down. A
 * sequence gives the time it plays it at; a list of scenes to play does not, and its own order
 * counts, after everything timed.
 */
function readPackage(view: DataView): Pick<SceneAsset, "ids" | "placed"> {
  const placed = new Map<bigint, number>();
  if (view.byteLength < HEADER_SIZE) throw new Error("Stellar Blade scene cut short");
  const [importsAt, exportsAt, bundlesAt] = [AT_IMPORTS, AT_EXPORTS, AT_BUNDLES].map((at) => view.getUint32(at, true));
  const dataAt = view.getUint32(AT_GRAPH, true) + view.getUint32(AT_GRAPH_SIZE, true);
  if (importsAt < HEADER_SIZE || importsAt > exportsAt || exportsAt > bundlesAt || bundlesAt > dataAt || dataAt > view.byteLength) throw new Error("Stellar Blade scene of an unknown form");
  const ids: bigint[] = [];
  for (let at = exportsAt; at + EXPORT_SIZE <= bundlesAt; at += EXPORT_SIZE) {
    const id = view.getBigUint64(at + ID_IN_EXPORT, true);
    if (id !== NO_ID) ids.push(id);
  }
  const importCount = Math.floor((exportsAt - importsAt) / IMPORT_SIZE);
  for (let at = dataAt; at + 4 <= view.byteLength; at++) {
    const rank = -view.getInt32(at, true) - 1;
    if (rank < 0 || rank >= importCount) continue;
    const id = view.getBigUint64(importsAt + rank * IMPORT_SIZE, true);
    const place = timeAt(view, at + REFERENCE_TO_TIMING) ?? MAX_TIME + at;
    placed.set(id, Math.min(place, placed.get(id) ?? place));
  }
  return { ids, placed };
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
    startsAt: lines[0]?.start ?? 0,
    scenes: scenes.filter((path) => !SHARED_SCENE.test(path)),
    ...readPackage(view),
  };
}

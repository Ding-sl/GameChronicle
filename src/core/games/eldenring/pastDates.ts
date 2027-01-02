/**
 * When bosses were first beaten, from the Steam achievements, for what was played before the
 * oldest save known. An achievement is unlocked once per account, whichever character does it:
 * a date is kept only when a single one can have. See docs/elden-ring.md#the-past.
 */
import { joinPath, type Io } from "../../io";
import { steamRoots } from "../steam";
import { chainOf, isAncestor, isShared, SAME_JOURNEY_REGIONS, type CharacterState, type Lineage } from "./parties";

export const STEAM_APP_ID = "1245620";

/** Date of the first victory over some bosses, by flag, in seconds. */
export type DatedBosses = ReadonlyMap<number, number>;
/**
 * Those told with each state, by its checksum. Decided once, when the state is first seen: a
 * later character may have beaten the same bosses, and episodes already written must not change.
 */
export type DecidedDates = ReadonlyMap<string, DatedBosses>;

/** Flag of the boss that each achievement is for, by its group and its place in the group. */
const BOSS_OF_ACHIEVEMENT: ReadonlyMap<string, number> = new Map([
  ["1:4", 10000800],
  ["1:5", 1252380800],
  ["1:6", 11000800],
  ["1:7", 16000800],
  ["1:8", 15000800],
  ["1:9", 12050800],
  ["1:10", 13000800],
  ["1:11", 11050800],
  ["1:12", 13000830],
  ["1:18", 14000800],
  ["1:20", 12030850],
  ["1:21", 13000850],
  ["2:6", 1252520800],
  ["2:7", 12010800],
  ["2:8", 12090800],
  ["2:9", 12020800],
  ["2:10", 10000850],
  ["2:11", 14000850],
  ["2:12", 16000850],
  ["2:13", 39200800],
  ["2:14", 11000850],
  ["2:15", 35000800],
  ["2:16", 12020850],
  ["2:17", 15000850],
  ["2:18", 12040800],
  ["2:19", 1043300800],
  ["2:20", 1035500800],
  ["2:21", 1039540800],
  ["2:22", 12080800],
  ["2:23", 1051570800],
]);
/** Two of these fights cannot end this close together: the game gave the achievements afterwards. */
const TOGETHER_SEC = 60;

type KeyValues = Map<string, KeyValues | number | string>;

/** Steam's binary KeyValues: a type, a name, a value, up to an end mark. */
export function readKeyValues(bytes: Uint8Array): KeyValues {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  let at = 0;
  const text = () => {
    const end = bytes.indexOf(0, at);
    if (end < 0) throw new Error("Steam statistics: cut short");
    const value = decoder.decode(bytes.subarray(at, end));
    at = end + 1;
    return value;
  };
  const group = (): KeyValues => {
    const values: KeyValues = new Map();
    for (;;) {
      const type = view.getUint8(at++);
      if (type === 8) return values;
      const name = text();
      if (type === 0) values.set(name, group());
      else if (type === 1) values.set(name, text());
      else if (type === 2 || type === 3) {
        values.set(name, type === 2 ? view.getInt32(at, true) : view.getFloat32(at, true));
        at += 4;
      } else if (type === 7) {
        values.set(name, view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32);
        at += 8;
      } else throw new Error(`Steam statistics: unknown type ${type}`);
    }
  };
  return group();
}

export function bossDates(bytes: Uint8Array): Map<number, number> {
  const child = (values: KeyValues, name: string) => {
    const value = values.get(name);
    return value instanceof Map ? value : new Map<string, KeyValues | number | string>();
  };
  const cache = child(readKeyValues(bytes), "cache");
  const dates: [flag: number, atSec: number][] = [];
  for (const [achievement, flag] of BOSS_OF_ACHIEVEMENT) {
    const [stat, bit] = achievement.split(":");
    const atSec = child(child(cache, stat), "AchievementTimes").get(bit);
    if (typeof atSec === "number" && atSec > 0) dates.push([flag, atSec]);
  }
  return new Map(dates.filter(([flag, atSec]) => !dates.some(([other, at]) => other !== flag && Math.abs(at - atSec) <= TOGETHER_SEC)));
}

/** Dates of the account's first victories; none when Steam keeps no achievement of the game. */
export async function readBossDates(io: Io, account: number): Promise<Map<number, number>> {
  for (const root of await steamRoots(io)) {
    const path = joinPath(root, "appcache", "stats", `UserGameStats_${account}_${STEAM_APP_ID}.bin`);
    if (await io.exists(path)) return bossDates(await io.readBytes(path));
  }
  return new Map();
}

/** A character who may have beaten a boss at some moment. */
interface Candidate {
  lineage: Lineage;
  /** The state to date; missing when a doubt remains on this one. */
  shownIn?: CharacterState;
}

/**
 * Whether what was done at that moment may be in none of the states: a New Game+ began between the
 * two around it, or an earlier save was brought back.
 */
const mayHaveLost = (states: CharacterState[], atSec: number) =>
  states.some((next, i) => {
    const before = states[i - 1];
    if (!before || atSec <= before.savedAtSec || atSec > next.savedAtSec) return false;
    return next.state.cycle > before.state.cycle || next.playtimeSec < before.playtimeSec;
  });

/** Whether `ancestor` is of this character, and not of another one who only began in the same way. */
const isSureAncestor = (ancestor: CharacterState, { states: [first] }: Lineage) =>
  isAncestor(ancestor, first) && (ancestor.state.regions.length >= SAME_JOURNEY_REGIONS || isShared(ancestor.places, first.places));

/** `ancestors`: states the character had, or may have had, in another kind of save before this one. */
function candidateOf(lineage: Lineage, ancestors: CharacterState[], flag: number, atSec: number): Candidate | null {
  const hasBoss = (s: CharacterState) => s.state.flags.has(flag);
  // In a New Game+, bosses beaten in the runs before may be gone from the save.
  if (lineage.states[0].state.cycle > 0) return { lineage };
  if (!lineage.states.some(hasBoss)) return mayHaveLost(lineage.states, atSec) ? { lineage } : null;
  const ofFirstRun = lineage.states.filter((s) => s.state.cycle === 0);
  const chain = chainOf(ofFirstRun);
  const known = [...ancestors.filter((s) => isSureAncestor(s, lineage)), ...chain];
  if (known.some((s) => s.savedAtSec < atSec && hasBoss(s))) return null;
  // Unless an earlier save was brought back since: the victory may be of the way given up.
  if (known.some((s) => s.savedAtSec >= atSec && !hasBoss(s))) return chain.length < ofFirstRun.length ? { lineage } : null;
  // Those of the ancestors that may be of another character leave a doubt.
  if (ancestors.some((s) => (s.savedAtSec < atSec) === hasBoss(s))) return { lineage };
  return { lineage, shownIn: chain.find(hasBoss) };
}

/** Dates for the states of the characters seen on an account, by checksum. */
export function attributeDates(lineages: Lineage[], account: number, dates: ReadonlyMap<number, number>): Map<string, Map<number, number>> {
  const ofAccount = lineages.filter((l) => l.states.some((s) => s.places.some((p) => p.account === account)));
  const ancestorsOf = (lineage: Lineage) =>
    lineages.filter((l) => l.kind !== lineage.kind).flatMap((l) => l.states.filter((s) => s.state.cycle === 0 && isAncestor(s, lineage.states[0])));
  const attributed = new Map<string, Map<number, number>>();
  for (const [flag, atSec] of dates) {
    const candidates = ofAccount.flatMap((l) => candidateOf(l, ancestorsOf(l), flag, atSec) ?? []);
    // A mod's save goes on from the game's own: a boss beaten before that is one victory in both.
    const isSameVictory = (a: Lineage, b: Lineage) => a.states.some((s) => s.state.flags.has(flag) && isSureAncestor(s, b));
    const [one] = candidates;
    // In one kind of save, two characters are two, however alike.
    const isOnePerKind = new Set(candidates.map((c) => c.lineage.kind)).size === candidates.length;
    const isCertain =
      one !== undefined &&
      isOnePerKind &&
      candidates.every((c) => c.shownIn && (c === one || isSameVictory(c.lineage, one.lineage) || isSameVictory(one.lineage, c.lineage)));
    if (!isCertain) continue;
    for (const { shownIn } of candidates) {
      // Each of its contents: any of them may be the only one left later.
      for (const digest of shownIn!.digests) {
        attributed.set(digest, (attributed.get(digest) ?? new Map<number, number>()).set(flag, atSec));
      }
    }
  }
  return attributed;
}

/** The file that keeps what was decided. Fails when it is there and not understood. */
export async function readDecidedDates(io: Io, path: string): Promise<DecidedDates> {
  const text = await io.readText(path);
  if (text === null) return new Map();
  const json: unknown = JSON.parse(text);
  const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isRecord(json)) throw new Error("dates of the bosses: not an object");
  return new Map(
    Object.entries(json).map(([digest, dates]) => {
      if (!isRecord(dates)) throw new Error("dates of the bosses: not an object");
      return [
        digest,
        new Map(
          Object.entries(dates).map(([flag, atSec]) => {
            if (typeof atSec !== "number") throw new Error("dates of the bosses: not a number");
            return [Number(flag), atSec];
          }),
        ),
      ];
    }),
  );
}

export function formatDecidedDates(decided: DecidedDates): string {
  return JSON.stringify(Object.fromEntries([...decided].map(([digest, dates]) => [digest, Object.fromEntries(dates)])), null, 2);
}

/**
 * Elden Ring's parties: the characters found in the saves, told apart from the others that had
 * the same slot, and what the timeline needs of each of their states. See
 * docs/elden-ring.md#parties.
 */
import { canonicalChain, MIN_EPISODE_PLAYTIME_SEC, SESSION_BREAK_MS, splitSessions } from "../../timeline";
import type { SaveInfo } from "../../types";
import { md5 } from "./md5";
import type { DatedBosses, DecidedDates } from "./pastDates";
import type { SlotState } from "./saveFile";

/** The game's own save, that of Seamless Co-op and that of ELDEN RING Reforged: also their extensions. */
export const SAVE_KINDS = ["sl2", "co2", "err"] as const;
export type SaveKind = (typeof SAVE_KINDS)[number];

/** Two characters who entered this many regions in the same order are one. */
const SAME_JOURNEY_REGIONS = 20;
/** Bosses beaten further apart than this are of two sessions. */
const FIGHTS_GAP_SEC = 3 * 3600;
/** How far back from its save a session may have begun, at most: its length is not known. */
const MAX_LAST_SESSION_SEC = 24 * 3600;
/** Loading and menus are not in the playtime: a session lasts longer than it says. */
const REAL_TIME_PER_PLAYTIME = 1.5;
/** Just enough for an episode of its own: the playtime of the dated sessions is not known. */
const CLOCK_STEP_SEC = MIN_EPISODE_PLAYTIME_SEC + 1;
const SESSION_BREAK_SEC = SESSION_BREAK_MS / 1000;

/** A character as found in a file. */
export interface FoundState {
  kind: SaveKind;
  account: number;
  slot: number;
  digest: string;
  playtimeSec: number;
  /** When the file was written, in whole seconds. */
  savedAtSec: number;
  /** The file is the one the game goes on from: neither a copy nor the state before. */
  isCurrent: boolean;
  state: SlotState;
}

interface Place {
  account: number;
  slot: number;
}

/** A state of a character, whatever the number of files it is in. */
export interface CharacterState {
  /** One for each content found at the same playtime. */
  digests: string[];
  places: Place[];
  /** Those of them where the game has this state now. */
  currentPlaces: Place[];
  playtimeSec: number;
  /** Date of the oldest file that has it: the character was last played then, or before. */
  savedAtSec: number;
  state: SlotState;
}

/** A character from its creation on, New Game+ included. */
export interface Lineage {
  id: string;
  kind: SaveKind;
  /** Oldest first. */
  states: CharacterState[];
}

/** One playthrough of a character: the first one, or a New Game+. */
export interface Partie {
  id: string;
  kind: SaveKind;
  cycle: number;
  /** Oldest first. */
  states: CharacterState[];
  /** The run just before; missing when no save of it is known, even if one of an earlier run is. */
  before?: Partie;
  /** A New Game+ follows. */
  isFinished: boolean;
}

/** What the timeline shows of a partie: a save, or a session known by the date of its bosses. */
export interface PartiePoint {
  info: SaveInfo;
  /** The save; for a dated session, the last one before it, if any. */
  from?: CharacterState;
  /** For a dated session: the bosses beaten since that save. */
  bosses?: number[];
  /** Other sessions, dated, were found between this save and the one before it. */
  isRest?: boolean;
}

export const lastOf = <T>(items: readonly T[]): T => items[items.length - 1];
const byDate = (a: CharacterState, b: CharacterState) => a.savedAtSec - b.savedAtSec || a.playtimeSec - b.playtimeSec;

function sharedRegions(a: SlotState, b: SlotState): number {
  const different = a.regions.findIndex((region, i) => region !== b.regions[i]);
  return different < 0 ? a.regions.length : different;
}

const isShared = (a: Place[], b: Place[]) => a.some((p) => b.some((q) => p.account === q.account && p.slot === q.slot));

const isSamePerson = (a: SlotState, b: SlotState) => a.name === b.name && a.classId === b.classId;

/** Whether `before` is an earlier state of the character of `after`: the same regions, then others. */
export const isAncestor = (before: CharacterState, after: CharacterState) =>
  isSamePerson(before.state, after.state) &&
  before.playtimeSec <= after.playtimeSec &&
  sharedRegions(before.state, after.state) === before.state.regions.length;

/** Whether `next` is the character of `lineage`, later or brought back to an earlier state. */
function isOfLineage(next: CharacterState, { states }: Lineage): boolean {
  if (states.some((s) => sharedRegions(s.state, next.state) >= SAME_JOURNEY_REGIONS)) return true;
  // Too little played to be sure from the regions alone: the slot must be the same, and the time go on.
  const last = lastOf(states);
  if (!isShared(last.places, next.places)) return false;
  return isAncestor(last, next) || (next.state.cycle > last.state.cycle && next.playtimeSec >= last.playtimeSec);
}

/** One state for each content, dated by the oldest file that has it, of any kind. */
function distinctStates(found: FoundState[], kind: SaveKind): CharacterState[] {
  const keyOf = ({ digest, playtimeSec }: FoundState) => `${digest}|${playtimeSec}`;
  const oldest = new Map<string, number>();
  for (const f of found) oldest.set(keyOf(f), Math.min(f.savedAtSec, oldest.get(keyOf(f)) ?? f.savedAtSec));
  // A mod starts from the game's save: a character it did not play is already told by the game's.
  const ofGame = new Set(kind === "sl2" ? [] : found.filter((f) => f.kind === "sl2").map(keyOf));
  const states = new Map<string, CharacterState>();
  for (const f of found.filter((other) => other.kind === kind && !ofGame.has(keyOf(other)))) {
    const place = { account: f.account, slot: f.slot };
    const state = states.get(keyOf(f)) ?? {
      digests: [f.digest],
      places: [],
      currentPlaces: [],
      playtimeSec: f.playtimeSec,
      savedAtSec: oldest.get(keyOf(f))!,
      state: f.state,
    };
    state.places.push(place);
    if (f.isCurrent) state.currentPlaces.push(place);
    states.set(keyOf(f), state);
  }
  return [...states.values()].sort(byDate);
}

/** Adds a state, or its content to the one with the same playtime: no time was played between them. */
function addState(lineage: Lineage, next: CharacterState): void {
  const same = lineage.states.find((s) => s.playtimeSec === next.playtimeSec && s.state.cycle === next.state.cycle);
  if (!same) {
    lineage.states.push(next);
    return;
  }
  same.digests.push(...next.digests);
  same.places.push(...next.places);
  same.currentPlaces.push(...next.currentPlaces);
  same.state = next.state;
}

export function lineagesOf(found: FoundState[]): Lineage[] {
  return SAVE_KINDS.flatMap((kind) => {
    const lineages: Lineage[] = [];
    const countOf = new Map<string, number>();
    for (const next of distinctStates(found, kind)) {
      const known = lineages.filter((l) => isSamePerson(l.states[0].state, next.state) && isOfLineage(next, l));
      if (known.length > 0) {
        addState(lastOf(known), next);
        continue;
      }
      const id = `${kind}-${md5(new TextEncoder().encode(`${next.state.name}|${next.state.classId}`)).slice(0, 8)}`;
      const count = (countOf.get(id) ?? 0) + 1;
      countOf.set(id, count);
      lineages.push({ id: count > 1 ? `${id}-${count}` : id, kind, states: [next] });
    }
    return lineages;
  });
}

/**
 * An earlier state the player brought back and has not played since: the slot that had the last one
 * has it again, whatever the dates, and the last one is nowhere in the game any more.
 */
function restoredState({ states }: Lineage): CharacterState | undefined {
  const last = lastOf(states);
  if (last.currentPlaces.length > 0) return undefined;
  return states.filter((s) => isShared(s.currentPlaces, last.places)).pop();
}

export function partiesOf(lineages: Lineage[]): Partie[] {
  return lineages.flatMap((lineage) => {
    const { id, kind, states } = lineage;
    const cycles = [...new Set(states.map((s) => s.state.cycle))].sort((a, b) => a - b);
    const restored = restoredState(lineage);
    // Up to their last state, even when the player went back: a later run was made from there.
    const runs: Partie[] = [];
    for (const cycle of cycles) {
      const later = states.filter((s) => s.state.cycle > cycle);
      // The time goes on from one run to the next: a state further than those that followed was given up.
      const isKept = (s: CharacterState) => !later.some((l) => l.savedAtSec >= s.savedAtSec && l.playtimeSec < s.playtimeSec);
      const own = states.filter((s) => s.state.cycle === cycle);
      const kept = own.filter(isKept);
      const known = kept.length > 0 ? kept : own;
      runs.push({
        id: cycle > 0 ? `${id}-ng${cycle}` : id,
        kind,
        cycle,
        states: known,
        before: runs.find((r) => r.cycle === cycle - 1),
        // Unless the player came back to it since, by loading an earlier save.
        isFinished: later.some((l) => l.savedAtSec >= lastOf(known).savedAtSec),
      });
    }
    return runs.map((run) => {
      const at = restored ? run.states.indexOf(restored) : -1;
      return at < 0 ? run : { ...run, states: run.states.slice(0, at + 1), isFinished: false };
    });
  });
}

const toSaveInfo = ({ savedAtSec, playtimeSec }: CharacterState): SaveInfo => ({ file: String(playtimeSec), realTimeMs: savedAtSec * 1000, playtimeSec });

/** The states that lead to the last one, those given up for an earlier save left out. */
export function chainOf(states: CharacterState[]): CharacterState[] {
  const kept = new Set(canonicalChain(states.map(toSaveInfo)).map((info) => info.file));
  return states.filter((s) => kept.has(String(s.playtimeSec)));
}

/** Sessions between two saves, each with its bosses in order: only dates clearly of neither. */
function sessionsBetween(dates: DatedBosses, next: CharacterState, before: CharacterState | undefined): { flag: number; atSec: number }[][] {
  const playedSec = next.playtimeSec - (before?.playtimeSec ?? 0);
  const from = before ? before.savedAtSec + SESSION_BREAK_SEC : 0;
  const until = next.savedAtSec - Math.min(playedSec * REAL_TIME_PER_PLAYTIME, MAX_LAST_SESSION_SEC) - SESSION_BREAK_SEC;
  const sessions: { flag: number; atSec: number }[][] = [];
  for (const [flag, atSec] of [...dates].sort((a, b) => a[1] - b[1])) {
    if (atSec <= from || atSec >= until) continue;
    const current = sessions[sessions.length - 1];
    if (current && atSec - lastOf(current).atSec <= FIGHTS_GAP_SEC) current.push({ flag, atSec });
    else sessions.push([{ flag, atSec }]);
  }
  return (sessions.length + 1) * CLOCK_STEP_SEC <= playedSec ? sessions : [];
}

/** What the timeline knows of each state, oldest first, with the dated sessions no save shows. */
export function pointsOf({ id, cycle, states, before }: Partie, decided: DecidedDates): PartiePoint[] {
  const playedBefore = before ? lastOf(before.states).playtimeSec : 0;
  const fileOf = (s: CharacterState) => `${id}_${s.playtimeSec}`;
  const points = states.map((from): PartiePoint => ({
    from,
    info: {
      file: fileOf(from),
      realTimeMs: from.savedAtSec * 1000,
      playtimeSec: Math.max(0, from.playtimeSec - playedBefore),
      level: from.state.level,
    },
  }));
  // Steam dates the first victory only: never that of a New Game+.
  if (cycle > 0) return points;

  const chain = chainOf(states);
  const past = new Map<string, PartiePoint[]>();
  chain.forEach((next, i) => {
    const dates: DatedBosses = new Map(next.digests.flatMap((digest) => [...(decided.get(digest) ?? [])]));
    const sessions = sessionsBetween(dates, next, chain[i - 1]);
    if (sessions.length === 0) return;
    const told = sessions.map((bosses, at): PartiePoint => ({
      from: chain[i - 1],
      bosses: sessions.slice(0, at + 1).flatMap((earlier) => earlier.map((b) => b.flag)),
      info: {
        file: `${fileOf(next)}-${bosses[0].atSec}`,
        realTimeMs: lastOf(bosses).atSec * 1000,
        gameClockSec: next.playtimeSec - (sessions.length - at) * CLOCK_STEP_SEC,
      },
    }));
    past.set(fileOf(next), told);
  });
  if (past.size === 0) return points;

  // Those given up say nothing of what led to the others, and would hide it.
  const kept = new Set(chain.map(fileOf));
  const saved = points.filter((p) => kept.has(p.info.file));
  const pointOf = new Map(saved.map((p) => [p.info.file, p]));
  return splitSessions(saved.map((p) => p.info)).flatMap((session) => {
    const own = session.map((info) => pointOf.get(info.file)!);
    const found = past.get(session[0].file);
    return found ? [...found, ...withoutPlaytime(own)] : own;
  });
}

/**
 * Takes the playtime off a session: part of it was played in the dated ones, how much is not
 * known. The timeline then only has the dates to tell that two saves far apart are of one
 * session: the state of the first is repeated between them.
 */
function withoutPlaytime(session: PartiePoint[]): PartiePoint[] {
  return session.flatMap(({ from, info }, at): PartiePoint[] => {
    const { playtimeSec, ...rest } = info;
    const next = session[at + 1];
    const repeats = next ? Math.max(0, Math.ceil((next.info.realTimeMs - info.realTimeMs) / SESSION_BREAK_MS) - 1) : 0;
    return Array.from({ length: repeats + 1 }, (_, i) => ({
      from,
      isRest: true,
      info: {
        ...rest,
        file: i > 0 ? `${info.file}+${i}` : info.file,
        realTimeMs: info.realTimeMs + i * SESSION_BREAK_MS,
        gameClockSec: playtimeSec,
      },
    }));
  });
}

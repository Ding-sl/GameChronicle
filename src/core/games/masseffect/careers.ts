/**
 * From careers (one per save folder) to Shepards: a career started by importing another
 * carries its story, so a Shepard goes on from one game to the next. The saves name no
 * link; it is found by comparing their story flags.
 */
import type { GameNumber, MassEffectSave, PlotState } from "./saveFile";

export interface Career<S extends MassEffectSave = MassEffectSave> {
  /** `ME1-Brynja00`: the game and its save folder. */
  id: string;
  game: GameNumber;
  /** Oldest first, never empty. */
  saves: S[];
}

/** One Shepard: their careers, in the order of the games. */
export interface Shepard<S extends MassEffectSave = MassEffectSave> {
  /** Id of the first career. */
  id: string;
  careers: Career<S>[];
}

/** Fewer flags than this is too little story to tell two careers apart. */
const MIN_FLAGS_ME1 = 500;
const MIN_FLAGS_ME2 = 1000;
/**
 * Mass Effect 2 keeps the imported story as it was at the end of Mass Effect 1; the best
 * save of the career is often one made a little before.
 */
const MIN_LIKENESS = 0.8;
/** Mass Effect 3 keeps nearly every flag of the Mass Effect 2 story it starts from. */
const MIN_KEPT = 0.97;

function countBits(word: number): number {
  let n = word - ((word >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function countFlags(plot: PlotState): number {
  return plot.flags.reduce((sum, word) => sum + countBits(word), 0);
}

function countShared(a: PlotState, b: PlotState): number {
  const words = Math.min(a.flags.length, b.flags.length);
  let shared = 0;
  for (let i = 0; i < words; i++) shared += countBits(a.flags[i] & b.flags[i]);
  return shared;
}

/** How much `career` looks like the one `next` was imported from; 0 when it is not. */
function likeness(career: Career, next: Career): number {
  const first = next.saves[0];
  if (career.saves[0].realTimeMs >= first.realTimeMs) return 0;
  let best = 0;
  if (next.game === 2) {
    const imported = first.importedPlot;
    const importedFlags = imported ? countFlags(imported) : 0;
    if (!imported || importedFlags < MIN_FLAGS_ME1) return 0;
    for (const { plot } of career.saves) {
      const shared = countShared(plot, imported);
      const score = shared / (countFlags(plot) + importedFlags - shared);
      if (score >= MIN_LIKENESS) best = Math.max(best, score);
    }
    return best;
  }
  for (const { plot } of career.saves) {
    const flags = countFlags(plot);
    if (flags < MIN_FLAGS_ME2) continue;
    const shared = countShared(plot, first.plot);
    // The save furthest in the story says most.
    if (shared / flags >= MIN_KEPT) best = Math.max(best, shared);
  }
  return best;
}

/** The career `next` was imported from, if any. */
function previousCareer<S extends MassEffectSave>(next: Career<S>, careers: Career<S>[]): Career<S> | undefined {
  let best: { career: Career<S>; score: number } | undefined;
  for (const career of careers) {
    if (career.game !== next.game - 1) continue;
    const score = likeness(career, next);
    if (score > (best?.score ?? 0)) best = { career, score };
  }
  return best?.career;
}

/**
 * Shepards from careers. When several careers come from the same one, the one played last
 * goes on with it; the others stand on their own.
 */
export function linkCareers<S extends MassEffectSave>(careers: Career<S>[]): Shepard<S>[] {
  const children = new Map<Career<S>, Career<S>[]>();
  const imported = new Set<Career<S>>();
  for (const career of careers) {
    const previous = career.game === 1 ? undefined : previousCareer(career, careers);
    if (!previous) continue;
    children.set(previous, [...(children.get(previous) ?? []), career]);
  }
  const lastPlayed = (career: Career<S>): number =>
    Math.max(career.saves[career.saves.length - 1].realTimeMs, ...(children.get(career) ?? []).map(lastPlayed));
  const next = new Map<Career<S>, Career<S>>();
  for (const [career, candidates] of children) {
    const latest = candidates.reduce((a, b) => (lastPlayed(b) > lastPlayed(a) ? b : a));
    next.set(career, latest);
    imported.add(latest);
  }
  return careers
    .filter((career) => !imported.has(career))
    .map((career) => {
      const chain = [career];
      for (let c = next.get(career); c; c = next.get(c)) chain.push(c);
      return { id: career.id, careers: chain };
    });
}

/** A save of a Shepard, with the time played since the first game. */
export interface ShepardSave<S extends MassEffectSave = MassEffectSave> {
  /** `me2_20260101203000`: the game, and the date the save gives itself. */
  id: string;
  save: S;
  playtimeSec: number;
}

/**
 * A Shepard's saves, oldest first, each state once (the game leaves the same one in several
 * files). A game started again after the next one was begun is left out: the chronicle
 * follows the Shepard who went on.
 */
export function shepardSaves<S extends MassEffectSave>(shepard: Shepard<S>): ShepardSave<S>[] {
  const all: ShepardSave<S>[] = [];
  let playedBefore = 0;
  shepard.careers.forEach((career, i) => {
    const end = shepard.careers[i + 1]?.saves[0].realTimeMs ?? Number.POSITIVE_INFINITY;
    const saves = new Map<string, ShepardSave<S>>();
    for (const save of career.saves) {
      const id = `me${save.game}_${save.stamp}`;
      if (save.realTimeMs < end && !saves.has(id)) {
        saves.set(id, { id, save, playtimeSec: playedBefore + save.playtimeSec });
      }
    }
    const kept = [...saves.values()];
    all.push(...kept);
    playedBefore = kept[kept.length - 1]?.playtimeSec ?? playedBefore;
  });
  return all;
}

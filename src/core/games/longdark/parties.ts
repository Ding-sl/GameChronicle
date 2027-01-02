/** Groups the saves by run, and gives each ended run the record that closes it. */
import type { SaveInfo } from "../../types";
import { warn } from "../../warnings";
import { compareRun, type SurvivalRecord } from "./records";
import type { LongDarkSave, RunKind, RunState } from "./saveFile";

/** A state of a run, copied or still in the game's folder. */
export interface FoundSave {
  /** Id of its partie. */
  partieId: string;
  /** The game's file name (`sandbox1`). */
  slot: string;
  stamp: string;
  savedAtMs: number;
  /** Absent when the file cannot be read. */
  save?: LongDarkSave;
}

export interface Partie {
  id: string;
  kind: RunKind;
  /** Oldest first; none for an ended run known by its record only. */
  saves: FoundSave[];
  record?: SurvivalRecord;
  /** It may have ended, but a file that would tell cannot be read: its end waits, rather than being untold. */
  unreadEnd?: UnreadEnd;
}

/** The latest end told by a profile that cannot be read, or an end that such a file puts in doubt. */
export interface UnreadEnd {
  /** Absent for the game's own profile, whose name does not say. */
  stamp?: string;
  /** For the game's own profile, when it was written. */
  ms: number;
}

/** What a survival slot of the game's folder holds. */
export interface LiveSlot {
  /** Absent when the file cannot be read. */
  partieId?: string;
  writtenMs: number;
}

/** In-game time the end of a run counts at least for, so that its episode is not taken for a reload. */
const MIN_END_SEC = 120;

export const partieIdOf = (save: LongDarkSave) => `${save.kind}-${save.seed >>> 0}`;
/** Key of a save in the timeline, and the name of its copy; the same whatever the time zone. */
export const saveId = ({ stamp, slot }: Pick<FoundSave, "stamp" | "slot">) => `${stamp}_${slot}`;
const recordId = ({ stamp = "unread" }: { stamp?: string }) => `record-${stamp}`;

/**
 * `liveSlots`: by file name. `unreadRecords`: one for each profile that cannot be read.
 * A record is given to a run only when nothing else fits, and shown as a run of its own only when
 * it can be none of the known ones: the same run is never told twice. What cannot be read counts as
 * a doubt: an end that would be given without it waits.
 */
export function partiesOf(
  found: FoundSave[],
  records: SurvivalRecord[],
  liveSlots: Map<string, LiveSlot>,
  unreadRecords: UnreadEnd[],
): Partie[] {
  const parties = new Map<string, Partie>();
  for (const save of [...found].sort((a, b) => a.savedAtMs - b.savedAtMs)) {
    const partie = parties.get(save.partieId);
    if (partie) partie.saves.push(save);
    else parties.set(save.partieId, { id: save.partieId, kind: save.partieId.startsWith("story") ? "story" : "survival", saves: [save] });
  }

  const survivals = [...parties.values()].filter((partie) => partie.kind === "survival");
  const lastOf = (partie: Partie) => partie.saves[partie.saves.length - 1];
  /** The game still has the run: a file that cannot be read may be it, unless written since its end. */
  const isLive = (partie: Partie, endedAtMs: number) => {
    const live = liveSlots.get(lastOf(partie).slot);
    if (!live) return false;
    return live.partieId ? live.partieId === partie.id : live.writtenMs <= endedAtMs;
  };
  const mayEndAt = (partie: Partie, ms: number) => ms >= lastOf(partie).savedAtMs && !isLive(partie, ms);
  const closes = (record: SurvivalRecord, partie: Partie) => {
    const save = partie.saves.reduce<LongDarkSave | undefined>((last, found) => found.save ?? last, undefined);
    return save !== undefined && mayEndAt(partie, record.endedAtMs) && compareRun(record, save) === "same";
  };
  const mayBe = (record: SurvivalRecord, partie: Partie) =>
    partie.saves.some(({ save }) => save !== undefined && compareRun(record, save) !== "other");
  /** Nothing of it can be read: it may be any run old enough. One readable save is enough to tell. */
  const isUnknown = (record: SurvivalRecord, partie: Partie) =>
    partie.saves.every(({ save }) => save === undefined) && partie.saves[0].savedAtMs <= record.endedAtMs;

  // The game's profile keeps the earlier records: a copy whose latest one is known hides no other.
  const known = new Set<string | undefined>(records.map((record) => record.stamp));
  const unknownEnds = unreadRecords.filter(({ stamp }) => !known.has(stamp));

  const alone = new Map<string, Partie>();
  for (const record of records) {
    const possible = survivals.filter((partie) => mayBe(record, partie));
    const unknown = survivals.filter((partie) => isUnknown(record, partie));
    if (possible.length === 0 && unknown.length === 0) {
      alone.set(recordId(record), { id: recordId(record), kind: "survival", saves: [], record });
      continue;
    }
    const [partie] = possible;
    const isOnlyMatch = possible.length === 1 && closes(record, partie) && records.filter((r) => closes(r, partie)).length === 1;
    const isDoubtful =
      unknown.length > 0 || (isOnlyMatch && (!lastOf(partie).save || unknownEnds.some(({ ms }) => mayEndAt(partie, ms))));
    if (isOnlyMatch && !isDoubtful) {
      partie.record = record;
      continue;
    }
    warn("saves", "The Long Dark survival record left out: its run is not certain", new Error("ambiguous record"));
    const waiting = isOnlyMatch ? [partie] : possible.length === 0 ? unknown : [];
    for (const run of waiting) {
      if (mayEndAt(run, record.endedAtMs)) run.unreadEnd ??= { stamp: record.stamp, ms: record.endedAtMs };
    }
  }
  for (const partie of survivals) {
    if (!partie.record) partie.unreadEnd ??= unreadRecords.find(({ ms }) => mayEndAt(partie, ms));
  }
  for (const end of unknownEnds) {
    const isOwn = end.stamp !== undefined && !survivals.some((partie) => mayEndAt(partie, end.ms));
    if (isOwn) alone.set(recordId(end), { id: recordId(end), kind: "survival", saves: [], unreadEnd: end });
  }
  return [...parties.values(), ...alone.values()];
}

/** The states of a run by save id, oldest first; the record of its end is the last one. */
export function statesOf(partie: Partie): Map<string, RunState | undefined> {
  const states = new Map<string, RunState | undefined>(partie.saves.map((found) => [saveId(found), found.save]));
  if (partie.record) states.set(recordId(partie.record), partie.record);
  return states;
}

/** `location`: the name of a save's place. The clock is the in-game time survived. */
export function timelineOf(partie: Partie, location: (state: RunState) => string | undefined): SaveInfo[] {
  const infos = partie.saves.map(
    (found): SaveInfo => ({
      file: saveId(found),
      realTimeMs: found.savedAtMs,
      gameClockSec: found.save && found.save.hours * 3600,
      location: found.save && location(found.save),
    }),
  );
  if (partie.unreadEnd) return [...infos, { file: recordId(partie.unreadEnd), realTimeMs: partie.unreadEnd.ms }];
  if (!partie.record) return infos;
  const lastClock = infos[infos.length - 1]?.gameClockSec ?? 0;
  return [
    ...infos,
    {
      file: recordId(partie.record),
      realTimeMs: partie.record.endedAtMs,
      gameClockSec: Math.max(partie.record.hours * 3600, lastClock + MIN_END_SEC),
      location: location(partie.record),
    },
  ];
}

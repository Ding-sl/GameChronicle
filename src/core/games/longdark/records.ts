/**
 * The survival records: what the game's profile keeps of the runs that have ended, whose saves it
 * deletes. Their fields are known from the game's own list of names, none has been read from a
 * real file yet: a record that is not exactly as expected is left out. See
 * docs/the-long-dark.md#runs-that-have-ended.
 */
import { asObject, readList, readNumber, readText, type JsonObject } from "./json";
import { readCounters, readDate, readFileObject, readPages, type DayPage, type LongDarkSave, type RunState } from "./saveFile";

export interface SurvivalRecord extends RunState {
  name: string;
  /** Local time of the end, as digits. */
  stamp: string;
  endedAtMs: number;
  /** Text key of the cause of death; empty when the run did not end that way. */
  causeKey: string;
  endRegion: string;
}

const SURVIVAL_MODES = ["Pilgrim", "Voyageur", "Stalker", "Interloper", "Misery", "Custom"];
/** Challenges and events, which are not told. */
const OTHER_MODES = /^(Challenge|Event|FourDaysOfNight|Story)/;
/** The record and the save may round the hours apart. */
const HOURS_MARGIN = 0.05;
/** Different places a save and a record must share: two runs may well begin at the same one. */
const MIN_SHARED_PLACES = 2;

function readRecord(record: JsonObject): SurvivalRecord | null {
  const mode = readText(record, "m_ExperienceModeType");
  if (OTHER_MODES.test(mode)) return null;
  if (!SURVIVAL_MODES.includes(mode)) throw new Error("The Long Dark record with an unknown difficulty");
  const hours = readNumber(record, "m_ElapsedHours");
  if (!(hours > 0)) throw new Error("The Long Dark record without its hours");
  const { stamp, ms } = readDate(readText(record, "m_EndDate"));
  return {
    name: readText(record, "m_SandboxName").trim(),
    stamp,
    endedAtMs: ms,
    mode,
    hours,
    pages: readPages(record, "m_LogDayInfoList"),
    generalNotes: readText(record, "m_GeneralNotes").trim(),
    counters: readCounters(asObject(record.m_Stats, "m_Stats")),
    causeKey: readText(record, "m_CauseOfDeathLocId"),
    endRegion: readText(record, "m_EndRegion"),
  };
}

export interface ProfileRecords {
  records: SurvivalRecord[];
  /** Why each of the others was left out: it is not as expected. */
  errors: unknown[];
}

/** The records of a profile; one that cannot be read leaves the others. */
export function readRecords(profile: Uint8Array): ProfileRecords {
  const records: SurvivalRecord[] = [];
  const errors: unknown[] = [];
  for (const item of readList(readFileObject(profile), "m_SandboxRecords")) {
    try {
      const record = readRecord(asObject(item, "m_SandboxRecords"));
      if (record) records.push(record);
    } catch (error) {
      errors.push(error);
    }
  }
  return { records, errors };
}

const samePlaces = (a: DayPage["places"], b: DayPage["places"]) => a.every((place, i) => place.key === b[i]?.key);

const samePage = (a: DayPage, b: DayPage | undefined) =>
  b !== undefined &&
  a.places.length === b.places.length &&
  samePlaces(a.places, b.places) &&
  a.afflictions.join() === b.afflictions.join() &&
  a.hoursRested === b.hoursRested &&
  a.conditionLow === b.conditionLow &&
  a.conditionHigh === b.conditionHigh;

/**
 * Whether a record is the end of a save's run: "same" with its name and places alike, "other"
 * when one contradicts the other, "unsure" otherwise.
 */
export function compareRun(record: SurvivalRecord, save: LongDarkSave): "same" | "other" | "unsure" {
  const pageOf = new Map(record.pages.map((page) => [page.day, page]));
  const pageToday = save.today && pageOf.get(save.today.day);
  const isContradicted =
    save.kind !== "survival" ||
    (save.mode !== "" && save.mode !== record.mode) ||
    record.hours < save.hours - HOURS_MARGIN ||
    record.endedAtMs < save.savedAtMs ||
    !save.pages.every((page) => samePage(page, pageOf.get(page.day))) ||
    (save.today !== undefined && pageToday !== undefined && !samePlaces(save.today.places, pageToday.places));
  if (isContradicted) return "other";
  const sharedPages = [...save.pages, ...(save.today && pageToday ? [save.today] : [])];
  const sharedPlaces = new Set(sharedPages.flatMap((page) => page.places.map((place) => place.key)));
  return record.name === save.name && sharedPlaces.size >= MIN_SHARED_PLACES ? "same" : "unsure";
}

/**
 * What a save tells, as facts for the story. A text says only what the previous episode has not told
 * already: the id of such a fact holds what it was compared with too, so that an episode is told
 * again when another state comes before it. An id holds no word of any language.
 */
import type { ProgressItem } from "../../types";
import type { SurvivalRecord } from "./records";
import { COUNTERS, isSamePlace, type Counter, type DayPage, type LongDarkSave, type Place, type RunState } from "./saveFile";
import type { GameTexts } from "./texts";

/** Text keys of the injuries and illnesses told. Mere risks, bonuses and pains are left out. */
const AFFLICTION_KEYS = new Map([
  ["BloodLoss", "GAMEPLAY_BloodLoss"],
  ["Burns", "GAMEPLAY_Burns"],
  ["BurnsElectric", "GAMEPLAY_Burns"],
  ["Dysentery", "GAMEPLAY_Dysentery"],
  ["Infection", "GAMEPLAY_Infection"],
  ["FoodPoisioning", "GAMEPLAY_FoodPoisoning"], // the game's own spelling
  ["SprainedAnkle", "GAMEPLAY_SprainedAnkle"],
  ["SprainedWrist", "GAMEPLAY_SprainedWrist"],
  ["SprainedWristMajor", "GAMEPLAY_SprainedWristMajor"],
  ["Frostbite", "GAMEPLAY_Frostbite"],
  ["Hypothermia", "GAMEPLAY_Hypothermia"],
  ["CabinFever", "GAMEPLAY_CabinFever"],
  ["IntestinalParasites", "GAMEPLAY_IntestinalParasites"],
  ["BrokenRib", "GAMEPLAY_BrokenRib"],
  ["Anxiety", "GAMEPLAY_AfflictionAnxietyAnxious"],
  ["Fear", "GAMEPLAY_AfflictionFearAfraid"],
  ["ToxicFog", "GAMEPLAY_AfflictionToxicFog"],
  ["Suffocating", "GAMEPLAY_AfflictionSuffocating"],
  ["Insomnia", "GAMEPLAY_ESFInsomniaAffliction"],
  ["ChemicalPoisoning", "GAMEPLAY_ChemicalPoisoning"],
  ["Scurvy", "GAMEPLAY_Scurvy"],
  ["BrokenBody", "GAMEPLAY_BrokenBody"],
  ["PoorCirculation", "GAMEPLAY_PoorCirculation"],
  ["SourStomach", "GAMEPLAY_SourStomach"],
  ["UnsettledSleep", "GAMEPLAY_UnsettledSleep"],
  ["WeakConstitution", "GAMEPLAY_WeakConstitution"],
  ["WeakJoints", "GAMEPLAY_WeakJoints"],
  ["CheatDeath", "GAMEPLAY_CheatDeathAfffliction"],
  ["SevereLacerations", "GAMEPLAY_SevereLacerations"],
]);

const COUNTER_TEXTS: Record<Counter, string> = {
  WolvesKilled: "Wolves killed",
  BearsKilled: "Bears killed",
  MooseKilled: "Moose killed",
  CougarsKilled: "Cougars killed",
  StagsKilled: "Deer killed",
  RabbitsKilled: "Rabbits killed",
  RabbitsSnared: "Rabbits caught in a snare",
  PtarmigansKilled: "Ptarmigans killed",
  FishCaught: "Fish caught",
  WolfStruggles: "Struggles with a wolf",
  CougarStruggles: "Struggles with a cougar",
  BearEncountersSurvived: "Bear attacks survived",
  Blizzards: "Blizzards survived",
  ItemsCrafted: "Objects crafted",
  FiresStarted: "Fires started",
};

/** Objects to read, by the game's names for them. */
const DOCUMENT = /^GEAR_\w*(Note|Journal|Memo|Papers|Diary|Logbook|Letter|Pamphlet|PostCard|ClipBoard)/;
/** The game names no point of interest there. */
const NAMELESS_PLACE = "SCENENAME_TheOutdoors";
const DEATH_KEY = /^GAMEPLAY_Death/;
/** Beyond that many days told at once, the usual rest and health of each one are left out. */
const MANY_DAYS = 100;
/** A health worth telling even then, in percent. */
const POOR_HEALTH = 25;

interface ProgressOptions {
  texts: GameTexts;
  /** Whether what the player typed in the journal may be part of the story. */
  sendsNotes: boolean;
}

interface DayWording extends ProgressOptions {
  /** The same day at the end of the previous episode, when it had begun. */
  known?: DayPage;
  isOver: boolean;
  isBrief: boolean;
}

const isSave = (state: RunState): state is LongDarkSave => "missions" in state;
const isRecord = (state: RunState): state is SurvivalRecord => "causeKey" in state;
const pagesOf = (state: RunState | undefined): DayPage[] =>
  state ? [...state.pages, ...(isSave(state) && state.today ? [state.today] : [])] : [];
const rounded = (value: number) => Math.round(value);

/** FNV-1a, 32 bits: short, and the same everywhere. */
function signature(text: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash.toString(16);
}

const placeText = (key: string, texts: GameTexts) => (key === NAMELESS_PLACE ? undefined : texts.get(key));

/** What was added to a list since it was shorter; all of it when it has changed otherwise. */
const addedTo = <T>(before: T[], now: T[], isSame: (a: T, b: T) => boolean): T[] =>
  before.length <= now.length && before.every((item, i) => isSame(item, now[i])) ? now.slice(before.length) : now;

/** "Mystery Lake: Derailment, Train Bridge; Coastal Highway: Coastal Townsite". */
function placesText(places: Place[], texts: GameTexts): string {
  const groups: { region: string; names: string[] }[] = [];
  for (const place of places) {
    const name = placeText(place.key, texts);
    if (!name) continue;
    const region = texts.get(place.regionKey) ?? "";
    let group = groups[groups.length - 1];
    if (group?.region !== region) groups.push((group = { region, names: [] }));
    if (group.names[group.names.length - 1] !== name) group.names.push(name);
  }
  return groups.map(({ region, names }) => `${region ? `${region}: ` : ""}${names.join(", ")}`).join("; ");
}

/** "Sprained Ankle (2 times), Hypothermia". */
function afflictionsText(afflictions: string[], texts: GameTexts): string {
  const times = new Map<string, number>();
  for (const affliction of afflictions) {
    const name = texts.get(AFFLICTION_KEYS.get(affliction) ?? "");
    if (name) times.set(name, (times.get(name) ?? 0) + 1);
  }
  return [...times].map(([name, count]) => (count > 1 ? `${name} (${count} times)` : name)).join(", ");
}

const toldAfflictions = (page: DayPage) => page.afflictions.filter((name) => AFFLICTION_KEYS.has(name));

const healthText = ({ conditionLow: low, conditionHigh: high }: DayPage) => (low === high ? `health ${high}%` : `health ${low} to ${high}%`);

const daySignature = (page: DayPage) =>
  signature(
    JSON.stringify([
      page.places.map((place) => [place.key, place.regionKey]),
      toldAfflictions(page),
      page.hoursRested,
      page.conditionLow,
      page.conditionHigh,
      page.note,
    ]),
  );

/** None when the day is as it was at the end of the previous episode. */
function dayItems(page: DayPage, { texts, sendsNotes, known, isOver, isBrief }: DayWording): ProgressItem[] {
  const now = daySignature(page);
  const before = known && daySignature(known);
  if (now === before) return [];
  const places = addedTo(known?.places ?? [], page.places, isSamePlace);
  const afflictions = addedTo(known ? toldAfflictions(known) : [], toldAfflictions(page), (a, b) => a === b);
  const placesPart = placesText(places, texts);
  const afflictionsPart = afflictionsText(afflictions, texts);
  const hasNewNote = page.note !== "" && page.note !== known?.note;
  const isPoor = page.conditionLow < POOR_HEALTH;
  const parts = [
    placesPart || `no ${known ? "other " : ""}place recorded`,
    ...(afflictionsPart ? [`suffered ${afflictionsPart}`] : []),
    ...(page.hoursRested > 0 && !isBrief ? [`${page.hoursRested} h of rest in all`] : []),
    ...(page.conditionHigh > 0 && (isPoor || !isBrief) ? [healthText(page)] : []),
    ...(hasNewNote && sendsNotes ? [`the player's own note in the journal: "${page.note.replace(/\s+/g, " ")}"`] : []),
  ];
  return [
    {
      id: `day-${page.day}:${before ? `${before}-` : ""}${now}`,
      text: `Day ${page.day}${isOver ? "" : " (not over yet)"}${known ? ", continued" : ""}: ${parts.join("; ")}.`,
    },
  ];
}

/** None when the counter has not moved up; an older save played otherwise may have a lower one. */
function counterItems(counter: Counter, state: RunState, previous: RunState | undefined): ProgressItem[] {
  // The game counts the weight of the fish, not their number: a small one may add less than one.
  const isWeight = counter === "FishCaught";
  const valueOf = ({ counters }: RunState) => (isWeight ? counters[counter] : rounded(counters[counter]));
  const total = valueOf(state);
  const before = previous ? valueOf(previous) : 0;
  if (total <= before) return [];
  const id = `${counter}:${before}-${total}`;
  if (isWeight) return [{ id, text: `${COUNTER_TEXTS[counter]}, how many is not recorded.` }];
  return [{ id, text: `${COUNTER_TEXTS[counter]}: ${before > 0 ? `${total - before} more (${total} since the start)` : total}.` }];
}

function missionItems(save: LongDarkSave, texts: GameTexts): ProgressItem[] {
  const items: ProgressItem[] = [];
  for (const mission of save.missions) {
    const name = texts.get(mission.nameKey);
    if (!name || (!mission.isActive && !mission.isCompleted)) continue;
    const detail = texts.get(mission.descriptionKey);
    const withDetail = detail ? { detail } : {};
    const isUnderWay = mission.isActive && !mission.isCompleted;
    items.push(
      isUnderWay
        ? { id: `mission:${mission.id}`, text: `Mission under way: ${name}`, ...withDetail, isOngoing: true }
        : { id: `mission-done:${mission.id}`, text: `Mission completed: ${name}`, ...withDetail },
    );
    for (const objective of save.objectives) {
      const text = texts.get(objective.descriptionKey);
      if (objective.missionId !== mission.id || objective.isHidden || !text) continue;
      if (objective.isCompleted) items.push({ id: `objective-done:${objective.id}`, text: `Objective completed (${name}): ${text}` });
      else if (isUnderWay) items.push({ id: `objective:${objective.id}`, text: `Objective to reach (${name}): ${text}`, isOngoing: true });
    }
  }
  return items;
}

/** The end of a run, from its survival record. */
function endItem(record: SurvivalRecord, texts: GameTexts): ProgressItem {
  const place = lastPlace(record, texts);
  const where = place ? ` Last place entered: ${place.name}${place.region ? ` (${place.region})` : ""}.` : "";
  if (!DEATH_KEY.test(record.causeKey)) return { id: "end", text: `This survival run is over; how it ended is not recorded.${where}` };
  const cause = texts.get(record.causeKey);
  return {
    id: `death:${record.causeKey}`,
    text: `The character died, and this survival run is over for good. ${cause && !cause.includes("…") ? `Cause, in the game's words: ${cause}.` : "The cause is not recorded."}${where}`,
  };
}

function lastPlace(state: RunState, texts: GameTexts): { name: string; region?: string } | undefined {
  for (const page of pagesOf(state).reverse()) {
    for (const place of [...page.places].reverse()) {
      const name = placeText(place.key, texts);
      if (name) return { name, region: texts.get(place.regionKey) };
    }
  }
  const region = isRecord(state) ? texts.get(state.endRegion) : undefined;
  return region ? { name: region } : undefined;
}

/** Place of a save, else the last one entered. */
export function locationOf(state: RunState, texts: GameTexts): string | undefined {
  return (isSave(state) && placeText(state.placeKey, texts)) || lastPlace(state, texts)?.name;
}

/** None when the notes are as they were at the end of the previous episode. */
function notesItems(notes: string, known: string, { sendsNotes }: ProgressOptions): ProgressItem[] {
  if (notes === "" || notes === known) return [];
  const added = notes.startsWith(known) ? notes.slice(known.length) : notes;
  return [
    {
      id: `notes:${known ? `${signature(known)}-` : ""}${signature(notes)}`,
      text: sendsNotes
        ? `The player wrote in the general notes of the journal: "${added.replace(/\s+/g, " ").trim()}"`
        : "The general notes of the journal were completed (nothing to tell).",
    },
  ];
}

/**
 * Facts of `state`, after `previous`, the last state of the episode before: those that have moved
 * since for the days, counters and notes, all of them for the others.
 */
export function progressItems(state: RunState, previous: RunState | undefined, options: ProgressOptions): ProgressItem[] {
  const { texts } = options;
  const isSurvival = !isSave(state) || state.kind === "survival";
  const mode = isSurvival ? texts.get(`GAMEPLAY_${state.mode}`) : undefined;
  const known = new Map(pagesOf(previous).map((page) => [page.day, page]));
  const pages = pagesOf(state);
  const isBrief = pages.filter((page) => !known.has(page.day)).length > MANY_DAYS;
  const day = isSave(state) ? state.day : (pages[pages.length - 1]?.day ?? 0);
  const hours = rounded(state.hours);
  return [
    ...(mode ? [{ id: `mode:${state.mode}`, text: `Survival run, at the difficulty the game calls "${mode}".` }] : []),
    {
      // The date makes it new in each episode, even when no time has passed.
      id: `survived:${state.stamp}/${day}/${hours}`,
      text: `The session ends on day ${day}, after ${hours} in-game hours in all. The days below are in order; each gives the places entered, in order, region by region, then, when worth telling, what was suffered, the rest, and the health from its lowest to its highest. The game records nothing else: neither what was done at a place nor why, nor the weather, nor how a fight or an accident went. Make none of it up; when there is little, one or two sentences are enough.`,
    },
    ...pages.flatMap((page) => dayItems(page, { ...options, known: known.get(page.day), isOver: isRecord(state) || page.day < day, isBrief })),
    ...notesItems(state.generalNotes, previous?.generalNotes ?? "", options),
    ...(isSurvival ? COUNTERS.flatMap((counter) => counterItems(counter, state, previous)) : []),
    ...(isSave(state) ? missionItems(state, texts) : []),
    ...(isSave(state) && isSurvival ? documentItems(state, texts) : []),
    ...(isRecord(state) ? [endItem(state, texts)] : []),
  ];
}

function documentItems(save: LongDarkSave, texts: GameTexts): ProgressItem[] {
  return save.items.flatMap((item) => {
    const title = DOCUMENT.test(item) ? texts.get(item.replace(/^GEAR_/, "GAMEPLAY_")) : undefined;
    return title ? [{ id: `document:${item}`, text: `Document now in the pack: ${title}` }] : [];
  });
}

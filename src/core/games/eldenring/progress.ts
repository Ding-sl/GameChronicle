/**
 * What a state of an Elden Ring character tells, as progress items, in few words: a long past
 * makes over a thousand of them. See docs/elden-ring.md#progress.
 */
import { MIN_EPISODE_PLAYTIME_SEC } from "../../timeline";
import type { Language } from "../../language";
import type { ProgressItem } from "../../types";
import { areaOfRegion, localName } from "./names";
import { chainOf, lastOf, type CharacterState, type Partie, type PartiePoint } from "./parties";
import type { SlotState } from "./saveFile";
import { BOSSES, type BossRow } from "./tables/bosses";
import { GRACES } from "./tables/graces";
import { ITEMS } from "./tables/items";

type ItemKind = keyof typeof ITEMS;

const KIND_LABELS: Record<ItemKind, string> = {
  weapon: "Weapon",
  shield: "Shield",
  talisman: "Talisman",
  spiritAshes: "Spirit ashes",
  map: "Map",
  greatRune: "Great Rune",
  key: "Key item",
};
const BOSS_BY_FLAG = new Map(BOSSES.map((boss) => [boss[0], boss]));
/** What a New Game+ takes back or not: each on its own. */
const KINDS_TAKEN_BACK = ["boss-", "grace-", "area-"];

const ITEM_BY_ID = new Map<number, { kind: ItemKind; name: string }>(
  (Object.keys(ITEMS) as ItemKind[]).flatMap((kind) => ITEMS[kind].map(([id, name]) => [id, { kind, name }] as const)),
);
/** A weapon's number also says its affinity and its upgrade: one in ten thousand is its own. */
const WEAPON_VARIANTS = 10_000;
const FIRST_NOT_WEAPON = 0x10000000;
/** Spirit ashes are a thousand apart, each followed by its upgrades. */
const FIRST_GOODS = 0x40000000;
const SPIRIT_ASHES_VARIANTS = 1000;
const MAX_SPIRIT_ASHES_UPGRADE = 10;

function itemOf(id: number): { kind: ItemKind; name: string } | undefined {
  if (id < FIRST_NOT_WEAPON) return ITEM_BY_ID.get(id - (id % WEAPON_VARIANTS));
  const upgrade = (id - FIRST_GOODS) % SPIRIT_ASHES_VARIANTS;
  const base = upgrade > 0 && upgrade <= MAX_SPIRIT_ASHES_UPGRADE ? ITEM_BY_ID.get(id - upgrade) : undefined;
  return base?.kind === "spiritAshes" ? base : ITEM_BY_ID.get(id);
}

const slug = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, "-");

const inPlace = (name: string, place: string, language: Language) => (name === place ? "" : `, in ${localName(place, language)}`);

const bossItem = ([flag, name, place, count]: BossRow, language: Language): ProgressItem => ({
  id: `boss-${flag}`,
  text: `Defeated ${localName(name, language)}${count ? ` (${count} at once)` : ""}${inPlace(name, place, language)}`,
});

/** In the order of the table: the save does not say when each was beaten. */
const beatenBosses = (flags: ReadonlySet<number>, language: Language): ProgressItem[] =>
  BOSSES.filter(([flag]) => flags.has(flag)).map((boss) => bossItem(boss, language));

/** In the order they were beaten in, which is that of `flags`. */
const datedBosses = (flags: number[], language: Language): ProgressItem[] =>
  flags.flatMap((flag) => {
    const boss = BOSS_BY_FLAG.get(flag);
    return boss ? [bossItem(boss, language)] : [];
  });

/** Areas in the order they were first entered: the one thing the save puts in order. */
function areaItems(regions: readonly number[], language: Language): ProgressItem[] {
  const areas = [...new Set(regions.flatMap((region) => areaOfRegion(region) ?? []))];
  return areas.map((area, i) => ({
    id: `area-${slug(area)}`,
    text: `Entered ${localName(area, language)} (area ${i + 1} of the journey)`,
  }));
}

function graceItems(flags: ReadonlySet<number>, language: Language): ProgressItem[] {
  return GRACES.filter(([flag]) => flags.has(flag)).map(([flag, name, place]) => ({
    id: `grace-${flag}`,
    text: `Grace: ${localName(name, language)}${inPlace(name, place, language)}`,
  }));
}

function heldItems(held: SlotState["items"], language: Language): ProgressItem[] {
  const items = new Map<string, ProgressItem>();
  for (const { id: number } of held) {
    const item = itemOf(number);
    if (!item) continue;
    const id = `${item.kind}-${slug(item.name)}`;
    if (!items.has(id)) items.set(id, { id, text: `${KIND_LABELS[item.kind]}: ${localName(item.name, language)}` });
  }
  return [...items.values()];
}

const factsOf = ({ flags, regions, items }: SlotState, language: Language): ProgressItem[] => [
  ...beatenBosses(flags, language),
  ...areaItems(regions, language),
  ...graceItems(flags, language),
  ...heldItems(items, language),
];

type Facts = Map<string, ProgressItem>;

/**
 * What is known at each state: all it holds, and what those before it did. An item sold or used
 * leaves the save, and would be told again when another one is found.
 */
function factsByState(states: CharacterState[], language: Language): Map<CharacterState, Facts> {
  const facts = new Map<CharacterState, Facts>();
  let known: Facts = new Map();
  for (const state of chainOf(states)) {
    const added = factsOf(state.state, language).filter((item) => !known.has(item.id));
    known = new Map([...known, ...added.map((item) => [item.id, item] as const)]);
    facts.set(state, known);
  }
  return facts;
}

/** Kept from the run before: already there at its end, and still there in the first state of this one. */
function carriedIds(states: CharacterState[], before: Partie | undefined, language: Language): Set<string> {
  if (!before) return new Set();
  const atEnd = [...factsByState(before.states, language).values()].pop()!;
  const atStart = new Set(factsOf(states[0].state, language).map((item) => item.id));
  // One of them gone means that the game took all of its kind back: those there were found again.
  const takenBack = KINDS_TAKEN_BACK.filter((kind) => [...atEnd.keys()].some((id) => id.startsWith(kind) && !atStart.has(id)));
  return new Set([...atEnd.keys()].filter((id) => atStart.has(id) && !takenBack.some((kind) => id.startsWith(kind))));
}

function deathItems(deaths: number, isWholeStory: boolean): ProgressItem[] {
  if (deaths <= 0) return [];
  return [{ id: `deaths-${deaths}`, text: `Deaths of the character since ${isWholeStory ? "the beginning" : "the start of this New Game+"}: ${deaths} in all` }];
}

const START_UNKNOWN: ProgressItem = {
  id: "start-unknown",
  text: "No save of the run just before this New Game+ is known: part of what is listed, of the deaths and of the playtime may come from an earlier run",
};
const FINISHED: ProgressItem = {
  id: "finished",
  text: "Finished the story and started over in New Game+. How the last fight and the ending went is not recorded: say only that this run reached its end",
};
const restOfList = ({ playtimeSec }: CharacterState): ProgressItem => ({
  id: `rest-of-list-${playtimeSec}`,
  text: "What is listed here was done some time before this save, partly during the sessions told in the episodes just before: when exactly is not known",
});

/** The progress at each point of the partie, by save. */
export function progressByPoint({ states, before, cycle, isFinished }: Partie, points: PartiePoint[], language: Language): Map<string, ProgressItem[]> {
  const facts = factsByState(states, language);
  const carried = carriedIds(states, before, language);
  const deathsBefore = before ? lastOf(before.states).state.deaths : 0;
  const endSec = lastOf(states).playtimeSec;
  const isStartUnknown = cycle > 0 && !before;

  const itemsOf = (from: CharacterState): ProgressItem[] => {
    const known = facts.get(from)?.values() ?? factsOf(from.state, language);
    const isAtEnd = isFinished && endSec - from.playtimeSec < MIN_EPISODE_PLAYTIME_SEC;
    return [
      ...(isStartUnknown ? [START_UNKNOWN] : []),
      ...deathItems(from.state.deaths - deathsBefore, cycle === 0 || isStartUnknown),
      ...[...known].filter((item) => !carried.has(item.id)),
      ...(isAtEnd ? [FINISHED] : []),
    ];
  };
  return new Map(
    points.map(({ info, from, bosses, isRest }): [string, ProgressItem[]] => {
      const items = from ? itemsOf(from) : [];
      if (bosses) return [info.file, [...items, ...datedBosses(bosses, language)]];
      return [info.file, from && isRest ? [restOfList(from), ...items] : items];
    }),
  );
}

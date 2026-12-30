/**
 * Star Wars Galactic Racer's profile save (`GriffinSave.<n>.sav`): the conversations played,
 * the act reached, the runs and the planets raced on. See docs/galactic-racer.md.
 */
import { Reader, readGvas, readProps, type GvasProps, type GvasValue } from "../unreal/gvas";

export const PROFILE_CLASS = "/Script/Griffin.CampaignMetaSaveData";

export interface PlanetRaces {
  /** Act number, from 1. */
  act: number;
  /** The game's code for the planet ("Mastiff"), the key of its texts. */
  planet: string;
  eventsStarted: number;
}

export interface Profile {
  /** Conversations played, in the order the game recorded them (`VO.ML.Promoter.InitialWelcome`). */
  conversations: string[];
  /** Gameplay tags unlocked (`Unlock.Cam.Tour1Done`, `Unlock.Cam.Favours.MechanicA`…). */
  unlocks: string[];
  /** Act under way, from 1. */
  currentAct: number;
  runsFinished: number;
  runsFailed: number;
  planets: PlanetRaces[];
  /** Encounters completed (`MYST_106A_Rager_FavourSequence`). */
  mysteries: string[];
}

const isProps = (value: GvasValue): value is GvasProps =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Uint8Array);

/** A property the game leaves out when it has its default value; one that could not be read is an error. */
function optional(props: GvasProps, name: string): GvasValue {
  if (name in props && props[name] === undefined) throw new Error(`Galactic Racer profile: ${name} not read`);
  return props[name];
}
const numberOf = (props: GvasProps, name: string) => {
  const value = optional(props, name);
  return typeof value === "number" ? value : 0;
};
const listOf = (props: GvasProps, name: string) => {
  const value = optional(props, name);
  return Array.isArray(value) ? value : [];
};
const textOf = (props: GvasProps, name: string) => String(optional(props, name) ?? "");
const asBytes = (value: GvasValue, name: string) => {
  if (!(value instanceof Uint8Array)) throw new Error(`Galactic Racer profile without ${name}`);
  return value;
};

/** The asset name of an object path: `/Game/…/PLA_Mastiff.PLA_Mastiff` gives `PLA_Mastiff`. */
export function assetName(path: string): string {
  return path.split(/[./]/).pop() ?? "";
}

/** A byte array holding a flag byte, then a count and that many strings. */
function stringList(bytes: Uint8Array): string[] {
  const r = new Reader(bytes, 1);
  const count = r.count();
  if (count > bytes.length) throw new Error("Galactic Racer string list: bad count");
  const list: string[] = [];
  for (let i = 0; i < count; i++) list.push(r.fstring());
  return list;
}

/** A byte array holding a flag byte, then tagged properties. */
function nestedProps(bytes: Uint8Array): GvasProps {
  return readProps(new Reader(bytes, 1));
}

function planetRaces(trackers: GvasValue[]): PlanetRaces[] {
  const races: PlanetRaces[] = [];
  for (const tracker of trackers) {
    if (!isProps(tracker)) continue;
    const act = /Tour_?(\d+)/.exec(assetName(textOf(tracker, "Tour")))?.[1];
    const planet = assetName(textOf(tracker, "Planet")).replace(/^PLA_/, "");
    if (!act || !planet) continue;
    races.push({ act: Number(act), planet, eventsStarted: numberOf(tracker, "NumEventsStarted") });
  }
  return races;
}

export function readProfile(bytes: Uint8Array): Profile {
  const { className, props } = readGvas(bytes);
  if (className !== PROFILE_CLASS) throw new Error(`Not a Galactic Racer profile: ${className}`);
  const meta = nestedProps(asBytes(props.MetaProgressionData, "MetaProgressionData"));
  const runs = listOf(meta, "CampaignRunTrackers").filter(isProps);
  return {
    conversations: stringList(asBytes(props.NarrativeContextData, "NarrativeContextData")),
    unlocks: stringList(asBytes(props.UnlockSystemData, "UnlockSystemData")),
    currentAct: numberOf(meta, "MainCampaignCurrentTourIx") + 1,
    runsFinished: runs.reduce((sum, run) => sum + numberOf(run, "NumRunsFinished"), 0),
    runsFailed: runs.reduce((sum, run) => sum + numberOf(run, "NumRunsFailed"), 0),
    planets: planetRaces(listOf(meta, "PlanetPlayTrackers")),
    mysteries: listOf(meta, "MysteryInteractionsCompleted").map((m) => assetName(String(m))),
  };
}

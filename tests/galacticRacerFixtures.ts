/** Fictional Star Wars Galactic Racer files, written in the game's formats (see docs/galactic-racer.md). */
import { gvasFile, int, props, structs, tag, Writer } from "./unrealFixtures";

const objects = (name: string, paths: string[]) => {
  const w = new Writer().i32(paths.length);
  for (const p of paths) w.fstring(p);
  return tag(name, ["ArrayProperty", ["ObjectProperty"]], w.done());
};
const byteArray = (name: string, bytes: Uint8Array) =>
  tag(name, ["ArrayProperty", ["ByteProperty"]], new Writer().i32(bytes.length).bytes(bytes).done());
/** A flag byte, a count and strings, then data this reader does not use. */
const stringList = (list: string[]) => {
  const w = new Writer().u8(0).i32(list.length);
  for (const s of list) w.fstring(s);
  return w.fstring("Character.DarkEnigma").done();
};

const CAMPAIGN = "/Game/Griffin/Gameplay/Campaign/CAM_GfnCampaign.CAM_GfnCampaign";
const tour = (act: number) => `/Game/Griffin/Gameplay/Campaign/Tours/Tour_${act}/CAM_Tour${act}.CAM_Tour${act}`;
const planetPath = (code: string) => `/Game/Griffin/Gameplay/Config/Planets/PLA_${code}.PLA_${code}`;

export interface ProfileFixture {
  conversations: string[];
  unlocks?: string[];
  /** Act under way, from 1. */
  act?: number;
  runs?: [finished: number, failed: number];
  planets?: [act: number, code: string, events: number][];
  mysteries?: string[];
}

/** A `GriffinSave.6.sav` profile. */
export function profileFile(f: ProfileFixture): Uint8Array {
  const [finished, failed] = f.runs ?? [0, 0];
  const meta = props(
    int("MainCampaignCurrentTourIx", (f.act ?? 1) - 1),
    structs("CampaignRunTrackers", "CampaignRunTracker", [
      props(
        tag("Campaign", ["ObjectProperty"], new Writer().fstring(CAMPAIGN).done()),
        int("NumRunsFinished", finished),
        int("NumRunsFailed", failed),
      ),
    ]),
    structs(
      "PlanetPlayTrackers",
      "PlanetPlayTracker",
      (f.planets ?? []).map(([act, code, events]) =>
        props(
          tag("Tour", ["ObjectProperty"], new Writer().fstring(tour(act)).done()),
          tag("Planet", ["ObjectProperty"], new Writer().fstring(planetPath(code)).done()),
          int("NumEventsStarted", events),
        ),
      ),
    ),
    objects(
      "MysteryInteractionsCompleted",
      (f.mysteries ?? []).map((m) => `/Game/Griffin/Narrative/MysteryInteractions/${m}.${m}`),
    ),
  );
  const body = props(
    byteArray("NarrativeContextData", stringList(f.conversations)),
    byteArray("UnlockSystemData", stringList(f.unlocks ?? [])),
    byteArray("MetaProgressionData", new Writer().u8(0).bytes(meta).done()),
    tag("BuildInfo", ["StrProperty"], new Writer().fstring("386500").done()),
  );
  return gvasFile("/Script/Griffin.CampaignMetaSaveData", body);
}

/** Names of what the save only numbers, in the writing language when the official one is known. */
import type { Language } from "../../language";
import { OFFICIAL_NAMES } from "./tables/officialNames";
import { MAP_PLACES, TILES_BY_AREA } from "./tables/places";

/** Several names may share one entry of the tables. */
const SEPARATOR = " & ";

export function localName(name: string, language: Language): string {
  return name
    .split(SEPARATOR)
    .map((part) => OFFICIAL_NAMES[part]?.[language] ?? part)
    .join(SEPARATOR);
}

/** Parts of the open world, by the first four digits of their regions' numbers. */
const OPEN_WORLD_AREAS: ReadonlyMap<number, string> = new Map([
  [6100, "Limgrave"],
  [6101, "Limgrave"],
  [6102, "Weeping Peninsula"],
  [6200, "Liurnia of the Lakes"],
  [6201, "Liurnia of the Lakes"],
  [6202, "Moonlight Altar"],
  [6300, "Altus Plateau"],
  [6301, "Capital Outskirts"],
  [6302, "Mt. Gelmir"],
  [6400, "Caelid"],
  [6401, "Caelid"],
  [6402, "Greyoll's Dragonbarrow"],
  [6500, "Forbidden Lands"],
  [6501, "Mountaintops of the Giants"],
  [6502, "Consecrated Snowfield"],
  [6503, "Consecrated Snowfield"],
  [6800, "Gravesite Plain"],
  [6810, "Gravesite Plain"],
  [6820, "Castle Ensis"],
  [6830, "Cerulean Coast"],
  [6840, "Charo's Hidden Grave"],
  [6841, "Foot of the Jagged Peak"],
  [6850, "Jagged Peak"],
  [6860, "Abyssal Woods"],
  [6900, "Scadu Altus"],
  [6901, "Rauh Base"],
  [6902, "Scadu Altus"],
  [6903, "Scadu Altus"],
  [6930, "Scaduview"],
  [6940, "Ancient Ruins of Rauh"],
  [6941, "Ancient Ruins of Rauh"],
]);

/**
 * Areas of the maps that two of them share, by the first four digits of the regions' numbers. The
 * second one opens much later: naming it too early would be false, and would give the story away.
 * No region was found to be the Lake of Rot's alone.
 */
const SHARED_MAP_AREAS: ReadonlyMap<number, string> = new Map([
  [1201, "Ainsel River"],
  [1202, "Nokron, Eternal City"],
  [1207, "Nokron, Eternal City"],
]);
/** The regions of those maps that can be entered before Nokron opens. */
const SIOFRA_REGIONS: ReadonlySet<number> = new Set([1202001, 1202013, 1202032, 1202033, 1202034, 1207031]);

/** English name of the area a region is in: `6100001` in the open world, `1000000` for the map 10_00. */
export function areaOfRegion(region: number): string | undefined {
  if (SIOFRA_REGIONS.has(region)) return "Siofra River";
  const start = Math.floor(region / 1000);
  const map = String(start).padStart(4, "0");
  return OPEN_WORLD_AREAS.get(start) ?? SHARED_MAP_AREAS.get(start) ?? MAP_PLACES[`${map.slice(0, 2)}_${map.slice(2)}`];
}

const AREA_OF_TILE = new Map(Object.entries(TILES_BY_AREA).flatMap(([area, tiles]) => tiles.split(" ").map((tile) => [tile, area] as const)));

/** English name of the place of a map, `AA_BB_CC`; undefined when it covers several or is not known. */
export function placeOfMap(map: string): string | undefined {
  const place = AREA_OF_TILE.get(map) ?? MAP_PLACES[map.slice(0, 5)];
  return place?.includes(SEPARATOR) ? undefined : place;
}

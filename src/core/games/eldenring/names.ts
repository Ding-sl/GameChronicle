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
  [6502, "Mountaintops of the Giants"],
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

/** Regions numbered as if they were in the area next to them, such as those outside a castle's gates. */
const REGIONS_OF_ANOTHER_AREA: ReadonlyMap<number, string> = new Map([
  [1100011, "Capital Outskirts"],
  [1400011, "Liurnia of the Lakes"],
  [2101013, "Scaduview"],
  [6860001, "Midra's Manse"],
  [6860002, "Midra's Manse"],
  [6860004, "Midra's Manse"],
]);

/**
 * The regions of the maps that two areas share. One of the two is reached later, sometimes much later:
 * naming it too early would be false, and would give the story away. A region missing here is not told.
 */
const SHARED_MAP_REGIONS: Record<string, readonly number[]> = {
  "Ainsel River": [1201000, 1201001, 1201002, 1201003, 1201011, 1201012, 1201013, 1201014],
  "Lake of Rot": [1201015, 1201016, 1201017],
  "Siofra River": [1202001, 1202011, 1202012, 1202013, 1202032, 1202033, 1202034, 1207031],
  "Nokron, Eternal City": [
    1202000, 1202002, 1202003, 1202004, 1202007, 1202020, 1207021, 1207022, 1207023, 1207024, 1207025, 1207026,
  ],
  "Carian Study Hall": [3411000, 3411001, 3411002, 3411003, 3411004, 3411005, 3411006, 3411007],
  "Divine Tower of Liurnia": [3411090],
  "Sealed Tunnel": [3412000, 3412001, 3412002, 3412003, 3412010, 3412011, 3412012, 3412013],
  "Divine Tower of West Altus": [3412090],
};
const AREA_IN_SHARED_MAP = new Map(
  Object.entries(SHARED_MAP_REGIONS).flatMap(([area, regions]) => regions.map((region) => [region, area] as const)),
);

/** English name of the area a region is in: `6100001` in the open world, `1000000` for the map 10_00. */
export function areaOfRegion(region: number): string | undefined {
  const start = Math.floor(region / 1000);
  const map = String(start).padStart(4, "0");
  const area = REGIONS_OF_ANOTHER_AREA.get(region) ?? OPEN_WORLD_AREAS.get(start) ?? MAP_PLACES[`${map.slice(0, 2)}_${map.slice(2)}`];
  return area?.includes(SEPARATOR) ? AREA_IN_SHARED_MAP.get(region) : area;
}

const AREA_OF_TILE = new Map(Object.entries(TILES_BY_AREA).flatMap(([area, tiles]) => tiles.split(" ").map((tile) => [tile, area] as const)));

/** English name of the place of a map, `AA_BB_CC`; undefined when it covers several or is not known. */
export function placeOfMap(map: string): string | undefined {
  const place = AREA_OF_TILE.get(map) ?? MAP_PLACES[map.slice(0, 5)];
  return place?.includes(SEPARATOR) ? undefined : place;
}

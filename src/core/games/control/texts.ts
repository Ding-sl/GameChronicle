/**
 * The game's own texts: quest titles and summaries, place names. Read from the installed
 * archives in the wanted language, never shipped with the app.
 */
import type { Io } from "../../io";
import type { Language } from "../../language";
import { Archive } from "./archive";
import { parseStringTable } from "./strings";

/** Locale folder of each writing language in the game's archives. */
const LOCALES: Record<Language, string> = {
  fr: "fr",
  en: "en",
  "zh-CN": "zhcn",
  ru: "ru",
  es: "es",
  "pt-BR": "ptbr",
};

/** The string table in `language`: key -> text. */
export async function readStringTable(io: Io, archiveDir: string, language: Language): Promise<Map<string, string>> {
  const locale = LOCALES[language];
  const archive = await Archive.open(io, archiveDir, `base-${locale}`);
  const file = archive.find(`data/stringtables/locale/${locale}/string_table.bin`);
  if (!file) throw new Error(`No string table in base-${locale}`);
  return parseStringTable(await archive.read(file));
}

/**
 * Places named by a segment of a save point's path, most specific first. Zones
 * (`zone_frontline`) are named by their own `ZONE_*` key.
 */
const PLACES: [segment: string, key: string][] = [
  ["hiss_nest", "MAP_SIGNAGE_HISS_NEST"],
  ["area_fbc_field_office", "MAP_SIGNAGE_FIELD_OFFICE"],
  ["dungeon_watchtower", "MAP_SIGNAGE_WATCHTOWER"],
  ["dungeon_furnace_sewers", "MAP_SIGNAGE_HEAT_FACTORY"],
];

/**
 * Display name of a save point (`/zone_hiss/areas/hiss_nest/…`), from the string table;
 * undefined when no part of the path has a known name.
 */
export function placeOf(savePoint: string, strings: Map<string, string>): string | undefined {
  const segments = savePoint.toLowerCase().split("/");
  for (const [segment, key] of PLACES) {
    if (segments.includes(segment) && strings.has(key)) return strings.get(key);
  }
  const zone = segments.find((s) => s.startsWith("zone_"));
  return zone ? strings.get(zone.toUpperCase())?.trim() || undefined : undefined;
}

/**
 * The stories of a campaign's saves, kept on disk: reading them all again at each start takes up to
 * half a minute. See docs/baldurs-gate-3.md#cache.
 */
import type { Io } from "../../io";
import { readCache, writeCache } from "../cacheFile";
import type { LoggedDialogue, SavedQuest, SaveStory } from "./saveFile";
import { BALDURS_GATE_3_ID } from "./settings";

/** To raise when what `readStory` gives changes. */
const STORY_VERSION = "1";

/** A story as it was read from a file, which still holds it while its version is the same. */
export interface KeptStory {
  path: string;
  version: string;
  story: SaveStory;
}

/** Saves that follow each other have most of their story in common: each part is written once. */
interface StoredStories {
  dialogues: LoggedDialogue[];
  quests: SavedQuest[];
  flags: string[];
  /** By the start of their package, which a save and its copy share. */
  stories: Record<string, { playtimeSec: number; clockSec: number; log: number[]; quests: number[]; flags: number[] }>;
  files: { path: string; version: string; header: string }[];
}

const cacheName = (campaignId: string) => `${BALDURS_GATE_3_ID}-stories-${campaignId}`;

/** A list of values without doubles, and the place of each one in it. */
function gather<T>(): { values: T[]; placeOf: (value: T) => number } {
  const values: T[] = [];
  const places = new Map<string, number>();
  const placeOf = (value: T) => {
    const text = JSON.stringify(value);
    let place = places.get(text);
    if (place === undefined) {
      place = values.push(value) - 1;
      places.set(text, place);
    }
    return place;
  };
  return { values, placeOf };
}

function decode(stored: StoredStories): KeptStory[] {
  const stories = new Map(
    Object.entries(stored.stories).map(([header, { playtimeSec, clockSec, log, quests, flags }]): [string, SaveStory] => [
      header,
      {
        header,
        playtimeSec,
        clockSec,
        log: log.map((i) => stored.dialogues[i]),
        quests: quests.map((i) => stored.quests[i]),
        flags: new Set(flags.map((i) => stored.flags[i])),
      },
    ]),
  );
  return stored.files.map(({ path, version, header }) => {
    const story = stories.get(header);
    if (!story) throw new Error("File without its story");
    return { path, version, story };
  });
}

export const readKeptStories = async (io: Io, campaignId: string): Promise<KeptStory[]> =>
  (await readCache(io, cacheName(campaignId), STORY_VERSION, decode)) ?? [];

export function writeKeptStories(io: Io, campaignId: string, kept: KeptStory[]): Promise<void> {
  const dialogues = gather<LoggedDialogue>();
  const quests = gather<SavedQuest>();
  const flags = gather<string>();
  const stories: StoredStories["stories"] = {};
  for (const { story } of kept) {
    stories[story.header] ??= {
      playtimeSec: story.playtimeSec,
      clockSec: story.clockSec,
      log: story.log.map(dialogues.placeOf),
      quests: story.quests.map(quests.placeOf),
      flags: [...story.flags].map(flags.placeOf),
    };
  }
  return writeCache<StoredStories>(io, cacheName(campaignId), STORY_VERSION, {
    dialogues: dialogues.values,
    quests: quests.values,
    flags: flags.values,
    stories,
    files: kept.map(({ path, version, story }) => ({ path, version, header: story.header })),
  });
}

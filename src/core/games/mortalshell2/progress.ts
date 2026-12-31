/**
 * Mortal Shell II's dialogue entries and progress items, from a save and what the game's
 * archives say of it. See docs/mortal-shell-2.md.
 */
import { MIN_EPISODE_PLAYTIME_SEC } from "../../timeline";
import type { DialogueEntry, DialogueLine, ProgressItem } from "../../types";
import { certainNodes, type Dialogue, type DialogueNode } from "./dialogues";
import { NPC_TABLE, SHELL_TABLE, type GameData, type GameTexts } from "./gameData";
import type { Run } from "./parties";
import type { MortalShellSave } from "./saveFile";

const ENEMY_TAG = /^CharacterId\.Enemy\./;
/** Parts of a story tag that say what kind it is, not what happened. */
const TAG_KINDS = new Set(["character", "characterid", "dialogue", "event", "interact", "levelscripts", "narrative", "npc", "world"]);
/** Tags that only count the meetings with someone: their dialogue says more, or nothing does. */
const MEETING_TAG = /\.((\d+(st|nd|rd|th)|First)(Meet|Time)\w*|Greet(ed|ing)\w*(\.\d+)?|Interact\.\d+)(\.Completed?)?(\.Pt\d+)?$/;
/** Tags of the game's own workings: services opened, steps of a count, end of the introduction. */
const WORKINGS_TAG = /^Character\.Unlocked\.|\.OvaGathered\.\d+|_Post_Intro$/;

/** What a New Game+ keeps of the run before: not to be told again. */
export type Carried = Pick<MortalShellSave, "storyTags" | "places" | "cleansedPlaces" | "equipment" | "memories" | "deaths">;
export const NOTHING_CARRIED: Carried = { storyTags: [], places: [], cleansedPlaces: [], equipment: [], memories: [], deaths: 0 };

/** The dialogues that record each tag. */
function dialoguesByTag(data: GameData): Map<string, Dialogue[]> {
  const byTag = new Map<string, Dialogue[]>();
  for (const dialogue of data.dialogues) {
    for (const tag of new Set(dialogue.nodes.flatMap((n) => n.tags))) {
      byTag.set(tag, [...(byTag.get(tag) ?? []), dialogue]);
    }
  }
  return byTag;
}

/** `Pot Brigand` has its name under `PotBrigand`; without one, the internal name is told as is. */
const ownerName = (owner: string, texts: GameTexts) =>
  texts({ table: NPC_TABLE, key: owner.replace(/ /g, "") }) ?? owner;

function speakerOf(node: DialogueNode, texts: GameTexts): string | undefined {
  const name = texts(node.speaker) ?? (node.owner && ownerName(node.owner, texts));
  if (node.isPlayer) return name ? `${name} (the player's shell)` : "The player's shell";
  return name;
}

/**
 * What was said for certain in the dialogues that recorded these tags, one entry per tag. A
 * tag several dialogues record says nothing of which one was heard.
 */
export function dialogueEntries(storyTags: string[], data: GameData, texts: GameTexts): DialogueEntry[] {
  const byTag = dialoguesByTag(data);
  const told = new Set<DialogueNode>();
  const entries: DialogueEntry[] = [];
  storyTags.forEach((tag, index) => {
    const [dialogue, ...others] = byTag.get(tag) ?? [];
    if (!dialogue || others.length > 0) return;
    const spoken: { speaker?: string; text: string }[] = [];
    for (const node of certainNodes(dialogue, tag)) {
      const text = texts(node.line);
      if (!text || told.has(node)) continue;
      told.add(node);
      spoken.push({ speaker: speakerOf(node, texts), text });
    }
    if (spoken.length === 0) return;
    const speakers = [...new Set(spoken.flatMap((s) => s.speaker ?? []))];
    // Shells answer without the player choosing their words: no line is the player's own.
    const isNamed = speakers.length > 1;
    const lines = spoken.map(({ speaker, text }): DialogueLine => ({ isPlayer: false, text: isNamed && speaker ? `${speaker}: ${text}` : text }));
    entries.push({
      key: `${dialogue.id}#${tag}`,
      gameTime: index,
      gameDateLabel: "",
      speaker: speakers.length > 0 ? speakers.join(" & ") : undefined,
      lines,
    });
  });
  return entries;
}

/** `Dialogue.Merchant.Dog.Killed` as `Merrick › Dog › Killed`; undefined for someone's name alone, which tells nothing. */
function tagLabel(tag: string, texts: GameTexts): string | undefined {
  const parts = tag.split(".").filter((part) => !TAG_KINDS.has(part.toLowerCase()));
  if (parts.length === 1 && texts({ table: NPC_TABLE, key: parts[0] })) return undefined;
  return parts
    .map((part) => texts({ table: NPC_TABLE, key: part }) ?? part.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " "))
    .join(" › ");
}

/** Bosses defeated, then what the story recorded and no dialogue told. */
function storyItems(storyTags: string[], data: GameData, texts: GameTexts): ProgressItem[] {
  const told = dialogueEntries(storyTags, data, texts).map((e) => e.key.slice(e.key.indexOf("#") + 1));
  return storyTags.flatMap((tag) => {
    if (ENEMY_TAG.test(tag)) {
      const name = texts(data.names.get(tag));
      return name ? [{ id: `defeated-${tag}`, text: `Defeated ${name}` }] : [];
    }
    if (MEETING_TAG.test(tag) || WORKINGS_TAG.test(tag) || told.some((t) => t === tag || t.startsWith(`${tag}.`))) return [];
    const label = tagLabel(tag, texts);
    return label ? [{ id: `story-${tag}`, text: `Recorded by the game under the internal label: ${label}` }] : [];
  });
}

const EQUIPMENT_KINDS: Record<string, string> = {
  ST_Core_Weapons: "Obtained the weapon",
  ST_Core_Sidearms: "Obtained the sidearm",
  ST_Core_Seals: "Obtained the seal",
  [SHELL_TABLE]: "Can now inhabit the shell of",
};

function equipmentItems(equipment: string[], data: GameData, texts: GameTexts): ProgressItem[] {
  return equipment.flatMap((tag) => {
    const ref = data.names.get(tag);
    const name = texts(ref);
    if (!ref || !name) return [];
    const epithet = ref.table === SHELL_TABLE ? texts({ table: SHELL_TABLE, key: `${ref.key}Subname` }) : undefined;
    return [{ id: `equipment-${tag}`, text: `${EQUIPMENT_KINDS[ref.table]} ${name}${epithet ? ` (${epithet})` : ""}` }];
  });
}

function memoryItems(memories: string[], data: GameData, texts: GameTexts): ProgressItem[] {
  return memories.flatMap((id) => {
    const memory = data.memories.get(id);
    const title = texts(memory?.title);
    const shell = memory && texts(data.names.get(memory.shell));
    if (!memory || !title || !shell) return [];
    return [{ id: `memory-${id}`, text: `Relived a memory of ${shell}: "${title}"${memory.isSequel ? " (a later part)" : ""}` }];
  });
}

export const placeName = (place: string | undefined, data: GameData, texts: GameTexts) =>
  place === undefined ? undefined : texts(data.places.get(place));

function placeItems(places: string[], id: string, done: string, data: GameData, texts: GameTexts): ProgressItem[] {
  return places.flatMap((place) => {
    const name = placeName(place, data, texts);
    return name ? [{ id: `${id}-${place}`, text: `${done} ${name}` }] : [];
  });
}

const without = (list: string[], carried: string[]) => list.filter((item) => !carried.includes(item));

function runItems({ carried, isStartUnknown }: Run, deaths: number, isFinished: boolean): ProgressItem[] {
  const items: ProgressItem[] = [];
  if (isStartUnknown) {
    items.push({
      id: "start-unknown",
      text: "This is a New Game+ and the end of the run just before is not known: part of what the first save holds, and of its playtime, may come from an earlier run",
    });
  }
  const count = deaths - carried.deaths;
  if (count > 0) {
    const since = isStartUnknown ? ", maybe with those of an earlier run" : " since the start of this run";
    items.push({ id: `deaths-${count}`, text: `Deaths of the player${since}: ${count}` });
  }
  if (isFinished) {
    items.push({
      id: "finished",
      text: "Finished the story and started over in New Game+. How the last fight and the ending went is not recorded: say only that this run reached its end",
    });
  }
  return items;
}

/**
 * The saves that show the end of a run: the last one, and those from which it adds too little
 * to make an episode, since the timeline then leaves it out.
 */
function finishedSaves({ infos, storyTags, finishedAt }: Run, data: GameData, texts: GameTexts): Set<string> {
  const playtimeOf = (file: string | undefined) => infos.find((i) => i.file === file)?.playtimeSec;
  const end = playtimeOf(finishedAt);
  if (finishedAt === undefined || end === undefined) return new Set();
  const told = (file: string) => dialogueEntries(storyTags.get(file) ?? [], data, texts).length;
  const isAtEnd = (file: string) => {
    const left = end - (playtimeOf(file) ?? 0);
    return file === finishedAt || (left >= 0 && left < MIN_EPISODE_PLAYTIME_SEC && told(file) === told(finishedAt));
  };
  return new Set([...storyTags.keys()].filter(isAtEnd));
}

/** What each of these saves shows of the run; those that could not be read are left out. */
export function progressBySave(run: Run, files: string[], data: GameData, texts: GameTexts): Map<string, ProgressItem[]> {
  const { carried } = run;
  const finished = finishedSaves(run, data, texts);
  return new Map(
    files.flatMap((file): [string, ProgressItem[]][] => {
      const save = run.saves.get(file);
      if (!save) return [];
      const items = [
        ...storyItems(run.storyTags.get(file) ?? [], data, texts),
        ...equipmentItems(without(save.equipment, carried.equipment), data, texts),
        ...memoryItems(without(save.memories, carried.memories), data, texts),
        ...placeItems(without(save.places, carried.places), "place", "Reached", data, texts),
        ...placeItems(without(save.cleansedPlaces, carried.cleansedPlaces), "cleansed", "Cleansed", data, texts),
        ...runItems(run, save.deaths, finished.has(file)),
      ];
      return [[file, items]];
    }),
  );
}

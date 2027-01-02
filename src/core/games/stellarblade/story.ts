/**
 * What a run tells, in the game's words: scenes, quests, bosses, documents, places and
 * endings. See docs/stellar-blade.md#episodes.
 */
import type { Language } from "../../language";
import type { DialogueEntry, DialogueLine, ProgressItem, Quest } from "../../types";
import type { RunState, SavedQuest } from "./saveFile";
import type { SceneLine } from "./sceneAsset";
import type { Scenes } from "./scenes";
import { AREAS, CHARACTERS, DOCUMENTS, INTERFACE, LINES, QUESTS, type GameTexts } from "./texts";

const PLAYER = "Seq_Actor_EVE";

// --- Scenes

/** Spawns, gestures and turns of a fight, without anything said for the story. */
const NOT_A_SCENE = /^(?:NPCSpawn|Interaction|PhaseChange)_/;
/** Greetings, goodbyes and set phrases of shops and passers-by. */
const SMALL_TALK =
  /^Subtitle_NPC_(?!D1G-g2r_Script_).*_(?:Start|End)_|_Common_|_NPCChat_|_Keyword_|Spotter|LilyShop|BasicTalk/;
/** Where a single line is only called out in passing: outside quests, conversations and films. */
const IN_PASSING = /^(?:Seq_)?Subtitle_|^Env(?:Obj)?_/;
const QUEST_SCENE = /Quest_/;
/** A scene where the player chose what to answer: the save only lists the answer given. */
const CHOICE_SCENE = /^TS_/;

export const isStoryScene = (scene: string) => !NOT_A_SCENE.test(scene) && !SMALL_TALK.test(scene);
const isInPassing = (scene: string, lines: SceneLine[]) => lines.length === 1 && IN_PASSING.test(scene) && !QUEST_SCENE.test(scene);

/**
 * The dialogue entry of each scene that has one, by its name. `scenes`: in the order they
 * were played; a line that several scenes share is told in the first one.
 */
export function dialogueEntries(scenes: string[], lines: Scenes, texts: GameTexts): Map<string, DialogueEntry> {
  const entries = new Map<string, DialogueEntry>();
  const told = new Set<string>();
  scenes.forEach((scene, index) => {
    const known = lines.get(scene) ?? [];
    if (!isStoryScene(scene) || isInPassing(scene, known)) return;
    const spoken = known.flatMap(({ key, speaker }) => {
      const text = told.has(key) ? undefined : texts.text(LINES, key);
      if (!text) return [];
      told.add(key);
      return [{ text, speaker: speaker && texts.text(LINES, speaker), isPlayer: speaker === PLAYER }];
    });
    if (spoken.length === 0) return;
    const isChoice = CHOICE_SCENE.test(scene);
    const speakers = [...new Set(spoken.map((s) => (s.isPlayer ? `${s.speaker} (the player's character)` : (s.speaker ?? "Unknown voice"))))];
    const entryLines = spoken.map(({ text, speaker, isPlayer }): DialogueLine => {
      // The others are written for EVE: the player did not choose them.
      if (isPlayer && isChoice) return { isPlayer: true, text };
      return { isPlayer: false, text: speakers.length > 1 && speaker ? `${speaker}: ${text}` : text };
    });
    entries.set(scene, { key: scene, gameTime: index, gameDateLabel: "", speaker: speakers.join(" & "), lines: entryLines });
  });
  return entries;
}

// --- Quests

const QUEST_KIND = /^Quest_(Epic|Sub|Request)_/;
const KIND_LABEL: Record<string, string> = { Epic: "main quest", Sub: "side quest", Request: "request from the notice board" };
const kindOf = (quest: SavedQuest) => QUEST_KIND.exec(quest.id)?.[1];

function questItems(quests: SavedQuest[], texts: GameTexts): ProgressItem[] {
  return quests.flatMap((quest) => {
    const kind = kindOf(quest);
    const detail = texts.text(QUESTS, `${quest.id}_Desc`);
    const title = texts.text(QUESTS, `${quest.id}_Title`);
    if (!kind || quest.state === "active" || !(title ?? detail)) return [];
    const verb = quest.state === "completed" ? "Completed" : "Ended without completing";
    return [{ id: `quest-${quest.id}`, text: `${verb} the ${KIND_LABEL[kind]}${title ? ` "${title}"` : ", which the game leaves without a title"}`, detail }];
  });
}

/** The quests with a title, as the game's own journal shows them. */
export function journalOf(state: RunState, texts: GameTexts, language: Language): Quest[] {
  return state.quests.flatMap((quest) => {
    const name = kindOf(quest) && texts.text(QUESTS, `${quest.id}_Title`);
    if (!name) return [];
    const objectives = [...new Set(quest.objectives.flatMap((key) => texts.text(QUESTS, key) ?? []))];
    return [{ id: quest.id, name, status: quest.state, objectives, language }];
  });
}

// --- Bosses, documents, places, endings

const BOSS_NAME = /^Char_M_(.+)_Name$/;
/** `Kill_Character_DED_M_GorillaB_01`: where, who, and which one of its kind. */
const KILL = /^Kill_Character_([A-Za-z0-9]+)_M_(.+?)(?:_\d+)?$/;

/** Only bosses have a name of this kind; variants share it (`GorillaBBrokenHead`). */
function bossItems(milestones: string[], texts: GameTexts): ProgressItem[] {
  const bosses = texts
    .keys(CHARACTERS)
    .flatMap((key) => BOSS_NAME.exec(key)?.[1] ?? [])
    .sort((a, b) => b.length - a.length);
  const items: ProgressItem[] = [];
  /** Where each one was beaten, by its name in English: two may share one in another language. */
  const beaten = new Map<string, Set<string>>();
  for (const milestone of milestones) {
    const [, zone, enemy] = KILL.exec(milestone) ?? [];
    const boss = enemy && bosses.find((b) => enemy.startsWith(b));
    const nameKey = `Char_M_${boss}_Name`;
    const source = boss && texts.english(CHARACTERS, nameKey);
    const id = `boss-${zone}-${enemy}`;
    const zones = (source && beaten.get(source)) || new Set<string>();
    // Two forms of a boss beaten in one place are one fight.
    if (!source || zones.has(zone)) continue;
    const name = texts.text(CHARACTERS, nameKey);
    items.push({ id, text: zones.size > 0 ? `Defeated ${name} again, elsewhere` : `Defeated the boss ${name}` });
    beaten.set(source, zones.add(zone));
  }
  return items;
}

const DOCUMENT = /^Ach_Album_Unlock_Item_(Records_.+)$/;
/** Door codes, which the game files with the documents. */
const DOOR_CODE = /_Passcode_/;

function documentItems(milestones: string[], texts: GameTexts): ProgressItem[] {
  return milestones.flatMap((milestone) => {
    const document = DOCUMENT.exec(milestone)?.[1];
    const title = document && !DOOR_CODE.test(document) && texts.text(DOCUMENTS, `${document}_Title`);
    return title ? [{ id: `document-${document}`, text: `Found the document "${title}"` }] : [];
  });
}

const AREA_ENTERED = /^(\w+?)_EnterZone(?:Trigger)?$/;
/** Places a boss waits in: they have its name. */
const BOSS_ARENA = /_(?:Brute|Opener|GrubShooter|Gigas|Stalker|Juggernaut|Tachy|Belial_[AB]|Marionette|Democrawler|Gorgon|Raven|RavenBeast|Providence|Elder|Maelstrom)$/;
/** Areas whose name is filed under another one. */
const AREA_NAMES: Record<string, string> = {
  SD_StarDescent: "SD_PlayableArea",
  WLA_WasteLand: "WasteLand_WasteLand",
  WLB_Desert: "Desert_Desert",
  ATL_AltesLabor: "AltesLabor_AltesLabor",
  AYL_AbyssLabor: "AbyssLabor_AbyssLabor",
};
/** The first time in the city, whose areas have no name of their own. */
const CITY_ENTERED = "Xion_XionAftDED";
const CITY_NAME = "UI_RegionAlias_E04";

function areaItems(milestones: string[], texts: GameTexts): ProgressItem[] {
  return milestones.flatMap((milestone) => {
    const area = AREA_ENTERED.exec(milestone)?.[1];
    if (!area || BOSS_ARENA.test(area)) return [];
    const name = area === CITY_ENTERED ? texts.text(INTERFACE, CITY_NAME) : texts.text(AREAS, `Activity_${AREA_NAMES[area] ?? area}_Activity_Name`);
    return name ? [{ id: `area-${area}`, text: `Reached ${name}` }] : [];
  });
}

export const campName = (camp: string | undefined, texts: GameTexts) => camp && texts.text(INTERFACE, `UI_CampAlias_${camp}`);

function campItems(camps: string[], texts: GameTexts): ProgressItem[] {
  return camps.flatMap((camp) => {
    const name = campName(camp, texts);
    return name ? [{ id: `camp-${camp}`, text: `Found the camp "${name}"` }] : [];
  });
}

const ENDING_NAMES: Record<string, string> = { KillElder: "Colony", KillLily: "LostMemory", SaveLily: "NewMemory" };

function endingItems(ending: RunState["ending"], texts: GameTexts): ProgressItem[] {
  if (!ending) return [];
  const key = `Activity_Ending_${ENDING_NAMES[ending.id] ?? ending.id}_Activity`;
  const name = texts.text(AREAS, `${key}_Name`);
  return [{ id: `ending-${ending.id}`, text: `Finished the story${name ? `, with the ending "${name}"` : ""}`, detail: texts.text(AREAS, `${key}_Desc`) }];
}

/** `undatedCamps`: found at a time the save does not tell, so in no episode. */
export function progressItems(state: RunState, undatedCamps: ReadonlySet<string>, texts: GameTexts): ProgressItem[] {
  return [
    ...questItems(state.quests, texts),
    ...bossItems(state.milestones, texts),
    ...areaItems(state.milestones, texts),
    ...campItems(state.camps.filter((camp) => !undatedCamps.has(camp)), texts),
    ...documentItems(state.milestones, texts),
    ...endingItems(state.ending, texts),
  ];
}

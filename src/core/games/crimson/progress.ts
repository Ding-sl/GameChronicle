/**
 * Progress items of a Crimson Desert save: missions and quests the player completed, quests
 * under way, and what Kliff learned (people, places, creatures, objects). See
 * docs/crimson-desert.md#progress.
 */
import type { ProgressItem } from "../../types";
import type { SaveProgress } from "./saveFile";
import { TEXT, type GameTexts } from "./texts";

const STATE_COMPLETED = 5;
/** Knowledge entries that only teach the interface. */
const INTERFACE_KNOWLEDGE = /MainMenuView/i;
/** Long knowledge descriptions are cut here: the model needs who or what, not the lore. */
const MAX_DETAIL_CHARS = 280;

/** Game markup out: line breaks become spaces, key placeholders (`{Key:…}`) go. */
export function cleanText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function shorten(text: string): string {
  if (text.length <= MAX_DETAIL_CHARS) return text;
  const cut = text.slice(0, MAX_DETAIL_CHARS);
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

const byTime = <T>(time: (x: T) => number | undefined) => (a: T, b: T) => (time(a) ?? 0) - (time(b) ?? 0);

/**
 * Items in the order of the game's own clocks: missions and quests by completion, then
 * knowledge by the moment it was learned. Quests count only once one of their missions is
 * done, which leaves out the game's internal quests (completed when a new game starts) and
 * the world's quests the player has not touched.
 */
export function progressItems(save: SaveProgress, texts: GameTexts): ProgressItem[] {
  const questName = (key: number | undefined) =>
    key === undefined ? undefined : texts.texts("questinfo", key).get(TEXT.questName);
  const inQuest = (key: number | undefined) => {
    const name = questName(key);
    return name ? ` (quest «${name}»)` : "";
  };

  const done = save.missions.filter((m) => m.state === STATE_COMPLETED).sort(byTime((m) => m.completedTime));
  const questsWithDoneMission = new Set(done.map((m) => texts.questOfMission(m.key)));
  const events: { time: number; item: ProgressItem }[] = [];
  for (const mission of done) {
    const missionTexts = texts.texts("missioninfo", mission.key);
    const name = missionTexts.get(TEXT.missionName);
    if (!name) continue;
    const summary = missionTexts.get(TEXT.missionSummary);
    const quest = texts.questOfMission(mission.key);
    events.push({
      time: mission.completedTime ?? 0,
      item: summary
        ? { id: `mission:${mission.key}`, text: `Mission completed: «${name}»${inQuest(quest)}`, detail: cleanText(summary) }
        : { id: `mission:${mission.key}`, text: `Step completed: «${name}»${inQuest(quest)}` },
    });
  }
  const ongoing: ProgressItem[] = [];
  for (const quest of save.quests) {
    const name = questName(quest.key);
    if (!name || !questsWithDoneMission.has(quest.key)) continue;
    if (quest.state === STATE_COMPLETED) {
      events.push({ time: quest.completedTime ?? 0, item: { id: `quest:${quest.key}`, text: `Quest completed: «${name}»` } });
    } else {
      ongoing.push({ id: `quest-active:${quest.key}`, text: `Quest under way: «${name}»`, isOngoing: true });
    }
  }
  // A quest completes with its last mission: listed after it.
  events.sort((a, b) => a.time - b.time);

  const learned: ProgressItem[] = [];
  for (const entry of [...save.knowledge].sort(byTime((k) => k.learnedTime))) {
    if (INTERFACE_KNOWLEDGE.test(texts.internalName("knowledgeinfo", entry.key) ?? "")) continue;
    const knowledgeTexts = texts.texts("knowledgeinfo", entry.key);
    const name = knowledgeTexts.get(TEXT.knowledgeName);
    if (!name) continue;
    const description = knowledgeTexts.get(TEXT.knowledgeDescription);
    const detail = description ? shorten(cleanText(description)) : "";
    learned.push({ id: `knowledge:${entry.key}`, text: `Learned about: ${cleanText(name)}`, ...(detail ? { detail } : {}) });
  }
  return [...events.map((e) => e.item), ...ongoing, ...learned];
}

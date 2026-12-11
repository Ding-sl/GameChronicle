/**
 * Star Wars Galactic Racer's progress items and dialogue entries, from the profile save and
 * the game's texts. See docs/galactic-racer.md.
 */
import type { DialogueEntry, DialogueLine, ProgressItem } from "../../types";
import type { Profile } from "./saveFile";
import type { GameTexts } from "./texts";

export const PLAYER_CODE = "DarkEnigma";
export const HERO = "Shade";
const ROMAN = ["", "I", "II", "III", "IV", "V"];
/** Planet codes whose texts the game spells differently. */
const PLANET_TEXT_CODES: Record<string, string> = { Dalmatian: "Dalmation" };
/** `Unlock.Cam.Favours.MechanicA`: favour of a character, maybe a lettered set; upgrades are left out. */
const FAVOUR_UNLOCK = /^Unlock\.Cam\.Favours\.([A-Za-z]+?)([A-Z])?$/;
/** `MYST_106A_Rager_FavourSequence`: its texts are under `106A_…`. */
const MYSTERY_CODE = /^MYST_([0-9A-Z]+)_/;

export const characterName = (texts: GameTexts, code: string) => texts.text("CharacterText", `${code}_Name`);

function planetText(texts: GameTexts, planet: string, field: "Name" | "Desc"): string | undefined {
  return (
    texts.text("PlanetText", `${planet}_${field}`) ??
    (PLANET_TEXT_CODES[planet] ? texts.text("PlanetText", `${PLANET_TEXT_CODES[planet]}_${field}`) : undefined)
  );
}

const actName = (texts: GameTexts, act: number) => texts.text("CampaignText", `UIActName_Act${ROMAN[act] ?? act}`) ?? `Act ${act}`;

function actItems(profile: Profile, texts: GameTexts): ProgressItem[] {
  const items: ProgressItem[] = [];
  for (let act = 1; act < ROMAN.length; act++) {
    if (profile.unlocks.includes(`Unlock.Cam.Tour${act}Done`)) {
      const result = texts.text("EndOfTourText", `Result_Won_Act${act}`);
      items.push({
        id: `act-${act}-done`,
        text: `Act completed: ${actName(texts, act)}${result ? ` (${result})` : ""}`,
        detail: texts.text("CampaignText", `Logbook_Milestone_Act${act}`),
      });
    } else if (act === profile.currentAct) {
      items.push({ id: `act-${act}`, text: `Act under way: ${actName(texts, act)}`, isOngoing: true });
    }
  }
  return items;
}

function planetItems(profile: Profile, texts: GameTexts): ProgressItem[] {
  const described = new Set<string>();
  const items: ProgressItem[] = [];
  for (const { act, planet } of [...profile.planets].sort((a, b) => a.act - b.act)) {
    const name = planetText(texts, planet, "Name");
    if (!name) continue;
    const isFirstVisit = !described.has(planet);
    described.add(planet);
    items.push({
      id: `planet-${act}-${planet}`,
      text: `Raced on ${name} during ${actName(texts, act)}`,
      detail: isFirstVisit ? planetText(texts, planet, "Desc") : undefined,
    });
  }
  return items;
}

function favourItems(profile: Profile, texts: GameTexts): ProgressItem[] {
  const items: ProgressItem[] = [];
  for (const unlock of profile.unlocks) {
    const match = FAVOUR_UNLOCK.exec(unlock);
    if (!match) continue;
    const [, who, set = ""] = match;
    const name =
      texts.text("FavorText", `${who}Favour${set}_1_Name`) ?? texts.text("FavorText", `${who}Favour_1_Name`);
    if (!name) continue;
    const giver = characterName(texts, who);
    items.push({ id: `favour-${who}${set}`, text: giver ? `Favour granted by ${giver}: ${name}` : `Favour obtained: ${name}` });
  }
  return items;
}

function mysteryItems(profile: Profile, texts: GameTexts): ProgressItem[] {
  return profile.mysteries.flatMap((mystery) => {
    const code = MYSTERY_CODE.exec(mystery)?.[1];
    const brief = code && texts.text("MysteryInteractionText", `${code}_brief`);
    return brief ? [{ id: `mystery-${mystery}`, text: `Encounter completed: ${brief}` }] : [];
  });
}

function runItems(profile: Profile): ProgressItem[] {
  return [
    { id: `runs-finished-${profile.runsFinished}`, text: `Runs finished so far: ${profile.runsFinished}` },
    { id: `runs-failed-${profile.runsFailed}`, text: `Runs failed so far: ${profile.runsFailed}` },
  ];
}

export function progressItems(profile: Profile, texts: GameTexts): ProgressItem[] {
  return [
    ...actItems(profile, texts),
    ...planetItems(profile, texts),
    ...favourItems(profile, texts),
    ...mysteryItems(profile, texts),
    ...runItems(profile),
  ];
}

/**
 * One dialogue entry per conversation played, with its lines in script order. Shade's
 * lines come in several recorded variants; identical ones are merged by the transcript.
 * Conversations without lines in the game's texts are left out.
 */
export function dialogueEntries(conversations: string[], texts: GameTexts): DialogueEntry[] {
  const entries: DialogueEntry[] = [];
  conversations.forEach((id, index) => {
    const script = texts.conversation(id);
    if (script.length === 0) return;
    const npcs = [...new Set(script.filter((l) => l.speaker !== PLAYER_CODE).map((l) => l.speaker))];
    const nameOf = (code: string) => characterName(texts, code) ?? code;
    const lines: DialogueLine[] = script.map((line) => ({
      isPlayer: line.speaker === PLAYER_CODE,
      text: npcs.length > 1 && line.speaker !== PLAYER_CODE ? `${nameOf(line.speaker)}: ${line.text}` : line.text,
    }));
    lines[0].hint = id.replace(/^VO\.ML\./, "");
    entries.push({
      key: id,
      gameTime: index,
      gameDateLabel: "",
      speaker: npcs.length > 0 ? npcs.map(nameOf).join(" & ") : HERO,
      lines,
    });
  });
  return entries;
}

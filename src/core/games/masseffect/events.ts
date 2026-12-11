/**
 * What the player decided and who followed them: the story flags worth telling, out of the
 * thousands a save holds. Written for this app; the numbers are the game's own. See
 * docs/mass-effect.md.
 */
import { hasFlag, type GameNumber, type MassEffectSave } from "./saveFile";

export interface StoryEvent {
  id: string;
  /** For the model, in English. */
  text: string;
  isTrue(save: MassEffectSave): boolean;
}

/** One flag set. */
function flag(id: number, text: string): StoryEvent {
  return { id: `f${id}`, text, isTrue: ({ plot }) => hasFlag(plot, id) };
}

/** One flag set and another not. */
function flagWithout(id: number, without: number, text: string): StoryEvent {
  return { id: `f${id}-${without}`, text, isTrue: ({ plot }) => hasFlag(plot, id) && !hasFlag(plot, without) };
}

/** Two flags set. */
function flags(a: number, b: number, text: string): StoryEvent {
  return { id: `f${a}+${b}`, text, isTrue: ({ plot }) => hasFlag(plot, a) && hasFlag(plot, b) };
}

/** Mass Effect 2: how far a relationship went; 5 means a romance. */
const ROMANCE = 5;
function romance(counter: number, who: string, isFemaleShepard: boolean): StoryEvent {
  return {
    id: `i${counter}=${ROMANCE}`,
    text: `A romance has begun between Shepard and ${who}`,
    isTrue: ({ plot, isFemale }) => isFemale === isFemaleShepard && plot.ints.get(counter) === ROMANCE,
  };
}

const joined = (id: number, who: string) => flag(id, `${who} joined Shepard's squad`);
const loyal = (id: number, who: string) => flag(id, `${who} is now loyal to Shepard`);
const died = (id: number, who: string) => flag(id, `${who} died`);
const night = (id: number, who: string) => flag(id, `Shepard and ${who} spent the night together`);
const loves = (id: number, who: string) => flag(id, `Shepard and ${who} are in a romance`);

const ME1: StoryEvent[] = [
  joined(3939, "Kaidan Alenko"),
  joined(3940, "Ashley Williams"),
  joined(3941, "Garrus Vakarian"),
  joined(3942, "Urdnot Wrex"),
  flag(4281, "A romance is growing between Shepard and Ashley Williams"),
  flag(3960, "A romance is growing between Shepard and Kaidan Alenko"),
  flag(4169, "A romance is growing between Shepard and Liara T'Soni"),
  flag(4596, "Shepard gave Tali the geth data she needed for her Pilgrimage"),
  flag(5336, "Shepard recovered Wrex's family armor"),
  flag(4378, "Feros: Shepard talked Ethan Jeong into sparing the colony"),
  flag(4377, "Feros: Shepard forced Ethan Jeong to back down and spare the colony"),
  flag(2514, "Feros: too many colonists of Zhu's Hope were killed"),
  flag(3798, "Feros: Shepard killed the asari Shiala, freed from the Thorian"),
  flag(4133, "Feros: Shepard let the asari Shiala go, once freed from the Thorian"),
  flag(2687, "Noveria: Shepard gave the evidence against Anoleis to Lorik Qui'in"),
  flag(2690, "Noveria: Shepard gave the evidence against Anoleis to Gianna Parasini"),
  flag(2713, "Noveria: Shepard betrayed Gianna Parasini"),
  flag(2587, "Noveria: Shepard set the last rachni queen free"),
  flag(2588, "Noveria: Shepard killed the last rachni queen"),
  flag(3029, "Virmire: Shepard killed Wrex, who was turning against the squad over the genophage cure"),
  flag(3028, "Virmire: Ashley killed Wrex on Shepard's order"),
  flag(5543, "Virmire: Ashley killed Wrex without Shepard's order"),
  flag(3827, "Virmire: Shepard saved Ashley Williams and left Kaidan Alenko behind; Kaidan died"),
  flag(3828, "Virmire: Shepard saved Kaidan Alenko and left Ashley Williams behind; Ashley died"),
  flag(3001, "Battle of the Citadel: Shepard saved the Council, at the cost of many Alliance ships"),
  flag(3002, "Battle of the Citadel: Shepard let the Council die"),
  flag(5435, "Shepard put Captain Anderson forward as humanity's councilor"),
  flag(5434, "Shepard put Ambassador Udina forward as humanity's councilor"),
  flag(7317, "Asteroid X57: Shepard saved the hostages and let the terrorist Balak escape"),
  flag(7315, "Asteroid X57: Shepard killed the terrorist Balak, and the hostages died"),
  flag(4768, "Shepard punched the reporter Khalisah al-Jilani"),
];

const ME2: StoryEvent[] = [
  joined(33, "Miranda Lawson"),
  joined(34, "Jacob Taylor"),
  joined(44, "Zaeed Massani"),
  joined(37, "Kasumi Goto"),
  joined(41, "Mordin Solus"),
  joined(38, "Garrus Vakarian"),
  joined(35, "Jack"),
  joined(42, "Grunt"),
  joined(40, "Tali"),
  joined(39, "Thane Krios"),
  joined(43, "Samara"),
  joined(36, "Legion"),
  loyal(177, "Miranda"),
  loyal(178, "Jacob"),
  loyal(192, "Zaeed"),
  loyal(182, "Kasumi"),
  loyal(188, "Mordin"),
  loyal(183, "Garrus"),
  loyal(179, "Jack"),
  loyal(189, "Grunt"),
  loyal(186, "Tali"),
  loyal(185, "Thane"),
  loyal(191, "Samara"),
  loyal(180, "Legion"),
  died(195, "Miranda"),
  died(196, "Jacob"),
  died(206, "Zaeed"),
  died(199, "Kasumi"),
  died(203, "Mordin"),
  died(200, "Garrus"),
  died(197, "Jack"),
  died(204, "Grunt"),
  died(202, "Tali"),
  died(201, "Thane"),
  died(205, "Samara"),
  died(198, "Legion"),
  romance(266, "Miranda", false),
  romance(213, "Jack", false),
  romance(272, "Tali", false),
  romance(270, "Garrus", true),
  romance(267, "Jacob", true),
  romance(271, "Thane", true),
  night(5209, "Miranda"),
  night(5208, "Jack"),
  night(3926, "Tali"),
  night(5207, "Garrus"),
  night(3892, "Jacob"),
  night(5206, "Thane"),
  flag(6927, "Shepard and Liara took up their romance again"),
  flag(6924, "Shepard and Liara chose to remain friends"),
  flag(2169, "Shepard accepted to be a Spectre again"),
  flag(2168, "Shepard refused to be a Spectre again"),
  flag(2375, "Freedom's Progress: Shepard handed the quarian Veetor over to Cerberus"),
  flag(126, "Grunt's rite of passage: the thresher maw was killed"),
  flag(281, "Jack killed the other survivor of the Pragia facility"),
  flag(282, "Jack spared the other survivor of the Pragia facility"),
  flag(1577, "In the quarrel between Miranda and Jack, Shepard sided with Miranda"),
  flag(1578, "In the quarrel between Miranda and Jack, Shepard sided with Jack"),
  flag(1579, "Shepard settled the quarrel between Miranda and Jack without taking sides"),
  flag(360, "Jacob's father was left to the crew he had abused"),
  flag(361, "Jacob's father was arrested"),
  flag(362, "Jacob's father was left to take his own life"),
  flag(6637, "Kasumi destroyed Keiji's graybox"),
  flag(6638, "Kasumi kept Keiji's graybox"),
  flag(757, "Shepard destroyed the heretic geth"),
  flag(759, "Shepard rewrote the heretic geth"),
  flag(1583, "In the quarrel between Tali and Legion, Shepard sided with Legion"),
  flag(1584, "In the quarrel between Tali and Legion, Shepard sided with Tali"),
  flag(1585, "Shepard settled the quarrel between Tali and Legion without taking sides"),
  flag(2050, "Mordin killed his former student Maelon"),
  flag(2678, "Mordin spared his former student Maelon"),
  flag(2676, "Shepard kept Maelon's research on a genophage cure"),
  flag(2677, "Shepard had Maelon's research on a genophage cure destroyed"),
  flag(1664, "Shepard helped Morinth kill her mother Samara; Morinth took her place"),
  flag(3426, "Thane stopped his son Kolyat and spoke with him again"),
  flag(3313, "Thane could not stop his son Kolyat"),
  flag(2933, "Tali's trial: Shepard revealed her father's crimes"),
  flag(2934, "Tali's trial: Tali was exiled to protect her father's name"),
  flag(2935, "Tali's trial: Shepard won the admirals over; Tali was cleared"),
  flag(2936, "Tali's trial: Shepard shamed the admirals; Tali was cleared"),
  flag(6423, "Zorya: Shepard saved the workers of the refinery and Vido Santiago escaped"),
  flag(6561, "Overlord: Shepard freed David Archer"),
  flag(6562, "Overlord: Shepard left David Archer to Cerberus's experiments"),
  flag(7500, "Arrival: Shepard tried to warn the batarian colony before destroying the relay"),
  flag(1247, "Shepard kept the geth found in the derelict Reaper"),
  flag(1248, "Shepard handed the geth found in the derelict Reaper over to Cerberus"),
  flag(3351, "Suicide mission: the Normandy's crew came home alive"),
  flag(3349, "Suicide mission: the Normandy's crew died on the way back"),
  flag(1831, "Shepard destroyed the Collector base"),
  flag(1832, "Shepard kept the Collector base for Cerberus"),
];

/** Mass Effect 3 also holds Mass Effect 2's flags; this one says that Mordin died there. */
const MORDIN_DIED_IN_ME2 = 203;
const CURE_SABOTAGED_SALARIAN_KILLED = 19062;

const ME3: StoryEvent[] = [
  joined(17678, "Liara T'Soni"),
  joined(17694, "James Vega"),
  joined(17681, "Garrus Vakarian"),
  joined(17682, "EDI"),
  joined(17683, "Javik"),
  joined(17680, "Ashley Williams"),
  joined(17679, "Kaidan Alenko"),
  joined(17838, "Tali"),
  flag(21758, "Shepard and Liara's romance goes on"),
  loves(19722, "Liara"),
  loves(19724, "Ashley"),
  loves(19723, "Kaidan"),
  loves(19725, "Garrus"),
  loves(19726, "Tali"),
  loves(19835, "Samantha Traynor"),
  loves(19838, "Steve Cortez"),
  loves(19846, "Jack"),
  loves(21750, "Miranda"),
  loves(19283, "Thane"),
  flag(22595, "Eden Prime: Shepard helped the colony's resistance"),
  flag(21451, "Shepard saved the hanar homeworld from the Reapers' agent"),
  flag(21453, "Kasumi faked her death and joined the war effort"),
  flag(19710, "Grissom Academy: Shepard sent Jack's students to the front line"),
  flag(19711, "Grissom Academy: Shepard assigned Jack's students to support"),
  flag(17900, "Shepard saved the rachni queen"),
  flag(17901, "Shepard left the rachni queen to die"),
  flag(18846, "Shepard saved the artificial rachni queen"),
  flag(17902, "Shepard left the artificial rachni queen to die"),
  flag(18913, "Grunt died holding off the rachni"),
  flag(20646, "Grunt survived the rachni"),
  flag(18926, "Tuchanka: the genophage is cured"),
  flag(18927, "Tuchanka: the cure for the genophage was secretly sabotaged"),
  flagWithout(
    CURE_SABOTAGED_SALARIAN_KILLED,
    MORDIN_DIED_IN_ME2,
    "Tuchanka: Shepard shot Mordin to keep him from saving the cure; Mordin died",
  ),
  flags(
    CURE_SABOTAGED_SALARIAN_KILLED,
    MORDIN_DIED_IN_ME2,
    "Tuchanka: Shepard shot Padok Wiks to keep him from saving the cure; Padok Wiks died",
  ),
  flag(20494, "Tuchanka: the salarian scientist agreed to sabotage the cure and lived"),
  flag(20315, "The krogan female Eve survived"),
  flag(19060, "The krogan female Eve died"),
  flag(19769, "The Citadel: Urdnot's leader, who had found out about the sabotage, was killed"),
  flag(19186, "Cerberus coup: Kai Leng killed the salarian councilor"),
  flag(19188, "Cerberus coup: Thane saved the salarian councilor and was mortally wounded by Kai Leng"),
  flag(19189, "Cerberus coup: Kirrahe saved the salarian councilor and was killed by Kai Leng"),
  flag(19704, "Cerberus coup: Shepard shot Udina"),
  flag(18199, "Cerberus coup: Ashley was killed"),
  flag(18445, "Cerberus coup: Kaidan was killed"),
  died(18714, "Thane"),
  flag(20166, "Shepard encouraged EDI and Joker's relationship"),
  flag(19303, "Ardat-Yakshi monastery: Samara took her own life"),
  flag(19921, "Ardat-Yakshi monastery: Shepard kept Samara from taking her own life"),
  flag(17800, "Shepard punched Admiral Han'Gerrel"),
  flag(18184, "Rannoch: Shepard saved Admiral Koris"),
  flag(17787, "Rannoch: the geth were destroyed"),
  flag(17788, "Rannoch: the quarians were destroyed"),
  flag(17789, "Rannoch: Shepard brought peace between the geth and the quarians"),
  flag(23373, "Rannoch: Legion sacrificed itself for the geth"),
  flag(23642, "Despoina: Shepard spoke with the Leviathan"),
  flag(23482, "Omega was freed from Cerberus"),
  flag(21872, "Shepard gave Miranda access to the Alliance's resources"),
  flag(20278, "Miranda was killed by Kai Leng"),
  flag(20687, "Miranda survived Horizon"),
];

const EVENTS: Record<GameNumber, StoryEvent[]> = { 1: ME1, 2: ME2, 3: ME3 };

/** The events a save has recorded. */
export function storyEvents(save: MassEffectSave): StoryEvent[] {
  return EVENTS[save.game].filter((event) => event.isTrue(save));
}

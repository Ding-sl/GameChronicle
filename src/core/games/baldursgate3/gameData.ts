/**
 * What the game's archives say of the things a save names: characters, quests, places,
 * classes and conversations. See docs/baldurs-gate-3.md#game-files.
 */
import { joinPath, type Io } from "../../io";
import { scanXml } from "../xml";
import { parseLsf, type LsfNode } from "./lsf";
import { LarianPackage, partPath } from "./package";

const MAIN_ARCHIVES = ["Shared.pak", "Gustav.pak", "GustavX.pak"];
/** Updates come as archives of a higher priority. */
const PATCH_ARCHIVE = /^Patch.*\.pak$/i;
const ORIGINS = /^Public\/[^/]+\/Origins\/Origins\.lsx$/;
const CLASSES = /^Public\/[^/]+\/ClassDescriptions\/ClassDescriptions\.lsx$/;
const RULESETS = /^Public\/[^/]+\/Ruleset\/Rulesets\.lsx$/;
const QUESTS = /^Mods\/[^/]+\/Story\/Journal\/quest_prototypes\.lsx$/;
const OBJECTIVES = /^Mods\/[^/]+\/Story\/Journal\/objective_prototypes\.lsx$/;
const PLACES = /^Mods\/[^/]+\/Localization\/[^/]*\.lsf$/;
const CONVERSATIONS = /^Public\/[^/]+\/Content\/.*(?:Dialog|\[PAK\]_Recovered).*\.lsf$/;
/** Text id of a field left empty. */
const NO_TEXT = /s_HandleUnknown$/;

export interface QuestStep {
  textId?: string;
  /** Title of the quest once this step is reached, when it changes it. */
  titleId?: string;
}

export interface GameQuest {
  /** Others count things for the game, which the journal does not show. */
  isVisible: boolean;
  titleId?: string;
  steps: Map<string, QuestStep>;
}

/** Everything is given by the ids of its texts. */
export interface GameData {
  /** Text id of a character's name, by the template of the character: companions and hirelings. */
  nameByTemplate: Map<string, string>;
  /** The same by the origin's own name ("Laezel"). */
  nameByOrigin: Map<string, string>;
  quests: Map<string, GameQuest>;
  objectives: Map<string, string>;
  places: Map<string, string>;
  /** Classes and subclasses. */
  classes: Map<string, string>;
  /** By `difficultyKey`. */
  difficulties: Map<string, string>;
  /** Names of the conversations the game puts first: the great scenes of the story. */
  greatScenes: Set<string>;
}

/** "DifficultyMedium" in the saves, "DIFFICULTY_MEDIUM" in the archives. */
export const difficultyKey = (name: string) => name.replace(/_/g, "").toLowerCase();

/**
 * The updates among these files, the latest first. The others are parts of a big one, which has
 * the shorter name and says how many it has: "Patch8_1.pak" may be either.
 */
async function openUpdates(io: Io, dir: string, names: string[]): Promise<LarianPackage[]> {
  const parts = new Set<string>();
  const updates: { name: string; opened: LarianPackage }[] = [];
  for (const name of [...names].sort((a, b) => a.length - b.length)) {
    if (parts.has(name.toLowerCase())) continue;
    const opened = await LarianPackage.open(io, joinPath(dir, name));
    for (let part = 1; part < opened.partCount; part++) parts.add(partPath(name, part).toLowerCase());
    updates.push({ name, opened });
  }
  // Several updates may have the same priority: the last one, by its number, comes first.
  return updates.sort((a, b) => b.name.localeCompare(a.name, "en", { numeric: true })).map(({ opened }) => opened);
}

/** The archives that hold the data, seen as one. */
export class GameArchives {
  private constructor(private readonly packages: LarianPackage[]) {}

  static async open(io: Io, gameDir: string): Promise<GameArchives> {
    const dir = joinPath(gameDir, "Data");
    const patches = (await io.listDir(dir)).filter((e) => !e.isDir && PATCH_ARCHIVE.test(e.name)).map((e) => e.name);
    const updates = await openUpdates(io, dir, patches);
    const main = await Promise.all(MAIN_ARCHIVES.map((name) => LarianPackage.open(io, joinPath(dir, name))));
    return new GameArchives([...updates, ...main].sort((a, b) => b.priority - a.priority));
  }

  find(pattern: RegExp): string[] {
    return [...new Set(this.packages.flatMap((p) => p.names.filter((name) => pattern.test(name))))];
  }

  read(name: string): Promise<Uint8Array> {
    const holder = this.packages.find((p) => p.has(name));
    if (!holder) throw new Error(`Missing in the game's archives: ${name}`);
    return holder.read(name);
  }

  /** Every file of this name, which one at least must have. */
  async readAll(pattern: RegExp): Promise<Uint8Array[]> {
    const names = this.find(pattern);
    if (names.length === 0) throw new Error(`Missing in the game's archives: ${pattern.source}`);
    const files: Uint8Array[] = [];
    for (const name of names) files.push(await this.read(name));
    return files;
  }
}

/** Value of each attribute of a node; the id, for a text of the game. */
type LsxAttributes = Map<string, string>;

/** Calls `visit` for each node of an `.lsx` file, after the nodes inside it. */
export function readLsx(bytes: Uint8Array, visit: (node: string, attributes: LsxAttributes) => void): void {
  const open: { id: string; attributes: LsxAttributes }[] = [];
  scanXml(new TextDecoder().decode(bytes), {
    open(tag, attributes) {
      if (tag === "node") open.push({ id: attributes().id, attributes: new Map() });
      if (tag !== "attribute") return;
      const { id, value, handle } = attributes();
      const text = handle === undefined ? value : NO_TEXT.test(handle) ? undefined : handle;
      if (text) open[open.length - 1]?.attributes.set(id, text);
    },
    close(tag) {
      const node = tag === "node" && open.pop();
      if (node) visit(node.id, node.attributes);
    },
  });
}

/** Text ids by name: `node` elements with both attributes. */
function textIds(files: Uint8Array[], node: string, nameAttribute: string, textAttribute: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of files) {
    readLsx(file, (id, attributes) => {
      const name = attributes.get(nameAttribute);
      const text = attributes.get(textAttribute);
      if (id === node && name && text) found.set(name, text);
    });
  }
  return found;
}

function parseQuests(files: Uint8Array[]): Map<string, GameQuest> {
  const quests = new Map<string, GameQuest>();
  let steps: GameQuest["steps"] = new Map();
  for (const file of files) {
    readLsx(file, (node, attributes) => {
      if (node === "QuestStep") {
        steps.set(attributes.get("ID") ?? "", { textId: attributes.get("Description"), titleId: attributes.get("QuestTitleOverride") });
      }
      if (node !== "Quest") return;
      quests.set(attributes.get("QuestID") ?? "", {
        isVisible: attributes.get("QuestVisiblity")?.toLowerCase() === "true",
        titleId: attributes.get("QuestTitle"),
        steps,
      });
      steps = new Map();
    });
  }
  return quests;
}

function addPlaces(node: LsfNode, places: Map<string, string>): void {
  const key = node.text("UUID") ?? node.text("Key");
  const text = node.handle("Content");
  if (key && text) places.set(key, text);
  for (const child of node.children()) addPlaces(child, places);
}

function parsePlaces(files: Uint8Array[]): Map<string, string> {
  const places = new Map<string, string>();
  for (const file of files) if (file.length > 0) for (const root of parseLsf(file)) addPlaces(root, places);
  return places;
}

/**
 * The game gives a few conversations precedence on a screen shared by two players: they are the
 * turning points of the story.
 */
function parseGreatScenes(files: Uint8Array[]): Set<string> {
  const scenes = new Set<string>();
  for (const bank of files.flatMap(parseLsf).filter((root) => root.name === "DialogBank")) {
    for (const conversation of bank.children()) {
      const name = conversation.text("Name");
      if (name && (conversation.number("TimelineSplitScreenPriority") ?? 0) > 0) scenes.add(name);
    }
  }
  return scenes;
}

export async function readGameData(archives: GameArchives): Promise<GameData> {
  const origins = await archives.readAll(ORIGINS);
  const difficulties = textIds(await archives.readAll(RULESETS), "Ruleset", "Name", "DisplayName");
  return {
    nameByTemplate: textIds(origins, "Origin", "GlobalTemplate", "DisplayName"),
    nameByOrigin: textIds(origins, "Origin", "Name", "DisplayName"),
    quests: parseQuests(await archives.readAll(QUESTS)),
    objectives: textIds(await archives.readAll(OBJECTIVES), "Objective", "ObjectiveID", "Description"),
    places: parsePlaces(await archives.readAll(PLACES)),
    classes: textIds(await archives.readAll(CLASSES), "ClassDescription", "Name", "DisplayName"),
    difficulties: new Map([...difficulties].map(([name, text]) => [difficultyKey(name), text])),
    greatScenes: parseGreatScenes(await archives.readAll(CONVERSATIONS)),
  };
}

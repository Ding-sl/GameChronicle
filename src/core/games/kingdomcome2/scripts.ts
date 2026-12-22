/**
 * The game's quest scripts (`Scripts.pak`), whose tree of nodes is the one the saves
 * remember: a node's path leads to the dialogue with its lines, or to the objective with its
 * journal entries. Files are read as paths need them. See docs/kingdom-come-2.md#scripts.
 */
import type { NodePath } from "./saveFile";
import { childOf, descendants, parseXml, type XmlElement } from "./xml";
import type { ZipArchive } from "./zip";

const PROJECT_FILE = "Quests/Final/Barbora.xml";
const PROJECT_DIR = "Quests/Final/Barbora/";
/** Shared scripts used everywhere: arrests, baths, trade, rooms to rent. */
const GENERIC_DIRS = ["open_world/", "utils/"].map((dir) => PROJECT_DIR + dir);
/** Dialogues held with the player; the others are lines called out in passing. */
const CONVERSATION_TAGS = new Set(["FaderDialog", "ForcedDialog"]);

export interface ScriptLine {
  role: string;
  textId: string;
}

/** `none`: an entry that changes nothing to the state of the objective. */
export type LogKind = "none" | "started" | "updated" | "completed" | "canceled";

export interface ScriptLog {
  kind: LogKind;
  textId?: string;
}

export interface ScriptObjective {
  nameId: string;
  logs: Map<string, ScriptLog>;
}

export interface ScriptQuest {
  /** Name of the quest in the scripts and in the saves' lists of finished quests. */
  id: string;
  nameId: string;
}

interface ScriptDef {
  tag: string;
  name: string;
  file: string;
  definitionFiles: string[];
  /** Node name (lower case) -> name of its definition. */
  nodes: Map<string, { definition: string; namespace?: string }>;
  sequences: Map<string, ScriptLine[]>;
  objectives: Map<string, ScriptObjective>;
  questNameId?: string;
}

/** A definition and those it sits in, from the project down: names are looked up in them. */
interface Place {
  def: ScriptDef;
  scopes: ScriptDef[];
}

export interface Conversation {
  sequence(name: string): ScriptLine[] | undefined;
  quest?: ScriptQuest;
}

const LOG_KINDS: Record<string, LogKind> = {
  Started: "started",
  Updated: "updated",
  Completed: "completed",
  Canceled: "canceled",
};

/** Innermost sequences too: one leads to a decision, which holds others. */
function readSequences(dialog: XmlElement): Map<string, ScriptLine[]> {
  const sequences = new Map<string, ScriptLine[]>();
  for (const sequence of descendants(dialog, "Sequence")) {
    const responses = childOf(sequence, "Elements")?.children.filter((c) => c.tag === "Response") ?? [];
    const lines = responses.flatMap((response) => {
      const textId = childOf(response, "Text")?.attributes.StringName;
      return textId ? [{ role: response.attributes.Role ?? "", textId }] : [];
    });
    sequences.set(sequence.attributes.Name ?? "", lines);
  }
  return sequences;
}

function readObjective(objective: XmlElement): ScriptObjective {
  const logs = new Map<string, ScriptLog>();
  // `EnumLog` follows the objective's state, `Log` stands apart from it.
  for (const log of childOf(objective, "Logs")?.children ?? []) {
    logs.set(log.attributes.Name ?? "", {
      kind: LOG_KINDS[log.attributes.Type] ?? "none",
      textId: childOf(log, "Log")?.attributes.StringName,
    });
  }
  return { nameId: childOf(objective, "LocalizedName")?.attributes.StringName ?? "", logs };
}

function readDefinition(xml: string, file: string): ScriptDef {
  const element = childOf(parseXml(xml), "Skald")?.children[0];
  if (!element) throw new Error("Quest script without a definition");
  const dir = file.slice(0, file.lastIndexOf("/") + 1);
  const nodes: ScriptDef["nodes"] = new Map();
  for (const node of childOf(element, "Nodes")?.children ?? []) {
    const { Name: name, Namespace: namespace } = node.attributes;
    if (name) nodes.set(name.toLowerCase(), { definition: node.tag, namespace });
  }
  return {
    tag: element.tag,
    name: element.attributes.Name ?? "",
    file,
    definitionFiles: (childOf(element, "Definitions")?.children ?? []).flatMap((d) =>
      d.attributes.File ? [dir + d.attributes.File.replace(/\\/g, "/")] : [],
    ),
    nodes,
    sequences: CONVERSATION_TAGS.has(element.tag) ? readSequences(element) : new Map(),
    objectives: new Map(
      (childOf(element, "Objectives")?.children ?? []).map((o) => [o.attributes.Name ?? "", readObjective(o)]),
    ),
    questNameId: childOf(element, "QuestName")?.attributes.StringName,
  };
}

const baseName = (file: string) => file.slice(file.lastIndexOf("/") + 1).replace(/\.xml$/i, "");

export class QuestScripts {
  private readonly files = new Map<string, Promise<ScriptDef | null>>();
  private readonly places = new Map<NodePath, Promise<Place | null>>();

  constructor(private readonly archive: ZipArchive) {}

  /** The conversation at this path; null for lines called out in passing, generic scripts and unknown paths. */
  async conversation(path: NodePath): Promise<Conversation | null> {
    const place = await this.place(path);
    if (!place || !CONVERSATION_TAGS.has(place.def.tag)) return null;
    if (GENERIC_DIRS.some((dir) => place.def.file.startsWith(dir))) return null;
    return { sequence: (name) => place.def.sequences.get(name), quest: questOf(place.scopes) };
  }

  /** The objective at this path and its quest; null when unknown. */
  async objective(path: NodePath): Promise<{ objective: ScriptObjective; quest?: ScriptQuest } | null> {
    const cut = path.lastIndexOf("/");
    const parent = await this.place(path.slice(0, Math.max(0, cut)));
    const node = parent?.def.nodes.get(path.slice(cut + 1).toLowerCase());
    if (!parent || !node) return null;
    const scopes = node.namespace ? await this.enterNamespace(node.namespace, parent.scopes) : parent.scopes;
    for (const scope of [...(scopes ?? [])].reverse()) {
      const objective = scope.objectives.get(node.definition);
      if (objective) return { objective, quest: questOf(scopes ?? []) };
    }
    return null;
  }

  private place(path: NodePath): Promise<Place | null> {
    let place = this.places.get(path);
    if (!place) {
      place = this.findPlace(path);
      place.catch(() => this.places.delete(path));
      this.places.set(path, place);
    }
    return place;
  }

  private async findPlace(path: NodePath): Promise<Place | null> {
    if (path === "") {
      const project = await this.definition(PROJECT_FILE);
      if (!project) throw new Error("Quest scripts without their project file");
      return { def: project, scopes: [project] };
    }
    const cut = path.lastIndexOf("/");
    const parent = await this.place(path.slice(0, Math.max(0, cut)));
    const node = parent?.def.nodes.get(path.slice(cut + 1).toLowerCase());
    if (!parent || !node) return null;
    const scopes = node.namespace ? await this.enterNamespace(node.namespace, parent.scopes) : parent.scopes;
    const def = scopes && (await this.lookUp(node.definition, scopes));
    return def ? { def, scopes: [...scopes, def] } : null;
  }

  /** `a.b`: definition b of a, itself looked up from here. */
  private async enterNamespace(namespace: string, scopes: ScriptDef[]): Promise<ScriptDef[] | null> {
    let from = scopes;
    let entered = scopes;
    for (const name of namespace.split(".")) {
      const def = await this.lookUp(name, from);
      if (!def) return null;
      from = [def];
      entered = [...entered, def];
    }
    return entered;
  }

  /** From the innermost scope out; files named after the definition first, to read fewer. */
  private async lookUp(name: string, scopes: ScriptDef[]): Promise<ScriptDef | null> {
    const inner = [...scopes].reverse();
    let failure: unknown;
    for (const isNamedAfter of [true, false]) {
      for (const scope of inner) {
        for (const file of scope.definitionFiles) {
          if (isNamedAfter !== (baseName(file) === name)) continue;
          try {
            const def = await this.definition(file);
            if (def?.name === name) return def;
          } catch (error) {
            failure = error; // another file may hold it
          }
        }
      }
    }
    if (failure) throw failure;
    return null;
  }

  private definition(file: string): Promise<ScriptDef | null> {
    let def = this.files.get(file);
    if (!def) {
      def = this.archive.readText(file).then((xml) => (xml === null ? null : readDefinition(xml, file)));
      def.catch(() => this.files.delete(file));
      this.files.set(file, def);
    }
    return def;
  }
}

function questOf(scopes: ScriptDef[]): ScriptQuest | undefined {
  const quest = [...scopes].reverse().find((def) => def.questNameId);
  return quest?.questNameId ? { id: quest.name, nameId: quest.questNameId } : undefined;
}

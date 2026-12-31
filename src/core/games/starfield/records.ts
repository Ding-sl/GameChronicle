/**
 * What the game's records say of the forms a save names: who says a line, in which scene and
 * with what text, the texts of a quest, the names of places, characters and skills. See
 * docs/starfield.md#conversations.
 */
import { keyOf, type FormKey } from "../bethesda/forms";
import { zstring, type PluginRecord, type Subrecord } from "../bethesda/plugin";
import type { GameFiles, PluginFile, TextKind } from "./gameFiles";
import { addTo } from "./lists";

export interface Speaker {
  id: string;
  name: string | null;
  /** The game has one of them: a character, not one of its passers-by. */
  isCharacter: boolean;
}

/** A line of a scene. Those outside scenes are called out in passing: they are not kept. */
export interface SceneLine {
  scene: string;
  /** The scenes of a quest are named in the order of its story, more often than not. */
  sceneName: string;
  quest: string;
  /** Place in the scene: phase, action, pair of a choice and its reply, choice before reply. */
  order: [phase: number, action: number, pair: number, side: number];
  text: string;
  /** Absent for the player. */
  speaker?: Speaker;
}

/**
 * story: told and in the journal; activity: a pointer to something to do, whose own name is
 * the game's internal one; contract: a repeatable job; none: never in the journal.
 */
export type QuestKind = "story" | "activity" | "contract" | "none";

export interface QuestTexts {
  kind: QuestKind;
  name: string | null;
  /**
   * Journal entry of each stage; none for a stage with several, whose conditions are not read.
   * Stages that lead to the same entry share the first one's `id`.
   */
  stages: Record<number, { id: number; text: string }>;
  objectives: Record<number, string>;
  /** Id of each role, by its name in lower case: texts name them (`<Alias=Target>`). */
  aliases: Record<string, number>;
}

export interface FormName {
  name: string;
  /** The same in English, whatever the language: tells whether two forms are the same place. */
  english: string;
}

export interface Perk {
  kind: "skill" | "trait" | "background";
  name: string;
}

const u32 = ({ data }: Subrecord) => new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);
const u16 = ({ data }: Subrecord) => new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(0, true);
const first = (record: PluginRecord, type: string) => record.subrecords.find((s) => s.type === type);
const formIn = (record: PluginRecord, type: string) => {
  const field = record.subrecords.find((s) => s.type === type && s.data.length === 4);
  return field && u32(field);
};
const editorId = (record: PluginRecord) => zstring(first(record, "EDID")?.data ?? new Uint8Array());

/** The two parts of a form's key; the id stays in hexadecimal. */
export function splitKey(key: string): { plugin: string; id: string } {
  const at = key.lastIndexOf("|");
  return { plugin: key.slice(0, at), id: key.slice(at + 1) };
}

/** Role of an action played by the player, and of one whose line names its own speaker. */
const PLAYER_ROLE = -2;
const LINE_SPEAKER_ROLE = -4;
/** Subrecords of a scene's action that give a topic: said by the role, choice of the player, reply. */
const TOPIC_SIDES: Record<string, number> = { DATA: 0, ESCE: 1, ESCS: 2 };
const CHOICE = TOPIC_SIDES.ESCE;

interface TopicPlace {
  scene: string;
  sceneName: string;
  order: SceneLine["order"];
  role?: number;
}

interface Role {
  name: string;
  /** Unique character that fills it, or the character made for it. */
  npc?: number;
  /** Role of another quest it stands for. */
  external?: { quest?: number; role?: number };
}

const UNIQUE = 0x20;
/** A shared line may point to another one. */
const MAX_SHARED_DEPTH = 2;

/** Quest type keywords of Starfield.esm; companions' quests have none. */
const STORY_TYPES = new Set(["starfield.esm|475fa", "starfield.esm|475fd", "starfield.esm|47600"]);
const ACTIVITY_TYPE = "starfield.esm|475f8";
const CONTRACT_TYPE = "starfield.esm|1e2d30";
/** Names in brackets and tutorials are the game's own mechanisms. */
const isInternal = (name: string | null, id: string) => name?.startsWith("[") === true || /tutorial/i.test(id);

const PERK_KINDS: [RegExp, Perk["kind"]][] = [
  [/^Skill_/i, "skill"],
  [/^TRAIT_/i, "trait"],
  [/^Background/i, "background"],
];

export class GameRecords {
  private readonly scenes = new Map<PluginFile, Promise<Map<number, number[]>>>();
  private readonly topics = new Map<string, Promise<Map<string, TopicPlace>>>();
  private readonly roles = new Map<string, Promise<Map<number, Role>>>();

  constructor(private readonly files: GameFiles) {}

  private async find(group: string, form: FormKey): Promise<{ plugin: PluginFile; record: PluginRecord } | null> {
    const plugin = await this.files.plugin(form.plugin);
    const formId = plugin?.formIdOf(form);
    const record = plugin && formId !== undefined ? await plugin.record(group, formId) : null;
    return plugin && record ? { plugin, record } : null;
  }

  private readonly text = (plugin: PluginFile, record: PluginRecord, field: string, kind: TextKind) =>
    this.files.text(plugin, first(record, field)?.data, kind);

  async line(form: FormKey): Promise<SceneLine | null> {
    const plugin = await this.files.plugin(form.plugin);
    const formId = plugin?.formIdOf(form);
    if (!plugin || formId === undefined) return null;
    const place = (await plugin.group("QUST")).records.get(formId);
    const record = place && (await plugin.record("QUST", formId));
    if (!place || !record) return null;
    const questForm = plugin.keyOf(place.quest);
    const topic = keyOf(plugin.keyOf(place.topic));
    const inScene = (await this.topicPlaces(plugin, questForm)).get(topic);
    const text = inScene && (await this.lineText(plugin, record));
    if (!text) return null;
    const isPlayer = inScene.order[3] === CHOICE || inScene.role === PLAYER_ROLE;
    return {
      scene: inScene.scene,
      sceneName: inScene.sceneName,
      quest: keyOf(questForm),
      order: inScene.order,
      text,
      ...(isPlayer ? {} : { speaker: await this.speaker(plugin, record, questForm, inScene) }),
    };
  }

  private async lineText(plugin: PluginFile, record: PluginRecord, depth = 0): Promise<string | null> {
    const parts: string[] = [];
    for (const { type, data } of record.subrecords) {
      const part = type === "NAM1" ? await this.files.text(plugin, data, "ilstrings") : null;
      if (part) parts.push(part);
    }
    if (parts.length > 0) return parts.join(" ");
    const shared = formIn(record, "DNAM");
    if (!shared || depth === MAX_SHARED_DEPTH) return null;
    const found = await this.find("QUST", plugin.keyOf(shared));
    return found && this.lineText(found.plugin, found.record, depth + 1);
  }

  /** Scenes of each quest of a plugin, by the quest's form id there. */
  private scenesByQuest(plugin: PluginFile): Promise<Map<number, number[]>> {
    let scenes = this.scenes.get(plugin);
    if (!scenes) {
      scenes = plugin.group("QUST").then(({ records }) => {
        const byQuest = new Map<number, number[]>();
        for (const [formId, { type, quest }] of records) {
          if (type === "SCEN") addTo(byQuest, quest, formId);
        }
        return byQuest;
      });
      this.scenes.set(plugin, scenes);
    }
    return scenes;
  }

  /** Where each topic of a quest is said, in the scenes of the quest's plugin and of `plugin`. */
  private topicPlaces(plugin: PluginFile, quest: FormKey): Promise<Map<string, TopicPlace>> {
    const key = `${plugin.name}/${keyOf(quest)}`;
    let places = this.topics.get(key);
    if (!places) this.topics.set(key, (places = this.readTopicPlaces(plugin, quest)));
    return places;
  }

  private async readTopicPlaces(plugin: PluginFile, quest: FormKey): Promise<Map<string, TopicPlace>> {
    const places = new Map<string, TopicPlace>();
    for (const owner of new Set([plugin, await this.files.plugin(quest.plugin)])) {
      const questId = owner?.formIdOf(quest);
      if (!owner || questId === undefined) continue;
      const { records } = await owner.group("QUST");
      for (const sceneId of (await this.scenesByQuest(owner)).get(questId) ?? []) {
        const scene = await owner.record("QUST", sceneId);
        if (!scene) continue;
        const sceneKey = keyOf(owner.keyOf(sceneId));
        for (const { topic, order, role } of sceneTopics(scene, (id) => records.get(id)?.type === "DIAL")) {
          const topicKey = keyOf(owner.keyOf(topic));
          if (!places.has(topicKey)) places.set(topicKey, { scene: sceneKey, sceneName: editorId(scene), order, role });
        }
      }
    }
    return places;
  }

  private rolesOf(quest: FormKey): Promise<Map<number, Role>> {
    const key = keyOf(quest);
    let roles = this.roles.get(key);
    if (!roles) this.roles.set(key, (roles = this.find("QUST", quest).then((found) => (found ? questRoles(found.record) : new Map()))));
    return roles;
  }

  private async speaker(plugin: PluginFile, line: PluginRecord, quest: FormKey, { role }: TopicPlace): Promise<Speaker> {
    if (role === undefined || role === LINE_SPEAKER_ROLE) {
      const npc = formIn(line, "ANAM");
      return (npc && (await this.character(plugin.keyOf(npc)))) || { id: "unknown", name: null, isCharacter: false };
    }
    return this.roleSpeaker(quest, role);
  }

  private async roleSpeaker(quest: FormKey, roleId: number, isExternal = false): Promise<Speaker> {
    const unknown: Speaker = { id: `${keyOf(quest)}/${roleId}`, name: null, isCharacter: false };
    const role = (await this.rolesOf(quest)).get(roleId);
    const plugin = role && (await this.files.plugin(quest.plugin));
    if (!role || !plugin) return unknown;
    if (role.npc !== undefined) return (await this.character(plugin.keyOf(role.npc))) ?? { ...unknown, id: role.name };
    const { quest: otherQuest, role: otherRole } = role.external ?? {};
    if (otherQuest !== undefined && otherRole !== undefined && !isExternal) {
      return this.roleSpeaker(plugin.keyOf(otherQuest), otherRole, true);
    }
    return { ...unknown, id: role.name };
  }

  private async character(form: FormKey): Promise<Speaker | null> {
    const found = await this.find("NPC_", form);
    if (!found) return null;
    const { plugin, record } = found;
    const flags = first(record, "ACBS");
    const name = await this.text(plugin, record, "FULL", "strings");
    return { id: keyOf(form), name, isCharacter: name !== null && flags !== undefined && (u32(flags) & UNIQUE) !== 0 };
  }

  async quest(form: FormKey): Promise<QuestTexts | null> {
    const found = await this.find("QUST", form);
    if (!found) return null;
    const { plugin, record } = found;
    const name = await this.text(plugin, record, "FULL", "strings");
    const stages: QuestTexts["stages"] = {};
    const ids = new Map<string, number>();
    for (const [stage, field] of [...stageEntries(record)].sort(([a], [b]) => a - b)) {
      const text = await this.files.text(plugin, field, "dlstrings");
      const english = await this.files.text(plugin, field, "dlstrings", "en");
      if (!text || !english) continue;
      if (!ids.has(english)) ids.set(english, stage);
      stages[stage] = { id: ids.get(english) ?? stage, text };
    }
    const objectives: Record<number, string> = {};
    for (const [index, field] of objectiveTexts(record)) {
      const text = await this.files.text(plugin, field, "strings");
      if (text) objectives[index] = text;
    }
    const aliases = Object.fromEntries([...questRoles(record)].map(([id, role]) => [role.name.toLowerCase(), id]));
    const type = formIn(record, "QTYP");
    const kind = questKind(name, editorId(record), type === undefined ? null : keyOf(plugin.keyOf(type)), Object.keys(objectives).length > 0);
    return { kind, name, stages, objectives, aliases };
  }

  /** Name of a place or of a character. */
  async name(form: FormKey): Promise<FormName | null> {
    const found = (await this.find("LCTN", form)) ?? (await this.find("NPC_", form));
    if (!found) return null;
    const field = first(found.record, "FULL")?.data;
    const name = await this.files.text(found.plugin, field, "strings");
    const english = await this.files.text(found.plugin, field, "strings", "en");
    return name && english ? { name, english } : null;
  }

  async perk(form: FormKey): Promise<Perk | null> {
    const found = await this.find("PERK", form);
    const kind = found && PERK_KINDS.find(([pattern]) => pattern.test(editorId(found.record)))?.[1];
    const name = found && kind && (await this.text(found.plugin, found.record, "FULL", "strings"));
    return kind && name ? { kind, name } : null;
  }
}

function questKind(name: string | null, id: string, type: string | null, hasObjectives: boolean): QuestKind {
  if (isInternal(name, id)) return "none";
  if (type === ACTIVITY_TYPE) return "activity";
  if (!name) return "none";
  if (type === CONTRACT_TYPE) return "contract";
  return (type === null ? hasObjectives : STORY_TYPES.has(type)) ? "story" : "none";
}

interface SceneTopic {
  topic: number;
  order: SceneLine["order"];
  role?: number;
}

/** The topics of a scene, action after action; the same fields before its first action are something else. */
function sceneTopics(scene: PluginRecord, isTopic: (formId: number) => boolean): SceneTopic[] {
  const topics: SceneTopic[] = [];
  let action = 0;
  let phase = 0;
  let role: number | undefined;
  let counts: number[] = [];
  for (const field of scene.subrecords) {
    if (field.type === "ANAM" && field.data.length === 2) {
      action++;
      phase = 0;
      role = undefined;
      counts = [0, 0, 0];
    }
    if (action === 0 || field.data.length !== 4) continue;
    const side = TOPIC_SIDES[field.type];
    if (field.type === "ALID") role = u32(field) | 0;
    else if (field.type === "SNAM") phase = u32(field);
    // The n-th choice of an action goes with its n-th reply.
    else if (side !== undefined) {
      const pair = counts[side]++;
      if (isTopic(u32(field))) topics.push({ topic: u32(field), order: [phase, action, pair, side], role });
    }
  }
  return topics;
}

const ROLE_STARTS = new Set(["ALST", "ALLS", "ALCS"]);

function questRoles(quest: PluginRecord): Map<number, Role> {
  const roles = new Map<number, Role>();
  let role: Role | null = null;
  for (const field of quest.subrecords) {
    if (ROLE_STARTS.has(field.type)) roles.set(u32(field), (role = { name: "" }));
    else if (field.type === "ALED") role = null;
    else if (!role) continue;
    else if (field.type === "ALID") role.name = zstring(field.data);
    else if (field.type === "ALUA" || field.type === "ALCO") role.npc ??= u32(field);
    else if (field.type === "ALEQ") role.external = { ...role.external, quest: u32(field) };
    else if (field.type === "ALEA") role.external = { ...role.external, role: u32(field) };
  }
  return roles;
}

/** The journal entry of each stage that has one and only one, whatever the course of the quest. */
function stageEntries(quest: PluginRecord): Map<number, Uint8Array> {
  const stages = new Map<number, { texts: Uint8Array[]; isConditional: boolean }>();
  let stage: { texts: Uint8Array[]; isConditional: boolean } | null = null;
  for (const field of quest.subrecords) {
    if (field.type === "INDX") stages.set(u16(field), (stage = { texts: [], isConditional: false }));
    else if (field.type === "QOBJ") break; // the objectives come after the stages
    else if (field.type === "CNAM") stage?.texts.push(field.data);
    else if (field.type === "CTDA" && stage) stage.isConditional = true;
  }
  return new Map([...stages].flatMap(([index, s]) => (s.texts.length === 1 && !s.isConditional ? [[index, s.texts[0]]] : [])));
}

function objectiveTexts(quest: PluginRecord): Map<number, Uint8Array> {
  const objectives = new Map<number, Uint8Array>();
  let index: number | null = null;
  for (const field of quest.subrecords) {
    if (field.type === "QOBJ") index = u16(field);
    else if (field.type === "NNAM" && index !== null) objectives.set(index, field.data);
  }
  return objectives;
}

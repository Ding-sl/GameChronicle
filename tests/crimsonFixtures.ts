/** Builders for fictional Crimson Desert files: PARC blobs, encrypted saves, string tables. */
import { chacha20, decryptByName } from "../src/core/games/crimson/crypto";
import { lz4Literals, text, u16, u32 } from "./skyrimFixtures";

/** Field: name, kind, scalar size (see ParcField). */
type FieldSpec = [string, number, number];

/** The part of the game's schema the module reads, with the same kinds and sizes. */
export const SCHEMA: [string, FieldSpec[]][] = [
  ["LobbySaveData", [["_slotSaveData", 4, 8], ["_gameSaveVersion", 0, 4]]],
  ["SlotSaveData", [["_characterKey", 0, 4], ["_generatedTime", 0, 8], ["_customDisplayName", 1, 1]]],
  ["QuestSaveData", [["_missionStateList", 6, 0], ["_questStateList", 6, 0], ["_questGaugeStateList", 6, 0]]],
  ["MissionStateData", [["_key", 0, 4], ["_state", 2, 1], ["_branchedTime", 0, 8], ["_completedTime", 0, 8], ["_usedTagList", 3, 4]]],
  ["QuestStateData", [["_questKey", 0, 4], ["_branchedTime", 0, 8], ["_completedTime", 0, 8], ["_state", 2, 1]]],
  ["KnowledgeSaveData", [["_list", 6, 0]]],
  ["KnowledgeElementSaveData", [["_key", 0, 4], ["_learnedFieldTime", 0, 8]]],
  ["TransformSaveData", [["_lastfieldInfoKey", 0, 4], ["_fieldSaveDataList", 6, 0]]],
  ["TransformFieldSaveData", [["_fieldInfoKey", 0, 4], ["_fieldTimeRaw", 0, 8]]],
];

export type Value = number | number[] | Uint8Array | Obj | Obj[];
export interface Obj {
  type: string;
  values: Record<string, Value>;
}

const typeIndex = (name: string) => SCHEMA.findIndex(([n]) => n === name);
const fieldsOf = (name: string) => SCHEMA[typeIndex(name)][1];

function uint(value: number, size: number): number[] {
  const out: number[] = [];
  let v = value;
  for (let i = 0; i < size; i++) {
    out.push(v % 256);
    v = Math.floor(v / 256);
  }
  return out;
}

const lenString = (s: string) => [...u32(text(s).length), ...text(s)];

function maskOf(type: string, values: Record<string, Value>): number[] {
  const fields = fieldsOf(type);
  const mask = new Array(Math.max(1, Math.ceil(fields.length / 8))).fill(0);
  fields.forEach(([name], i) => {
    if (values[name] !== undefined) mask[i >> 3] |= 1 << (i & 7);
  });
  return mask;
}

/** Fields of an object starting at absolute position `pos`. */
function encodeFields(obj: Obj, pos: number): number[] {
  const out: number[] = [];
  for (const [name, kind, size] of fieldsOf(obj.type)) {
    const value = obj.values[name];
    if (value === undefined) {
      if (kind === 3 || kind === 6) out.push(1);
      continue;
    }
    if (kind === 0 || kind === 2) out.push(...uint(value as number, size));
    else if (kind === 1) out.push(...u32((value as Uint8Array).length), ...(value as Uint8Array));
    else if (kind === 3) out.push(0, ...u32((value as number[]).length), ...(value as number[]).flatMap((v) => uint(v, size)));
    else if (kind === 4) out.push(...encodeInline(value as Obj, pos + out.length));
    else {
      out.push(0, ...u32((value as Obj[]).length), ...new Array(13).fill(0));
      for (const item of value as Obj[]) out.push(...encodeInline(item, pos + out.length));
    }
  }
  return out;
}

/** An object inside another: header, then payload ending with its size. */
function encodeInline(obj: Obj, pos: number): number[] {
  const mask = maskOf(obj.type, obj.values);
  const header = [...u16(mask.length), ...mask, ...u16(typeIndex(obj.type)), 0, ...u32(0xffffffff), ...u32(0xffffffff)];
  const payloadAt = pos + header.length + 4;
  const payload = [...u32(0), ...encodeFields(obj, payloadAt + 4)];
  return [...header, ...u32(payloadAt), ...payload, ...u32(payload.length)];
}

/** A PARC blob holding these top-level objects. */
export function parcBlob(objects: Obj[]): Uint8Array {
  const schema: number[] = [];
  SCHEMA.forEach(([name, fields]) => {
    schema.push(...lenString(name), ...u16(fields.length));
    for (const [field, kind, size] of fields) schema.push(...lenString(field), ...lenString("T"), ...u16(kind), ...u16(size), ...u32(0));
  });
  // The first type name sits before the count of its fields, like the others.
  const head = [0xff, 0xff, 0x04, 0x00, ...new Array(10).fill(0), ...u16(15), ...u16(0), ...u16(SCHEMA.length)];
  const tocAt = head.length + schema.length;
  let pos = tocAt + 12 + objects.length * 20;
  const toc: number[] = [];
  const data: number[] = [];
  for (const obj of objects) {
    const mask = maskOf(obj.type, obj.values);
    const start = [...u16(mask.length), ...mask, ...u32(0)];
    const body = [...start, ...encodeFields(obj, pos + start.length)];
    toc.push(...u32(typeIndex(obj.type)), ...u32(0xffffffff), ...u32(0xffffffff), ...u32(pos), ...u32(body.length));
    data.push(...body);
    pos += body.length;
  }
  return Uint8Array.from([...head, ...schema, ...u32(0), ...u32(objects.length), ...u32(0), ...toc, ...data]);
}

const SAVE_KEY_V2 = "9a4beb127f9e748b148d6690c25cc9379a315bd56c28af6319fd559f1152ac00";
const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));

/** A `.save` container around a PARC blob. */
export function saveContainer(blob: Uint8Array): Uint8Array {
  const compressed = Uint8Array.from(lz4Literals([...blob]));
  const nonce = Uint8Array.from({ length: 16 }, (_, i) => i * 7 + 3);
  const payload = chacha20(hexBytes(SAVE_KEY_V2), nonce, compressed);
  const header = new Uint8Array(0x80);
  header.set(text("SAVE"));
  header.set(u16(2), 4);
  header.set(u16(0x80), 6);
  header.set(u32(blob.length), 0x12);
  header.set(u32(payload.length), 0x16);
  header.set(nonce, 0x1a);
  return Uint8Array.from([...header, ...payload]);
}

export function lobbyFile(localSeconds: number): Uint8Array {
  return saveContainer(
    parcBlob([
      {
        type: "LobbySaveData",
        values: { _slotSaveData: { type: "SlotSaveData", values: { _characterKey: 1, _generatedTime: localSeconds } }, _gameSaveVersion: 1 },
      },
    ]),
  );
}

export interface SaveSpec {
  missions?: { key: number; state: number; branched?: number; completed?: number }[];
  quests?: { key: number; state: number; branched?: number; completed?: number }[];
  knowledge?: { key: number; learned: number }[];
  fieldTimeMs?: number;
}

export function saveFile(spec: SaveSpec): Uint8Array {
  const times = (branched?: number, completed?: number) => ({
    ...(branched !== undefined ? { _branchedTime: branched } : {}),
    ...(completed !== undefined ? { _completedTime: completed } : {}),
  });
  return saveContainer(
    parcBlob([
      {
        type: "QuestSaveData",
        values: {
          _missionStateList: (spec.missions ?? []).map((m) => ({
            type: "MissionStateData",
            values: { _key: m.key, _state: m.state, ...times(m.branched, m.completed), _usedTagList: [7, 8] },
          })),
          _questStateList: (spec.quests ?? []).map((q) => ({
            type: "QuestStateData",
            values: { _questKey: q.key, _state: q.state, ...times(q.branched, q.completed) },
          })),
        },
      },
      {
        type: "KnowledgeSaveData",
        values: {
          _list: (spec.knowledge ?? []).map((k) => ({
            type: "KnowledgeElementSaveData",
            values: { _key: k.key, _learnedFieldTime: k.learned },
          })),
        },
      },
      {
        type: "TransformSaveData",
        values: {
          _lastfieldInfoKey: 1,
          _fieldSaveDataList: [{ type: "TransformFieldSaveData", values: { _fieldInfoKey: 1, _fieldTimeRaw: spec.fieldTimeMs ?? 0 } }],
        },
      },
    ]),
  );
}

/** A `.paloc` string table, encrypted by its name like the game's. */
export function palocFile(fileName: string, entries: [string, string][]): Uint8Array {
  const body = entries.flatMap(([key, value]) => [...new Array(8).fill(0), ...lenString(key), ...lenString(value)]);
  const packed = lz4Literals(body);
  const header = new Uint8Array(0x200);
  header.set(text("paloc"));
  header.set(u32(packed.length), 9);
  header.set(u32(body.length), 13);
  return decryptByName(Uint8Array.from([...header, ...packed]), fileName);
}

/** The 64-bit key of a text: record hash in the high half, text code in the low half. */
export const textKey = (hash: number, code: number) => ((BigInt(hash) << 32n) | BigInt(code)).toString();

/** A static-info table: its header (count on 2 or 4 bytes) and its body. */
export function staticTable(records: { key: number; name: string; data: number[] }[], countSize: 2 | 4 = 2) {
  const header = countSize === 2 ? u16(records.length) : u32(records.length);
  const body: number[] = [];
  for (const { key, name, data } of records) {
    header.push(...u32(key), ...lenString(name), ...u32(body.length), ...u32(data.length));
    body.push(...data);
  }
  return { header: Uint8Array.from(header), body: Uint8Array.from(body) };
}

/** An archive folder (`0.pamt` and `0.paz`) holding these files, stored uncompressed. */
export function archiveFolder(dir: string, files: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const tree: Record<"folders" | "names", number[]> = { folders: [], names: [] };
  const node = (nodes: number[], name: string) => {
    const at = nodes.length;
    nodes.push(...u32(0xffffffff), name.length, ...text(name));
    return at;
  };
  const folderRecords: number[] = [];
  const fileRecords: number[] = [];
  const paz: number[] = [];
  Object.entries(files).forEach(([path, data], i) => {
    const cut = path.lastIndexOf("/");
    folderRecords.push(...u32(0), ...u32(node(tree.folders, path.slice(0, cut))), ...u32(i), ...u32(1));
    const name = node(tree.names, path.slice(cut + 1));
    fileRecords.push(...u32(name), ...u32(paz.length), ...u32(data.length), ...u32(data.length), ...u32(0));
    for (const byte of data) paz.push(byte);
  });
  const count = u32(Object.keys(files).length);
  const pamt = [
    ...u32(0), ...u32(1), ...new Array(16).fill(0),
    ...u32(tree.folders.length), ...tree.folders,
    ...u32(tree.names.length), ...tree.names,
    ...count, ...folderRecords,
    ...count, ...fileRecords,
  ];
  return { [`${dir}\\0.pamt`]: Uint8Array.from(pamt), [`${dir}\\0.paz`]: Uint8Array.from(paz) };
}

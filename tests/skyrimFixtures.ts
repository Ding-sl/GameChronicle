/** Byte builders for Skyrim files, and an in-memory Io. Fictional fixtures only. */
import { deflateSync } from "node:zlib";
import type { Io } from "../src/core/io";

export const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
export const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
export const text = (s: string) => [...new TextEncoder().encode(s)];
export const zstr = (s: string) => [...text(s), 0];
export const wstr = (s: string) => [...u16(text(s).length), ...text(s)];
export const sub = (type: string, data: number[]) => [...text(type), ...u16(data.length), ...data];

export const FLAG_LOCALIZED = 0x80;
const FLAG_COMPRESSED = 0x40000;

export function record(type: string, formId: number, data: number[], flags = 0): number[] {
  return [...text(type), ...u32(data.length), ...u32(flags), ...u32(formId), ...Array(8).fill(0), ...data];
}

export function compressed(type: string, formId: number, data: number[]): number[] {
  return record(type, formId, [...u32(data.length), ...deflateSync(Uint8Array.from(data))], FLAG_COMPRESSED);
}

function group(label: string, content: number[]): number[] {
  return [...text("GRUP"), ...u32(24 + content.length), ...text(label), ...Array(12).fill(0), ...content];
}

export function plugin(masters: string[], flags: number, records: number[]): Uint8Array {
  const header = record(
    "TES4",
    0,
    [...sub("HEDR", Array(12).fill(0)), ...masters.flatMap((m) => [...sub("MAST", zstr(m)), ...sub("DATA", Array(8).fill(0))])],
    flags,
  );
  return Uint8Array.from([...header, ...group("NPC_", records)]);
}

export function stringsFile(entries: [number, string][]): Uint8Array {
  const directory: number[] = [];
  const data: number[] = [];
  for (const [id, s] of entries) {
    directory.push(...u32(id), ...u32(data.length));
    data.push(...zstr(s));
  }
  return Uint8Array.from([...u32(entries.length), ...u32(data.length), ...directory, ...data]);
}

/** BSA 105 with one folder and one uncompressed file. */
export function bsa(folder: string, file: string, content: Uint8Array): Uint8Array {
  const flags = 0x1 | 0x2; // folder and file names
  const directorySize = 36 + 24 + 1 + folder.length + 1 + 16 + file.length + 1;
  return Uint8Array.from([
    ...text("BSA"), 0, ...u32(105), ...u32(36), ...u32(flags), ...u32(1), ...u32(1),
    ...u32(folder.length + 1), ...u32(file.length + 1), ...u16(0), ...u16(0),
    ...Array(8).fill(0), ...u32(1), ...u32(0), ...Array(8).fill(0),
    folder.length + 1, ...zstr(folder),
    ...Array(8).fill(0), ...u32(content.length), ...u32(directorySize),
    ...zstr(file),
    ...content,
  ]);
}

/** LZ4 block holding only literals. */
export function lz4Literals(data: number[]): number[] {
  if (data.length < 15) return [data.length << 4, ...data];
  const out = [0xf0];
  let rest = data.length - 15;
  for (; rest >= 255; rest -= 255) out.push(255);
  return [...out, rest, ...data];
}

/** Change form: RefID, flags, type, version, u8 lengths (u16 when compressed), data. */
export function changeForm(refId: number, type: number, changeFlags: number, data: number[], isCompressed = false): number[] {
  const ref = [(refId >> 16) & 0xff, (refId >> 8) & 0xff, refId & 0xff];
  if (!isCompressed) return [...ref, ...u32(changeFlags), type, 78, data.length, 0, ...data];
  const packed = [...deflateSync(Uint8Array.from(data))];
  return [...ref, ...u32(changeFlags), type | 0x40, 78, ...u16(packed.length), ...u16(data.length), ...packed];
}

export interface SaveOptions {
  plugins: string[];
  light?: string[];
  formIds?: number[];
  changeForms?: number[][];
  useLz4?: boolean;
  /** "hhh.mm.ss" */
  playtime?: string;
}

export function save({ plugins, light = [], formIds = [], changeForms = [], useLz4 = false, playtime = "001.02.03" }: SaveOptions): Uint8Array {
  const header = [
    ...u32(12), ...u32(1), ...wstr("Brynja"), ...u32(3), ...wstr("Valbois"), ...wstr(playtime),
    ...wstr("NordRace"), ...u16(1), ...Array(16).fill(0), ...u32(1), ...u32(1), ...u16(useLz4 ? 2 : 0),
  ];
  const prefix = 13 + 4 + header.length + 4; // magic, header size, header, 1x1 screenshot
  const lists = [78, ...u32(0), plugins.length, ...plugins.flatMap(wstr), ...u16(light.length), ...light.flatMap(wstr)];
  const countAt = lists.length + 40; // after the file location table
  const formTable = [...u32(formIds.length), ...formIds.flatMap(u32), ...u32(0)]; // + empty visited worldspaces
  const changeAt = countAt + formTable.length;
  const locationTable = [
    prefix + countAt, prefix + changeAt, 0, 0, prefix + changeAt, 0, 0, 0, 0, changeForms.length,
  ].flatMap(u32);
  const body = [...lists, ...locationTable, ...formTable, ...changeForms.flat(), 0xaa];
  const payload = useLz4 ? [...u32(body.length), ...u32(lz4Literals(body).length), ...lz4Literals(body)] : body;
  return Uint8Array.from([...text("TESV_SAVEGAME"), ...u32(header.length), ...header, 0, 0, 0, 0, ...payload]);
}

/** In-memory Io over a set of files; folders exist when a file lives under them. */
export function filesIo(files: Record<string, Uint8Array | string>): Io & { files: Map<string, Uint8Array> } {
  const store = new Map<string, Uint8Array>();
  const set = (path: string, data: Uint8Array | string) =>
    store.set(path, typeof data === "string" ? new TextEncoder().encode(data) : data);
  for (const [path, data] of Object.entries(files)) set(path, data);
  const find = (path: string) => [...store.entries()].find(([p]) => p.toLowerCase() === path.toLowerCase())?.[1];
  const under = (dir: string) => [...store.keys()].filter((p) => p.toLowerCase().startsWith(`${dir.toLowerCase()}\\`));
  const io: Io & { files: Map<string, Uint8Array> } = {
    files: store,
    homeDir: "H:",
    dataDir: "A:",
    async listDir(dir) {
      const names = new Map<string, boolean>();
      for (const p of under(dir)) {
        const parts = p.slice(dir.length + 1).split("\\");
        names.set(parts[0], parts.length > 1);
      }
      return [...names].map(([name, isDir]) => ({ name, isDir, size: find(`${dir}\\${name}`)?.length ?? 0, mtimeMs: 0 }));
    },
    async readBytes(path, maxBytes, offset = 0) {
      const data = find(path);
      if (!data) throw new Error(`missing ${path}`);
      return data.subarray(offset, maxBytes === undefined ? undefined : offset + maxBytes);
    },
    readText: async (path) => {
      const data = find(path);
      return data ? new TextDecoder().decode(data) : null;
    },
    writeText: async (path, t) => void set(path, t),
    async copyFile(src, dst, seen) {
      const at = src.lastIndexOf("\\");
      const entry = (await io.listDir(src.slice(0, at))).find((e) => e.name.toLowerCase() === src.slice(at + 1).toLowerCase());
      if (entry?.size !== seen.size || entry.mtimeMs !== seen.mtimeMs) return false;
      set(dst, find(src)!);
      return true;
    },
    exists: async (path) => find(path) !== undefined || under(path).length > 0,
    // The names of the copies are tested where they are known (src-tauri/src/copies.rs).
    removableCopies: async (paths) => paths,
    runClaude: async () => null,
  };
  return io;
}

/** Another program holds this file until the function returned is called. */
export function hold(io: Io, held: string): () => void {
  const { readBytes } = io;
  io.readBytes = async (path, ...range) => {
    if (path === held) throw new Error("locked");
    return readBytes(path, ...range);
  };
  return () => void (io.readBytes = readBytes);
}

/** The game writes over the file whose path ends with `name`, just as its next copy is made. */
export function replaceAsCopied(io: Io & { files: Map<string, Uint8Array> }, name: string): void {
  const { copyFile } = io;
  io.copyFile = async (src, dst, seen) => {
    if (src.endsWith(name)) {
      io.files.set(src, Uint8Array.from([...io.files.get(src)!, 0]));
      io.copyFile = copyFile;
    }
    return copyFile(src, dst, seen);
  };
}

/**
 * Reader for "Dialogue History" (powerofthree, Nexus 114238): one JSON file per save in
 * Saves\DialogueHistory, cumulative for the save's branch.
 * Entry: { time: 20107181200 (era-year 201, month index 07, day 18, 12:00),
 *          id: [speaker RefID, 3 bytes], speaker?: string, loc: [place RefID],
 *          lines: [{ line, wav }] }  — player lines have an empty wav.
 */
import type { DialogueEntry, DialogueLine } from "../../types";
import { decodeText } from "../bethesda/strings";

interface RawLine {
  line: string;
  wav?: string;
}

interface RawEntry {
  time: number;
  id?: number[];
  speaker?: string;
  loc?: number[];
  lines?: RawLine[];
}

/** English month names: the label only goes to the prompt, which is in English. */
const MONTHS = [
  "Morning Star", "Sun's Dawn", "First Seed", "Rain's Hand", "Second Seed", "Midyear",
  "Sun's Height", "Last Seed", "Hearthfire", "Frostfall", "Sun's Dusk", "Evening Star",
];

export function gameDateLabel(time: number): string {
  const s = String(time).padStart(11, "0");
  const year = Number(s.slice(0, 3));
  const month = MONTHS[Number(s.slice(3, 5))] ?? `month ${s.slice(3, 5)}`;
  const day = Number(s.slice(5, 7));
  return `${day} ${month} 4E ${year}, ${s.slice(7, 9)}:${s.slice(9, 11)}`;
}

/** "Sound\Voice\Skyrim.esm\MaleNord\MQ102B__00012345_1.wav" -> "MaleNord · MQ102B". */
export function voiceHint(wav: string): string | undefined {
  const parts = wav.split(/[\\/]/);
  if (parts.length < 2) return undefined;
  const voiceType = parts[parts.length - 2];
  const topic = parts[parts.length - 1].split("_")[0];
  return topic ? `${voiceType} · ${topic}` : voiceType;
}

function toLine(raw: RawLine): DialogueLine {
  const wav = raw.wav ?? "";
  return wav
    ? { text: raw.line, isPlayer: false, hint: voiceHint(wav) }
    : { text: raw.line, isPlayer: true };
}

/** Save RefID bytes -> "42BF9E" (resolved to names by names.ts). */
function refId(id: number[] | undefined): string | undefined {
  if (!id || id.length === 0) return undefined;
  return id.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join("");
}

export function parseDialogueHistory(bytes: Uint8Array): DialogueEntry[] {
  const raw: unknown = JSON.parse(decodeText(bytes));
  if (!Array.isArray(raw)) throw new Error("Dialogue history: a list is expected");
  return (raw as RawEntry[])
    .filter((e) => typeof e.time === "number")
    .map((e) => {
      const lines = (e.lines ?? []).map(toLine);
      const id = refId(e.id);
      return {
        key: `${e.time}|${id ?? ""}|${lines.map((l) => l.text).join("|")}`,
        gameTime: e.time,
        gameDateLabel: gameDateLabel(e.time),
        speaker: e.speaker || undefined,
        speakerId: id,
        locationId: refId(e.loc),
        lines,
      };
    });
}

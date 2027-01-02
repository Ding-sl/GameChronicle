/** Fields the names of save files share, from one game to the next. */
import { decodeText } from "./strings";

export function decodeHexName(hex: string): string {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return decodeText(bytes);
}

/** "yyyymmddhhmmss": the PC's local time, or UTC, depending on the game. */
export function parseNameTime(text: string, isUtc = false): number {
  const [year, month, day, hours, minutes, seconds] = [text.slice(0, 4), ...(text.slice(4).match(/../g) ?? [])].map(Number);
  return isUtc
    ? Date.UTC(year, month - 1, day, hours, minutes, seconds)
    : new Date(year, month - 1, day, hours, minutes, seconds).getTime();
}

/** "hhhhmm" -> seconds. */
export function parseNamePlaytime(text: string): number {
  return Number(text.slice(0, -2)) * 3600 + Number(text.slice(-2)) * 60;
}

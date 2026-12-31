/**
 * Which saves can lose their .ess, their dialogue history staying. See docs/skyrim.md#clean-up.
 */
import { canonicalChain, splitSessions } from "../../timeline";
import type { SaveInfo } from "../../types";
import { parseSaveName } from "./saveFile";

/** Without its .ess, a save's playtime comes from its name, which gives it to the minute. */
const withoutEss = (save: SaveInfo): SaveInfo => ({
  ...save,
  playtimeSec: parseSaveName(save.file)?.playtimeSec ?? save.playtimeSec,
});

/** Whether the timeline keeps both saves, and in the same session. */
const cut = (a: SaveInfo, b: SaveInfo) => splitSessions(canonicalChain([a, b])).map((session) => session.length).join();

/**
 * Those of `candidates` the timeline does without: neither the first nor the last of a session
 * (an episode's id, exact playtime, quests and deaths), nor in the last session, which may go on.
 * Their playtime to the minute must compare as before with that of every other save: the
 * sessions then stay the same, also when an earlier save is played again.
 */
export function savesWithoutEss(saves: SaveInfo[], candidates: Set<string>): Set<string> {
  const sessions = splitSessions(canonicalChain(saves));
  const lastStartMs = sessions[sessions.length - 1]?.[0].realTimeMs ?? 0;
  const ends = new Set(sessions.flatMap((s) => [s[0].file, s[s.length - 1].file]));
  const removed = new Set<string>();
  for (const save of saves) {
    if (!candidates.has(save.file) || ends.has(save.file) || save.realTimeMs >= lastStartMs) continue;
    const rounded = withoutEss(save);
    const isSame = (other: SaveInfo) => cut(other, save) === cut(other, rounded);
    const others = saves.filter((s) => s !== save);
    if (others.every((s) => isSame(s) && (!removed.has(s.file) || isSame(withoutEss(s))))) removed.add(save.file);
  }
  return removed;
}

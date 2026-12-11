/** What the example game records in a save: JSON here, usually binary in a real game. */
export interface ExampleSave {
  hero: string;
  savedAtMs: number;
  playtimeSec: number;
  level: number;
  /** Absent in places without a name. */
  place?: string;
  quests: { id: string; name: string; summary: string; isDone: boolean }[];
}

/**
 * Reads a save, or throws: the caller leaves out a save it cannot read, and a half-read
 * one would end up in the story.
 */
export function readSave(bytes: Uint8Array): ExampleSave {
  const save = JSON.parse(new TextDecoder().decode(bytes)) as ExampleSave;
  const isComplete =
    typeof save.hero === "string" &&
    typeof save.savedAtMs === "number" &&
    typeof save.playtimeSec === "number" &&
    typeof save.level === "number" &&
    Array.isArray(save.quests);
  if (!isComplete) throw new Error("not a save of the example game");
  return save;
}

import type { Io, SeenFile } from "../io";
import { warn } from "../warnings";

/**
 * Copies one file of a save, as `seen` in its folder's list. False when it waits for the next
 * backup: the game holds it, or has replaced or removed it since, or the copy to make again is in
 * use by another program. Fails when there is no copy yet and none can be made: the backup folder
 * itself does not work, and the player must know.
 */
export async function copySave(io: Io, src: string, dst: string, seen: SeenFile): Promise<boolean> {
  try {
    return await io.copyFile(src, dst, seen);
  } catch (error) {
    if (!(await io.exists(dst))) throw error;
    warn("saves", "Save copy not made again", error, dst);
    return false;
  }
}

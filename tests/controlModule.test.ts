import { describe, expect, it } from "vitest";
import { createControlModule } from "../src/core/games/control";
import { filesIo, replaceAsCopied, text, u32 } from "./skyrimFixtures";

const SAVES = "S:\\saves";
const BACKUP = "B:\\backup";

function header(unixSec: number, playtimeSec: number, savePoint: string): Uint8Array {
  const bytes = new Uint8Array(0x31 + savePoint.length);
  bytes.set(text("RMDB"));
  const view = new DataView(bytes.buffer);
  view.setUint32(0x14, unixSec, true);
  view.setUint32(0x29, playtimeSec, true);
  view.setUint32(0x2d, savePoint.length, true);
  bytes.set(text(savePoint), 0x31);
  return bytes;
}

const emptyFacts = () => Uint8Array.from([...text("RMDB"), ...new Array(12).fill(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0)]);

/** The four files of one save in `dir`, named `<prefix>-<part>`. */
function saveFiles(dir: string, prefix: string, unixSec: number, playtimeSec: number) {
  return {
    [`${dir}\\${prefix}-header`]: header(unixSec, playtimeSec, "/zone_hiss/areas/hiss_nest/save_spot_1"),
    [`${dir}\\${prefix}-persi-global`]: emptyFacts(),
    [`${dir}\\${prefix}-bundle-container`]: new Uint8Array(1),
    [`${dir}\\${prefix}-player`]: new Uint8Array(1),
  };
}

function setup() {
  const io = filesIo({
    ...saveFiles(SAVES, "slot-0_auto-1", 1_000_000, 600),
    ...saveFiles(SAVES, "slot-0_key-42", 1_000_900, 1200),
    // An older save the game has already replaced, kept by the backup.
    ...saveFiles(`${BACKUP}\\slot-0`, "auto-1_999000", 999_000, 300),
    ...saveFiles(SAVES, "slot-1_auto-0", 2_000_000, 60),
    // Incomplete: ignored.
    [`${SAVES}\\slot-2_auto-0-header`]: header(3_000_000, 10, "/zone_hiss"),
  });
  const copies: [string, string][] = [];
  const { copyFile } = io;
  io.copyFile = async (src, dst, seen) => {
    copies.push([src, dst]);
    return copyFile(src, dst, seen);
  };
  const game = createControlModule(io, { saveDir: SAVES, gameDir: "M:\\none", backupRoot: BACKUP }, "fr");
  return { io, game, copies };
}

describe("CONTROL Resonant module", () => {
  it("lists one character per save slot, named after the hero", async () => {
    const { io, game } = setup();
    const characters = await game.listCharacters(io);
    expect(characters.map((c) => [c.id, c.name, c.saveCount, c.level])).toEqual([
      ["slot-1", "Dylan Faden — partie 2", 1, undefined],
      ["slot-0", "Dylan Faden — partie 1", 3, undefined],
    ]);
  });

  it("loads backed-up and live saves in time order, without levels", async () => {
    const { io, game } = setup();
    const data = await game.loadCharacter(io, "slot-0");
    expect(data.saves.map((s) => [s.file, s.playtimeSec])).toEqual([
      ["auto-1_999000", 300],
      ["auto-1_1000000", 600],
      ["key-42_1000900", 1200],
    ]);
    expect(data.saves.every((s) => s.level === undefined)).toBe(true);
  });

  it("backs up each save under a name that survives the game reusing the slot", async () => {
    const { io, game, copies } = setup();
    const report = await game.backup(io, "slot-0");
    expect(report).toMatchObject({ copied: 8, backupDir: `${BACKUP}\\slot-0` });
    expect(copies.map(([, dst]) => dst)).toContain(`${BACKUP}\\slot-0\\auto-1_1000000-persi-global`);
    // The header goes last: a save counts as backed up once it is there.
    expect(copies[3][1]).toBe(`${BACKUP}\\slot-0\\auto-1_1000000-header`);
    expect((await game.backup(io, "slot-0")).copied).toBe(0);
  });

  it("makes a save's copy again when the game replaced a part meanwhile, or when it was cut short", async () => {
    const { io, game } = setup();
    const copy = `${BACKUP}\\slot-0\\auto-1_1000000-header`;
    replaceAsCopied(io, "slot-0_auto-1-persi-global");
    // Two of its parts were already copied; the other save has its four.
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 6, skipped: 2 });
    expect(io.files.has(copy)).toBe(false);
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 4, skipped: 4 });

    const whole = io.files.get(copy)!;
    io.files.set(copy, whole.subarray(0, 20));
    expect(await game.backup(io, "slot-0")).toMatchObject({ copied: 4, skipped: 4 });
    expect(io.files.get(copy)).toEqual(whole);
  });

  it("reads no progress without the game's archives, and says so to the core", async () => {
    const { io, game } = setup();
    await expect(game.readProgress!(io, "slot-0", ["auto-1_1000000"], "fr")).rejects.toThrow();
  });
});

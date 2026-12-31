import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeIo } from "../scripts/nodeIo";

describe("copies on disk", () => {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "gamechronicle-copy-test-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("copies a save whole, or not at all once the game has replaced it", async () => {
    const io = createNodeIo(dir);
    const save = join(dir, "Save1.ess");
    const copy = join(dir, "backups", "Save1.ess");
    const seen = async () => (await io.listDir(dir)).find((e) => e.name === "Save1.ess")!;
    await writeFile(save, "first save");
    const first = await seen();
    expect(await io.copyFile(save, copy, first)).toBe(true);

    await writeFile(save, "the save that follows");
    expect(await io.copyFile(save, copy, first)).toBe(false);
    expect(await readFile(copy, "utf-8")).toBe("first save");

    expect(await io.copyFile(save, copy, await seen())).toBe(true);
    expect(await readFile(copy, "utf-8")).toBe("the save that follows");

    // What another copy under way has staged is left to it.
    const staged = join(dir, "backups", "Save1.ess.tmp");
    await writeFile(staged, "half");
    expect(await io.copyFile(save, copy, await seen())).toBe(true);
    expect(await readFile(staged, "utf-8")).toBe("half");
    await rm(staged);

    const last = await seen();
    await rm(save);
    expect(await io.copyFile(save, copy, last)).toBe(false);
    expect(await readdir(join(dir, "backups"))).toEqual(["Save1.ess"]);
  });
});

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve("scripts/privacy.mjs");
const TABLE = "src/core/games/some-game/tables/names.ts";
const NAME = "Brynja, gardienne de la porte grise";

let dir = "";

function write(path: string, text: string) {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** What the scan says of these files, on a PC where the app wrote a chronicle with `NAME`. */
function scan(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) write(join("repo", path), text);
  const env = { ...process.env, APPDATA: join(dir, "appdata") };
  const { status, stdout } = spawnSync(process.execPath, [SCRIPT], { cwd: join(dir, "repo"), env, encoding: "utf8" });
  return { status, stdout };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "privacy-"));
  mkdirSync(join(dir, "repo"));
  execFileSync("git", ["init", "--quiet"], { cwd: join(dir, "repo") });
  const summary = `Tu entres dans la tour. ${NAME}, tombe avant la nuit, et tu reprends la route du nord.`;
  write("appdata/dev.local.gamechronicle/some-game/slot-0/chronicle.json", JSON.stringify({ episodes: { a: { summary } } }));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the texts of the app on this PC", () => {
  it("may have a name of the modules' tables", () => {
    expect(scan({ [TABLE]: `export const NAMES = { 1: "${NAME}" };\n` })).toMatchObject({ status: 0 });
  });

  it("are found in a table beyond one of its names", () => {
    const { status, stdout } = scan({ [TABLE]: `export const NAMES = { 1: "${NAME}" };\n// tombe avant la nuit, et tu reprends\n` });
    expect(status).toBe(1);
    expect(stdout).toContain("tombe avant la nuit et tu");
  });

  it("are found in a table's text too long for a name", () => {
    expect(scan({ [TABLE]: `export const NAMES = { 1: "${NAME}, tombe avant la nuit" };\n` })).toMatchObject({ status: 1 });
  });

  it("are found in a table's comments, even quoted", () => {
    for (const comment of ['// As in "tombe avant la nuit, et tu reprends".', '/* As in "tombe avant la nuit, et tu reprends". */']) {
      expect(scan({ [TABLE]: `${comment}\nexport const NAMES = { 1: "${NAME}" };\n` })).toMatchObject({ status: 1 });
    }
  });

  it("are found in any other file, names included", () => {
    expect(scan({ "src/core/games/some-game/story.ts": `export const NAME = "${NAME}";\n` })).toMatchObject({ status: 1 });
  });
});

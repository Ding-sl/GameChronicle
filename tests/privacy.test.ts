import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve("scripts/privacy.mjs");
const TABLE = "src/core/games/some-game/tables/names.ts";
const NAME = "Brynja, gardienne de la porte grise";
const SLOT = "appdata/dev.local.gamechronicle/some-game/slot-0";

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
  write(`${SLOT}/chronicle.json`, JSON.stringify({ episodes: { a: { summary } } }));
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

  it("are found in Chinese, which has no spaces", () => {
    write(`${SLOT}/notes.json`, JSON.stringify({ a: "你走进灰色的塔楼，在夜幕降临之前打败了守门人，然后沿着北方的道路继续前进。" }));
    expect(scan({ "docs/a.md": "打开编年史时会创建副本。\n" })).toMatchObject({ status: 0 });
    const { status, stdout } = scan({ "docs/b.md": "例如：在夜幕降临之前打败了守门人。\n" });
    expect(status).toBe(1);
    expect(stdout).toContain("docs/b.md: words of a text of the app");
  });

  it("may have a long Chinese name of the modules' tables", () => {
    const name = "守护灰色塔楼大门的北方骑士布琳雅";
    write(`${SLOT}/notes.json`, JSON.stringify({ a: `你在塔楼前打败了${name}，然后离开。` }));
    expect(scan({ [TABLE]: `export const NAMES = { 1: "${name}" };\n` })).toMatchObject({ status: 0 });
    expect(scan({ "docs/a.md": `${name}\n` })).toMatchObject({ status: 1 });
  });

  it("are found in Chinese among the names of a table, when too long to be one", () => {
    const story = "你走进灰色的塔楼，在夜幕降临之前打败了守门人，然后沿着北方的道路继续前进。";
    write(`${SLOT}/notes.json`, JSON.stringify({ a: story }));
    expect(scan({ [TABLE]: `export const NAMES = { 1: "${story}" };\n` })).toMatchObject({ status: 1 });
  });

  it("are found when only a safety copy has them", () => {
    write("appdata/dev.local.gamechronicle/import-backups/some-game/safety-2.json", JSON.stringify({ notes: { a: "La lanterne du phare brille encore pour les marins perdus" } }));
    const { status, stdout } = scan({ "docs/a.md": "la lanterne du phare brille encore\n" });
    expect(status).toBe(1);
    expect(stdout).toContain("lanterne du phare brille");
  });

  it("fail the scan when they cannot be read: nothing of them is looked for", () => {
    for (const path of [`${SLOT}/notes.json`, "appdata/dev.local.gamechronicle/config.json"]) {
      write(path, '{"a": "cut sho');
      const { status, stdout } = scan({ "docs/a.md": "Nothing private.\n" });
      expect(status).toBe(1);
      expect(stdout).toMatch(/\.json could not be read: not valid JSON\n/);
      // The file is named, not quoted.
      expect(stdout).not.toContain("cut sho");
      write(path, "{}");
    }
    expect(scan({})).toMatchObject({ status: 0 });
  });
});

describe("the private terms", () => {
  it("are found alone, not inside a longer word", () => {
    write("repo/.gitignore", "privacy-terms.local.txt\n");
    write("repo/privacy-terms.local.txt", "Brynja\n灰塔\n");
    expect(scan({ "docs/a.md": "Brynjarr, Brynja2\n" })).toMatchObject({ status: 0 });
    for (const text of ["With Brynja.", "你和Brynja走进塔楼", "你走进灰塔，然后离开"]) {
      expect(scan({ "docs/a.md": `${text}\n` }), text).toMatchObject({ status: 1 });
    }
  });
});

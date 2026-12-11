/**
 * Prepares a version (CONTRIBUTING.md, Releases). It only changes files: nothing is
 * committed, pushed or published.
 *
 *   npm run release                   the next version, from the pull requests merged since the last
 *   npm run release -- 1.0.0          that version
 *   npm run release -- notes 0.1.0    prints what the changelog says of a version
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const CHANGELOG = "CHANGELOG.md";
const UNRELEASED = "## Unreleased";
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
/** `feat(scope)!: description`, as a pull request's title and so its commit. */
const TITLE = /^([a-z]+)(?:\([^)]*\))?(!)?: /;

/** Where the version is written: what comes before it, then the version. */
export const VERSION_PLACES: Record<string, RegExp> = {
  "package.json": /("version": ")([^"]+)/,
  "package-lock.json": /("name": "gamechronicle",\s+"version": ")([^"]+)/g,
  "src-tauri/tauri.conf.json": /("version": ")([^"]+)/,
  "src-tauri/Cargo.toml": /^(version = ")([^"]+)/m,
  "src-tauri/Cargo.lock": /(name = "gamechronicle"\r?\nversion = ")([^"]+)/,
};

/** The version these changes call for; null when none of them concerns the app's users. */
export function nextVersion(current: string, titles: string[]): string | null {
  const [major, minor, patch] = (VERSION.exec(current) ?? []).slice(1).map(Number);
  if (major === undefined || minor === undefined || patch === undefined) throw new Error(`Not a version: ${current}`);
  const changes = titles.flatMap((title) => {
    const match = TITLE.exec(title);
    return match ? [{ type: match[1], isBreaking: match[2] !== undefined }] : [];
  });
  const isBreaking = changes.some((c) => c.isBreaking);
  if (isBreaking && major > 0) return `${major + 1}.0.0`;
  // Before 1.0.0, a minor version may break what came before it.
  if (isBreaking || changes.some((c) => c.type === "feat")) return `${major}.${minor + 1}.0`;
  if (changes.some((c) => c.type === "fix" || c.type === "perf")) return `${major}.${minor}.${patch + 1}`;
  return null;
}

/** What follows a `## ` heading, up to the next one; null without such a heading. */
function section(changelog: string, isHeading: (line: string) => boolean): string | null {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex(isHeading);
  if (start < 0) return null;
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith("## "));
  return lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join("\n").trim();
}

/** What the changelog says of a version. */
export function releaseNotes(changelog: string, version: string): string {
  const notes = section(changelog, (line) => line.startsWith(`## ${version} `));
  if (!notes) throw new Error(`${CHANGELOG} says nothing of ${version}`);
  return notes;
}

/** The changelog once what was unreleased becomes a version. */
export function releaseChangelog(changelog: string, version: string, date: string): string {
  if (!section(changelog, (line) => line === UNRELEASED)) throw new Error(`${CHANGELOG} has nothing under "${UNRELEASED}"`);
  return changelog.replace(UNRELEASED, `${UNRELEASED}\n\n## ${version} - ${date}`);
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function currentVersion(): string {
  return (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
}

function writeVersion(version: string) {
  const date = new Date().toISOString().slice(0, 10);
  const changelog = releaseChangelog(readFileSync(CHANGELOG, "utf8"), version, date);
  for (const [file, place] of Object.entries(VERSION_PLACES)) {
    writeFileSync(file, readFileSync(file, "utf8").replace(place, (_, before: string) => before + version));
  }
  writeFileSync(CHANGELOG, changelog);
}

function main() {
  const [command, argument] = process.argv.slice(2);
  if (command === "notes") {
    console.log(releaseNotes(readFileSync(CHANGELOG, "utf8"), argument ?? ""));
    return;
  }
  if (command !== undefined && !VERSION.test(command)) throw new Error(`Not a version: ${command}`);
  const current = currentVersion();
  git("fetch", "--quiet", "--tags", "origin");
  if (!git("tag", "--list", `v${current}`)) throw new Error(`Version ${current} has not been released yet`);
  const titles = git("log", "--format=%s", `v${current}..HEAD`).split("\n").filter(Boolean);
  const version = command ?? nextVersion(current, titles);
  console.log(`Since ${current}:\n${titles.map((title) => `  ${title}`).join("\n")}`);
  if (version === null) {
    console.log("Nothing that concerns the app's users: no new version.");
    return;
  }
  writeVersion(version);
  console.log(`Version ${version} written. Next: CONTRIBUTING.md, Releases.`);
}

if (import.meta.main) main();

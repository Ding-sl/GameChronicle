// Fails when a file git would commit contains personal or machine-specific data.
//
// Checks every tracked or untracked, non-ignored file for:
// - Windows user-profile paths (C:\Users\<name>) other than placeholders;
// - email addresses other than noreply and example ones;
// - the current Windows user name and host name;
// - every term listed in privacy-terms.local.txt (git-ignored, one term per line,
//   `#` starts a comment). Keep real names, character names, save ids and private
//   folders there; that file never leaves this machine;
// - what the app itself holds on this PC, when it is used here: the folders and games of
//   its settings, the ids of its parties, and any run of words of its chronicles, notes and
//   tasks, unless it is part of a name in the modules' own tables, where the app took it from.
//
// It also fails when git holds a file it was told to ignore, and when a file of the app cannot be
// read: nothing of it would be looked for.
//
// It cannot see a sentence that tells something about someone: read the diff as well.
//
// Usage: npm run privacy

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { join } from "node:path";

const TERMS_FILE = "privacy-terms.local.txt";
const PLACEHOLDER_USERS = new Set(["me", "name", "user", "username", "public", "default"]);
const MIN_AUTO_TERM_LENGTH = 3;
const APP_DATA = join(process.env.APPDATA ?? "", "dev.local.gamechronicle");
const PRIVATE_TEXT_FILES = new Set(["chronicle.json", "notes.json", "todos.json", "dismissed.json"]);
/** The same texts, kept aside before an import. */
const SAFETY_COPY = /^safety-\d+\.json$/;
/** Shorter runs of words are found in any text. */
const PRIVATE_RUN_WORDS = 6;
const NAME_TABLE = /^src\/core\/games\/[^/]+\/tables\//;
/** A longer text is no proper name. */
const MAX_NAME_WORDS = 8;
/** The same for Chinese, which has no spaces to count by. */
const MAX_CHINESE_NAME_CHARACTERS = 20;

let findings = 0;

function report(problem) {
  console.log(problem);
  findings += 1;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Letters and digits, but those of Chinese, which is written without spaces. */
const WORD_CHARACTER = "[[\\p{L}\\p{N}]--\\p{Script=Han}]";

/** Matches the term when it is not glued to other letters or digits. */
function termPattern(term) {
  return new RegExp(`(?<!${WORD_CHARACTER})${escapeRegExp(term)}(?!${WORD_CHARACTER})`, "iv");
}

function localTerms() {
  if (!existsSync(TERMS_FILE)) {
    console.warn(`note: ${TERMS_FILE} is missing; only the generic checks run.`);
    return [];
  }
  return readFileSync(TERMS_FILE, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

function machineTerms() {
  return [userInfo().username, hostname()].filter((term) => term.length >= MIN_AUTO_TERM_LENGTH);
}

/** Every text of a JSON value, without its property names. */
function textsOf(value) {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(textsOf) : [];
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    // Not the message: it may quote the file.
    if (error.code !== "ENOENT") report(`${path} could not be read: ${error.code ?? "not valid JSON"}`);
    return null;
  }
}

/** Folders and games of the app's settings on this PC. */
function settingsTerms() {
  const config = readJson(join(APP_DATA, "config.json")) ?? {};
  const paths = textsOf(config).filter((text) => /^[A-Za-z]:[\\/]./.test(text));
  return [...paths, ...(config.manualGames ?? []).map((game) => game.name)];
}

const chineseWords = new Intl.Segmenter("zh", { granularity: "word" });

/** Words as they are spaced: a Chinese clause is one. */
const spacedWords = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function words(text) {
  return spacedWords(text).flatMap((word) => (/\p{Script=Han}/u.test(word) ? Array.from(chineseWords.segment(word), (part) => part.segment) : word));
}

function wordRuns(text) {
  const list = words(text);
  return list.slice(PRIVATE_RUN_WORDS - 1).map((_, i) => list.slice(i, i + PRIVATE_RUN_WORDS).join(" "));
}

const isName = (text) =>
  spacedWords(text).length <= MAX_NAME_WORDS && (text.match(/\p{Script=Han}/gu)?.length ?? 0) <= MAX_CHINESE_NAME_CHARACTERS;

/** Runs of words wholly inside one name of a table; what its comments quote is no name. */
function nameRuns(table) {
  const texts = [...table.matchAll(/\/\*[\s\S]*?\*\/|\/\/.*|"((?:[^"\\]|\\.)*)"/g)].map(([, text]) => text ?? "");
  return new Set(texts.filter(isName).flatMap(wordRuns));
}

/** Ids of the parties the app knows on this PC, and the runs of words of their texts. */
function privateParties() {
  const ids = [];
  const runs = new Set();
  if (!existsSync(APP_DATA)) return { ids, runs };
  for (const path of readdirSync(APP_DATA, { recursive: true })) {
    const parts = path.split("\\");
    const isPartyFile = PRIVATE_TEXT_FILES.has(parts.at(-1));
    if (!isPartyFile && !SAFETY_COPY.test(parts.at(-1))) continue;
    if (isPartyFile && /\d{2}|[A-F\d]{8}/i.test(parts.at(-2) ?? "")) ids.push(parts.at(-2));
    for (const text of textsOf(readJson(join(APP_DATA, path)))) for (const run of wordRuns(text)) runs.add(run);
  }
  return { ids, runs };
}

const userPathPattern = /[A-Za-z]:[\\/]+Users[\\/]+([\p{L}\p{N}_.-]*[\p{L}\p{N}_])/giu;
const emailPattern = /[\w.+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** "icon@2x.png" looks like an address but is a file name. */
const FILE_EXTENSION_TLD = /\.(png|jpe?g|gif|svg|ico|icns|webp)$/i;

function isAllowedEmail(address) {
  const lower = address.toLowerCase();
  return (
    FILE_EXTENSION_TLD.test(lower) ||
    lower.includes("noreply") ||
    lower.endsWith("example.com") ||
    lower.endsWith("example.org")
  );
}

function scanLine(line, terms) {
  const problems = [];
  for (const match of line.matchAll(userPathPattern)) {
    if (!PLACEHOLDER_USERS.has(match[1].toLowerCase())) problems.push(`user folder path "${match[0]}"`);
  }
  for (const [address] of line.matchAll(emailPattern)) {
    if (!isAllowedEmail(address)) problems.push(`email address "${address}"`);
  }
  for (const { term, pattern } of terms) {
    if (pattern.test(line)) problems.push(`private term "${term}"`);
  }
  return problems;
}

function committableFiles() {
  const output = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    encoding: "utf8",
  });
  return output.split("\0").filter((file) => file && existsSync(file));
}

const parties = privateParties();
const terms = [...localTerms(), ...machineTerms(), ...settingsTerms(), ...parties.ids].map((term) => ({ term, pattern: termPattern(term) }));

for (const file of committableFiles()) {
  const bytes = readFileSync(file);
  if (bytes.includes(0)) continue; // binary
  const text = bytes.toString("utf8");
  const names = NAME_TABLE.test(file) ? nameRuns(text) : new Set();
  for (const run of new Set(wordRuns(text).filter((r) => parties.runs.has(r) && !names.has(r)))) {
    report(`${file}: words of a text of the app "${run}"`);
  }
  // As written in code too, where a backslash is doubled.
  const lines = text.replaceAll("\\\\", "\\").split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const problem of scanLine(line, terms)) report(`${file}:${index + 1}: ${problem}`);
  });
}

const keptPrivate = execFileSync("git", ["ls-files", "--cached", "--ignored", "--exclude-standard"], { encoding: "utf8" });
for (const file of keptPrivate.split("\n").filter(Boolean)) {
  report(`${file}: ignored by git, yet about to be committed`);
}

if (findings > 0) {
  console.error(`\n${findings} finding(s): remove them or replace them with placeholders, and repair what could not be read, before committing.`);
  process.exit(1);
}
console.log("privacy: no personal or machine-specific data found.");

/**
 * The diagnostics as text to paste elsewhere, such as a bug report: technical English,
 * with nothing that names the user, their parties or their saves.
 */
import type { CheckInfo, Section } from "./diagnostics";
import { AppError, errorDetail } from "./errors";
import type { Writer } from "./services";
import type { Warning } from "./warnings";

/** Different failures listed per check; a broken folder can fail once per file. */
const MAX_DETAILS = 10;

export interface ReportContext {
  appVersion: string;
  date: Date;
  uiLanguage: string;
  writingLanguage: string;
  writer: Writer;
  /** Hidden from the report, as every section's `names`. */
  homeDir: string;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A Steam account, which has a public page: its id, wherever it is, and its number where Steam writes it. */
const STEAM_ID = /(?<!\d)76561(?:19|20)\d{10}(?!\d)/g;
const STEAM_NUMBER = /\b(userdata[\\/]|UserGameStats_)\d+/gi;
/**
 * A folder named after an account: a long number, or the 32 digits of Epic Games. In Steam's folder of an
 * account, the numbers are those of the games; the copies of saves begin with a date and go on.
 */
const ACCOUNT_FOLDER = /(?<=[\\/])(?<!userdata[\\/]<account>[\\/])(?:\d{5,}(?!\.?[\w-])|[0-9a-f]{32}(?![0-9a-z]))/gi;

/** Takes the home folder, accounts, web and email addresses, save names and partie names out of a text. */
export function redact(text: string, homeDir: string, names: string[]): string {
  // Error messages quoted as JSON double their backslashes.
  let out = text.replace(/\\\\/g, "\\");
  if (homeDir) {
    const home = homeDir.split(/[\\/]/).map(escapeRegExp).join("[\\\\/]");
    out = out.replace(new RegExp(home, "gi"), "%USERPROFILE%");
  }
  out = out.replace(/\bhttps?:\/\/[^\s<>"')]+/gi, "<address>");
  // Before the accounts: an address may begin with a number.
  out = out.replace(/[^\s<>"'(]+@[^\s<>"')]+\.\w+/g, "<email>");
  out = out.replace(STEAM_ID, "<account>").replace(STEAM_NUMBER, "$1<account>").replace(ACCOUNT_FOLDER, "<account>");
  out = out.replace(/\b[a-z]*save\d+_[^\s"'\\/]+/gi, "<save>");
  // Longest first: a name may hold another one.
  for (const name of [...new Set(names)].filter(Boolean).sort((a, b) => b.length - a.length)) {
    const whole = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, "giu");
    out = out.replace(whole, "<partie>");
  }
  return out;
}

/** JSON.parse quotes the text it stumbles on, such as a note or a dialogue: never in the report. */
const withoutContent = (detail: string) => (detail.includes("is not valid JSON") ? "invalid JSON" : detail);

/** Same failures together; the subject (a path, a save's name) stays out. */
function warningLines(warnings: Warning[]): string[] {
  const counts = new Map<string, number>();
  for (const { message, error } of warnings) {
    const line = `${message} (${withoutContent(errorDetail(error))})`;
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  const lines = [...counts].map(([line, n]) => `  - ${line}${n > 1 ? ` x${n}` : ""}`);
  const left = lines.length - MAX_DETAILS;
  return left > 0 ? [...lines.slice(0, MAX_DETAILS), `  - and ${left} more`] : lines;
}

/** A writing server's failure, without the server's name: it may be the user's own address. */
function serviceFailure(error: unknown): string {
  if (!(error instanceof AppError)) return errorDetail(error);
  const { info } = error;
  const status = "status" in info ? ` ${info.status}` : "";
  return `${info.code}${status}${"detail" in info ? `: ${info.detail}` : ""}`;
}

function describe(info: CheckInfo): string[] {
  switch (info.code) {
    case "claudeInstalled":
      return [info.version];
    case "claudeMissing":
      return [info.detail];
    case "claudeAnswers":
      return [`${info.model}, ${info.durationMs} ms`];
    case "claudeNoAnswer":
      return [`${info.seconds} s`];
    case "claudeFailed":
      return [`${info.model}, ${info.cause ?? "unknown cause"}: ${info.detail}`];
    case "serverAnswers":
      return [`${info.model}, ${info.durationMs} ms`];
    case "serverNoAnswer":
      return [`${info.seconds} s`];
    case "serverFailed":
      return [serviceFailure(info.error)];
    case "appFiles":
      return [`${info.count} with data`];
    case "appFileUnreadable":
      return [`${info.path} (${withoutContent(info.detail)})`];
    case "folderFound":
    case "folderMissing":
      return [`${info.key}: ${info.path ?? "automatic search"}`];
    case "backupLatest":
      return [new Date(info.dateMs).toISOString()];
    case "partieRead":
      return [`${info.saves} saves, ${info.episodes} episodes`];
    case "partieUnreadable":
    case "checkFailed":
      return [withoutContent(errorDetail(info.error))];
    case "partlyRead":
      return [info.area, ...warningLines(info.warnings)];
    case "backupNone":
    case "noPartie":
      return [];
  }
}

export function diagnosticsReport(sections: Section[], context: ReportContext): string {
  const lines = [
    `Game Chronicle ${context.appVersion} diagnostics, ${context.date.toISOString()}`,
    `Interface: ${context.uiLanguage}, recaps: ${context.writingLanguage}, service: ${context.writer.service}, model: ${context.writer.model}`,
  ];
  for (const section of sections) {
    lines.push("", `## ${section.id}`, "");
    for (const { status, info } of section.checks) {
      const [first, ...details] = describe(info);
      lines.push(`- [${status}] ${info.code}${first ? `: ${first}` : ""}`, ...details);
    }
  }
  const names = sections.flatMap((s) => s.names);
  return `${redact(lines.join("\n"), context.homeDir, names)}\n`;
}

/** Why Claude refused, when Claude Code says so in a way the app recognizes. */
export type ClaudeFailure = "signedOut" | "offline" | "unknownModel" | "limit";
/** Why a writing server refused, when the app recognizes it. */
export type ServerFailure = "key" | "unknownModel" | "limit";

/**
 * Errors the user may see. The core runs without a language, so it only says what went
 * wrong; the interface turns that into a sentence in the user's language.
 */
export type AppErrorInfo =
  | { code: "unreadableFile"; path: string; detail: string }
  | { code: "noSaves"; characterId: string }
  | { code: "emptyTodo" }
  | { code: "claudeLaunch"; detail: string }
  | { code: "claudeOutput"; exitCode: number | null; detail: string }
  | { code: "claudeError"; detail: string; cause?: ClaudeFailure }
  /** A writing server was chosen without its address or its model. */
  | { code: "serviceNotSet" }
  /** `server`: the service's name, or its address, in the four below. */
  | { code: "serverUnreachable"; server: string; detail: string }
  | { code: "serverRefused"; server: string; model: string; status: number; detail: string; cause?: ServerFailure }
  | { code: "serverOutput"; server: string; model: string; detail: string }
  /** The model cannot read what it would take to write this text, even cut up. */
  | { code: "contextTooSmall"; server: string; detail: string }
  | { code: "updateCancelled" }
  /** The file picked for an import is not a game data export, or is damaged. */
  | { code: "invalidExport"; detail: string }
  /** The export belongs to another game (its id). */
  | { code: "exportOtherGame"; gameId: string }
  /** The export was made by a newer version of the app. */
  | { code: "newerExport"; version: number };

export class AppError extends Error {
  constructor(readonly info: AppErrorInfo) {
    // Technical English for logs and the CLI; the interface uses `info` instead.
    super(`${info.code} ${JSON.stringify(info)}`);
    this.name = "AppError";
  }
}

export const errorDetail = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const SERVICE_ERRORS: AppErrorInfo["code"][] = [
  "claudeLaunch",
  "claudeOutput",
  "claudeError",
  "serviceNotSet",
  "serverUnreachable",
  "serverRefused",
  "serverOutput",
  "contextTooSmall",
];

/** The failures of the writing service, which the diagnostics can explain. */
export const isServiceError = (error: unknown): boolean =>
  error instanceof AppError && SERVICE_ERRORS.includes(error.info.code);

import { AppError, type ClaudeFailure } from "./errors";
import type { ClaudeRequest } from "./io";

/**
 * Headless, tool-less, one-shot call; the prompt itself goes to stdin. For the command
 * line only: the app's own are fixed in src-tauri/src/claude.rs.
 */
export function claudeArgs(request: ClaudeRequest): string[] {
  return [
    "-p",
    "--output-format", "json",
    "--model", request.model,
    "--tools", "",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--system-prompt", request.systemPrompt,
    "--json-schema", JSON.stringify(request.jsonSchema),
  ];
}

/** The fields the app reads in `claude -p --output-format json` output. */
interface ClaudeOutput {
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  /** Named failure ("no_credential", "connection_failed"…), when there is one. */
  api_error?: string;
  /** HTTP status of the refused request, when one was made. */
  api_error_status?: number | null;
}

const FAILURE_BY_STATUS: Record<number, ClaudeFailure> = { 401: "signedOut", 404: "unknownModel", 429: "limit" };

function failureOf({ api_error, api_error_status }: ClaudeOutput): ClaudeFailure | undefined {
  if (api_error === "no_credential") return "signedOut";
  if (api_error === "connection_failed") return "offline";
  return FAILURE_BY_STATUS[api_error_status ?? 0];
}

/** Extracts the structured result from `claude -p --output-format json` output. */
export function parseClaudeOutput(stdout: string, stderr: string, exitCode: number | null): unknown {
  let parsed: ClaudeOutput;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new AppError({ code: "claudeOutput", exitCode, detail: (stderr.trim() || stdout.trim()).slice(0, 600) });
  }
  if (parsed.is_error || parsed.structured_output === undefined) {
    const detail = String(parsed.result ?? stderr).slice(0, 600);
    throw new AppError({ code: "claudeError", detail, cause: failureOf(parsed) });
  }
  return parsed.structured_output;
}

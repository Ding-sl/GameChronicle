/** File-system and process access, implemented by Tauri (app) or Node (CLI, tests). */

export interface DirEntry {
  name: string;
  isDir: boolean;
  size: number;
  mtimeMs: number;
}

/** What a folder's list said of a file. */
export type SeenFile = Pick<DirEntry, "size" | "mtimeMs">;

/** A text to write, whatever the service. */
export interface WritingRequest {
  prompt: string;
  systemPrompt: string;
  jsonSchema: object;
}

export interface ClaudeRequest extends WritingRequest {
  model: string;
}

/** An answer of a writing server: HTTP status and body. */
export interface ServerAnswer {
  status: number;
  body: string;
}

/** Stores the game request form knows (src-tauri/src/links.rs). */
export type RequestStore = "steam" | "epic" | "gog" | "xbox";

/**
 * What the app can open in the browser: pages of the project's GitHub repository, whose
 * addresses the Rust layer holds. `componentLicenses` is a text file of the app instead.
 */
export type ProjectLink =
  | "repository"
  | "releases"
  | "contributing"
  | "bugReport"
  | "componentLicenses"
  /** Windows' notification settings, not a page of the repository. */
  | "windowsNotifications"
  | { gameRequest: { game: string; store: RequestStore | null } }
  | { gameSearch: { game: string } };

/** What can be listed on a writing server: its models, or the ones LM Studio or Ollama loaded. */
export type ServerList = "models" | "lmStudio" | "ollama";

export interface Io {
  /** Absolute path of the user's home folder (e.g. C:\Users\name). */
  homeDir: string;
  /** Folder where the app keeps its own data (config, episodes, notes). */
  dataDir: string;
  listDir(path: string): Promise<DirEntry[]>;
  /**
   * Reads a file from `offset` (default 0) to its end, or only `maxBytes` bytes. Throws if
   * missing.
   */
  readBytes(path: string, maxBytes?: number, offset?: number): Promise<Uint8Array>;
  /** Returns null when the file does not exist. */
  readText(path: string): Promise<string | null>;
  /** Creates parent folders and replaces the file atomically. */
  writeText(path: string, text: string): Promise<void>;
  /**
   * Creates parent folders and replaces the destination atomically: a copy cut short is never
   * left there. False, with nothing written, when the source is gone, in use, no longer as `seen`
   * in its folder's list, or changes while it is copied: a game may replace a save at any moment.
   */
  copyFile(src: string, dst: string, seen: SeenFile): Promise<boolean>;
  exists(path: string): Promise<boolean>;
  /**
   * Runs Claude Code headless and returns its structured output. Aborting the signal
   * kills the process; the promise then rejects.
   */
  runClaude(request: ClaudeRequest, signal?: AbortSignal): Promise<unknown>;
  /** Version of the installed Claude Code; throws when it cannot be started. Only the app has it. */
  claudeVersion?(): Promise<string>;
  /**
   * Posts a conversation (OpenAI's chat completions) to the writing server at this base
   * address, with the key kept for it. Rejects when it cannot be reached; aborting the
   * signal drops the connection.
   */
  serverChat?(url: string, body: string, signal?: AbortSignal): Promise<ServerAnswer>;
  /** What a writing server offers. */
  serverList?(url: string, list: ServerList): Promise<ServerAnswer>;
  /** Keeps a server's key in Windows' credential store (null removes it). Only the app has it. */
  setServerKey?(url: string, key: string | null): Promise<void>;
  /** Whether a key is kept for a server; the key itself never comes back. Only the app has it. */
  hasServerKey?(url: string): Promise<boolean>;
  /** Version of this app. Only the app has it. */
  appVersion?: string;
  /**
   * Asks the user where to save a Markdown file ("Save as" dialog), then writes it there.
   * Returns the path, or null when the user cancels. Only the app has it.
   */
  saveMarkdownAs?(suggestedName: string, text: string): Promise<string | null>;
  /** Whether a process with one of these executable names is running. Only the app has it. */
  isProcessRunning?(names: string[]): Promise<boolean>;
  /** "Save as" dialog for a JSON file (a game's data export). Only the app has it. */
  saveJsonAs?(suggestedName: string, text: string): Promise<string | null>;
  /** "Open" dialog for a JSON file; its text, or null when cancelled. Only the app has it. */
  openJsonFile?(): Promise<string | null>;
  /** Folder picker; the chosen folder, or null when cancelled. Only the app has it. */
  pickFolder?(): Promise<string | null>;
  /** Where Windows and the launchers record installed games. Only the app has it. */
  readGameRegistry?(): Promise<GameRegistry>;
  /**
   * Moves to the recycle bin a deleted game's files, in the app's data folder, its folders in the
   * backup folder, or save copies one by one. Refuses anything else, and whatever is in one of
   * `gameFolders`, the game's own by setting, or where a link inside them leads, or holds one.
   * Only the app has it.
   */
  moveToTrash?(paths: string[], gameFolders: Record<string, string>): Promise<void>;
  /**
   * Which of these files `moveToTrash` would take as save copies: the names of the copies are only
   * known there (src-tauri/src/copies.rs). Only looks. Only the app has it.
   */
  removableCopies?(paths: string[], gameFolders: Record<string, string>): Promise<string[]>;
  /** Main icon of an existing `.exe` (never started). Only the app has it. */
  readExeIcon?(path: string): Promise<IconPixels>;
  /** Shows an existing local folder in the Windows explorer; refuses files. Only the app has it. */
  openFolder?(path: string): Promise<void>;
  /** Opens one of the project's pages in the browser. Only the app has it. */
  openLink?(link: ProjectLink): Promise<void>;
  /** Whether `componentLicenses` can be opened: the installer brings it. Only the app has it. */
  hasComponentLicenses?(): Promise<boolean>;
  /**
   * Decompresses Oodle blocks from a game archive, each to its given size; the result is
   * the blocks concatenated. Memory only. Only the app has it.
   */
  decompressOodle?(blocks: OodleBlock[]): Promise<Uint8Array>;
}

/** One Oodle-compressed block and the size it decompresses to. */
export interface OodleBlock {
  data: Uint8Array;
  size: number;
}

/** An icon's pixels: RGBA, rows from the top. */
export interface IconPixels {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** What the registry says about installed games (fixed keys, read by the Rust layer). */
export interface GameRegistry {
  steamPath: string | null;
  programData: string | null;
  gogGames: { name: string; path: string }[];
  /** Executables Windows recognized as games when they ran; some may be gone since. */
  recognizedExes: string[];
  /** Windows' uninstall list: every program that names its install folder, games or not. */
  installedPrograms: { name: string; path: string }[];
}

export function joinPath(...parts: string[]): string {
  return parts
    .filter((p) => p.length > 0)
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, "") : p.replace(/^[\\/]+|[\\/]+$/g, "")))
    .join("\\");
}

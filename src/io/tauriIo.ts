import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { appDataDir, homeDir } from "@tauri-apps/api/path";
import { parseClaudeOutput } from "../core/claude";
import { AppError, errorDetail } from "../core/errors";
import type { DirEntry, GameRegistry, Io, OodleBlock, ServerAnswer } from "../core/io";

interface ProcessOutput {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

/**
 * Raw command responses arrive as an ArrayBuffer over the custom IPC protocol, but as a
 * plain number array when Tauri falls back to postMessage.
 */
function toBytes(raw: ArrayBuffer | ArrayLike<number>): Uint8Array {
  return raw instanceof ArrayBuffer ? new Uint8Array(raw) : Uint8Array.from(raw);
}

/** The raw body of `oodle_decompress`: block count, then per block its two sizes, then the data. */
function oodleRequest(blocks: OodleBlock[]): Uint8Array {
  const headerSize = 4 + blocks.length * 8;
  const body = new Uint8Array(headerSize + blocks.reduce((sum, b) => sum + b.data.length, 0));
  const header = new DataView(body.buffer);
  header.setUint32(0, blocks.length, true);
  let at = headerSize;
  blocks.forEach((block, i) => {
    header.setUint32(4 + i * 8, block.data.length, true);
    header.setUint32(8 + i * 8, block.size, true);
    body.set(block.data, at);
    at += block.data.length;
  });
  return body;
}

/** Runs a command that starts Claude Code; a failure to start becomes an error the interface can explain. */
async function startClaude(command: "run_claude" | "claude_version", args?: InvokeArgs): Promise<ProcessOutput> {
  try {
    return await invoke<ProcessOutput>(command, args);
  } catch (error) {
    throw new AppError({ code: "claudeLaunch", detail: errorDetail(error) });
  }
}

/** Aborting answers at once: the request is dropped behind. */
async function serverChat(url: string, body: string, signal?: AbortSignal): Promise<ServerAnswer> {
  signal?.throwIfAborted();
  const id = crypto.randomUUID();
  let stop = () => {};
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = () => {
      void invoke("cancel_server_chat", { id });
      reject(signal?.reason);
    };
  });
  signal?.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([invoke<ServerAnswer>("server_chat", { id, url, body }), stopped]);
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}

async function readRaw(path: string, maxBytes?: number, offset?: number): Promise<Uint8Array> {
  return toBytes(await invoke<ArrayBuffer | number[]>("read_bytes", { path, maxBytes, offset }));
}

export async function createTauriIo(): Promise<Io> {
  return {
    homeDir: (await homeDir()).replace(/[\\/]+$/, ""),
    dataDir: (await appDataDir()).replace(/[\\/]+$/, ""),
    listDir: (path) => invoke<DirEntry[]>("list_dir", { path }),
    readBytes: readRaw,
    async readText(path) {
      if (!(await invoke<boolean>("path_exists", { path }))) return null;
      return new TextDecoder().decode(await readRaw(path));
    },
    writeText: (path, text) => invoke("write_text", { path, text }),
    copyFile: (src, dst, { size, mtimeMs }) => invoke<boolean>("copy_file", { src, dst, seen: { size, mtimeMs } }),
    exists: (path) => invoke<boolean>("path_exists", { path }),
    saveMarkdownAs: (suggestedName, text) => invoke<string | null>("save_markdown_as", { suggestedName, text }),
    isProcessRunning: (names) => invoke<boolean>("is_process_running", { names }),
    saveJsonAs: (suggestedName, text) => invoke<string | null>("save_json_as", { suggestedName, text }),
    openJsonFile: () => invoke<string | null>("open_json_file"),
    pickFolder: () => invoke<string | null>("pick_folder"),
    readGameRegistry: () => invoke<GameRegistry>("read_game_registry"),
    moveToTrash: (paths, gameFolders) => invoke("move_to_trash", { paths, gameFolders }),
    removableCopies: (paths, gameFolders) => invoke<string[]>("removable_copies", { paths, gameFolders }),
    openFolder: (path) => invoke("open_folder", { path }),
    openLink: (link) => invoke("open_link", { link }),
    hasComponentLicenses: () => invoke<boolean>("has_component_licenses"),
    decompressOodle: async (blocks) =>
      toBytes(await invoke<ArrayBuffer | number[]>("oodle_decompress", oodleRequest(blocks))),
    async readExeIcon(path) {
      const bytes = toBytes(await invoke<ArrayBuffer | number[]>("exe_icon", { path }));
      const header = new DataView(bytes.buffer, bytes.byteOffset, 8);
      return { width: header.getUint32(0, true), height: header.getUint32(4, true), rgba: bytes.subarray(8) };
    },
    appVersion: await getVersion(),
    async claudeVersion() {
      const { stdout, stderr, exitCode } = await startClaude("claude_version");
      const version = /\d+(?:\.\d+)+/.exec(stdout)?.[0];
      if (!version) throw new AppError({ code: "claudeOutput", exitCode, detail: (stderr || stdout).trim() });
      return version;
    },
    serverChat,
    serverList: (url, list) => invoke<ServerAnswer>("server_list", { url, list }),
    setServerKey: (url, key) => invoke("set_server_key", { url, key }),
    hasServerKey: (url) => invoke<boolean>("has_server_key", { url }),
    async runClaude(request, signal) {
      signal?.throwIfAborted();
      const id = crypto.randomUUID();
      const cancel = () => void invoke("cancel_claude", { id });
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        const { model, systemPrompt, jsonSchema, prompt } = request;
        const out = await startClaude("run_claude", {
          id,
          request: { model, systemPrompt, jsonSchema: JSON.stringify(jsonSchema), prompt },
        });
        signal?.throwIfAborted();
        return parseClaudeOutput(out.stdout, out.stderr, out.exitCode);
      } finally {
        signal?.removeEventListener("abort", cancel);
      }
    },
  };
}

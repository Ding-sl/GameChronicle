/** Node implementation of Io, for the CLI and tests (the app uses src/io/tauriIo.ts). */
import { spawn } from "node:child_process";
import { copyFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ClaudeRequest, Io, ServerAnswer, ServerList } from "../src/core/io";
import { claudeArgs, parseClaudeOutput } from "../src/core/claude";

export function createNodeIo(dataDir: string): Io {
  return {
    homeDir: homedir(),
    dataDir,
    async listDir(path) {
      const entries = await readdir(path, { withFileTypes: true });
      return Promise.all(
        entries.map(async (e) => {
          const s = await stat(join(path, e.name));
          return { name: e.name, isDir: e.isDirectory(), size: s.size, mtimeMs: s.mtimeMs };
        }),
      );
    },
    async readBytes(path, maxBytes, offset = 0) {
      if (maxBytes === undefined && offset === 0) return new Uint8Array(await readFile(path));
      const handle = await open(path, "r");
      try {
        const length = maxBytes ?? Math.max(0, (await handle.stat()).size - offset);
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, offset);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
    },
    async readText(path) {
      try {
        return await readFile(path, "utf-8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async writeText(path, text) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(`${path}.tmp`, text, "utf-8");
      await rename(`${path}.tmp`, path);
    },
    async copyFile(src, dst, seen) {
      // A name of its own for each copy: the app may be copying the same save.
      const tmp = `${dst}.${randomUUID()}.tmp`;
      const isAsSeen = async (path: string) => {
        const now = await stat(path).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        return now?.size === seen.size && now.mtimeMs === seen.mtimeMs;
      };
      if (!(await isAsSeen(src))) return false;
      await mkdir(dirname(dst), { recursive: true });
      await (await open(tmp, "wx")).close();
      try {
        try {
          await copyFile(src, tmp);
        } catch (error) {
          // The game holds the save, or has replaced or removed it.
          if ((error as NodeJS.ErrnoException).code === "EBUSY" || !(await isAsSeen(src))) return false;
          throw error;
        }
        if ((await stat(tmp)).size !== seen.size || !(await isAsSeen(src))) return false;
        await rename(tmp, dst);
        return true;
      } finally {
        await rm(tmp, { force: true });
      }
    },
    async exists(path) {
      try {
        await stat(path);
        return true;
      } catch {
        return false;
      }
    },
    runClaude: (request, signal) => runClaudeNode(request, signal),
    // Without a key: the ones the app keeps are in Windows' credential store.
    serverChat: (url, body, signal) =>
      fetchAnswer(`${url}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal,
      }),
    serverList: (url, list) => fetchAnswer(new URL(LIST_PATHS[list], `${url}/`).href),
  };
}

/** Relative to the server's base address, as in src-tauri/src/server.rs. */
const LIST_PATHS: Record<ServerList, string> = { models: "models", lmStudio: "/api/v1/models", ollama: "/api/ps" };

async function fetchAnswer(url: string, init?: RequestInit): Promise<ServerAnswer> {
  const response = await fetch(url, { ...init, redirect: "manual" });
  return { status: response.status, body: await response.text() };
}

function runClaudeNode(request: ClaudeRequest, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", claudeArgs(request), { stdio: ["pipe", "pipe", "pipe"], signal });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => {
      try {
        resolve(parseClaudeOutput(stdout, stderr, code));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(request.prompt, "utf-8");
  });
}

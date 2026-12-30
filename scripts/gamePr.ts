/**
 * Comments on a pull request that adds a game and changes the app's core too:
 * that part goes in a pull request of its own. One comment per pull request, updated as it
 * changes. Run by .github/workflows/game-pr.yml
 * from the default branch: the pull request's own code is never fetched nor run.
 *
 *   node scripts/gamePr.ts     (GH_TOKEN, REPOSITORY and PR_NUMBER in the environment)
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";

export interface ChangedFile {
  filename: string;
  /** GitHub's: added, modified, removed, renamed… */
  status: string;
  previous_filename?: string | null;
}

const GAMES = "src/core/games";
const GAME_FOLDER = new RegExp(`^${GAMES}/([^/]+)/`);
/** Where a new game registers: any change is fine. */
const REGISTRATION = new Set([
  `${GAMES}/index.ts`,
  "README.md",
  "CHANGELOG.md",
  "docs/user-guide.md",
  "docs/games/README.md",
  "docs/games/README.fr.md",
]);
/** Its tests, documentation and third-party licences: new files only. */
const NEW_FILES = /^(tests|docs|third-party)\//;
const MARKER = "<!-- game-pr -->";

/** Folders of games that do not exist yet. */
export function newGames(files: ChangedFile[], existing: ReadonlySet<string>): string[] {
  const folders = files
    .filter((f) => f.status !== "removed")
    .flatMap((f) => GAME_FOLDER.exec(f.filename)?.[1] ?? [])
    .filter((folder) => !existing.has(folder));
  return [...new Set(folders)];
}

/** Files a pull request adding these games should leave alone. */
export function filesOutOfScope(files: ChangedFile[], games: string[]): string[] {
  const isInGame = (path: string) => games.some((game) => path.startsWith(`${GAMES}/${game}/`));
  return files
    .filter((f) => {
      if (f.status === "renamed" && f.previous_filename && !isInGame(f.previous_filename)) return true;
      if (isInGame(f.filename) || REGISTRATION.has(f.filename)) return false;
      return !(f.status === "added" && NEW_FILES.test(f.filename));
    })
    .map((f) => f.filename);
}

/** The comment to show, or null when the pull request needs none (`hadComment`: it has one). */
export function comment(
  files: ChangedFile[],
  existing: ReadonlySet<string>,
  hadComment: boolean,
  repository: string,
): string | null {
  const games = newGames(files, existing);
  const outOfScope = games.length > 0 ? filesOutOfScope(files, games) : [];
  if (outOfScope.length === 0) {
    return hadComment ? `${MARKER}\nThis pull request now stays within its scope. Thank you!` : null;
  }
  // Names come from the pull request: in a code block, with nothing that could close it.
  const list = outOfScope.map((name) => name.replace(/[`\r\n]/g, "?")).join("\n");
  return `${MARKER}
Thank you for adding a game! A pull request that adds a game leaves the core of the app alone, so that each can be reviewed and tested by itself. These files are outside its scope:

\`\`\`text
${list}
\`\`\`

Please move those changes to a pull request of their own, which comes first. [How to split it](https://github.com/${repository}/blob/HEAD/docs/adding-a-game.md#when-the-core-has-to-change).`;
}

function api(args: string[], input?: object): string {
  return execFileSync("gh", ["api", ...args, ...(input ? ["--input", "-"] : [])], {
    encoding: "utf8",
    input: input && JSON.stringify(input),
  });
}

/** Every item of a list, one JSON value per line. */
function list<T>(path: string, fields: string): T[] {
  return api(["--paginate", path, "--jq", `.[] | ${fields}`])
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}

function main() {
  const { REPOSITORY, PR_NUMBER } = process.env;
  if (!REPOSITORY || !/^\d+$/.test(PR_NUMBER ?? "")) throw new Error("REPOSITORY and PR_NUMBER are needed");
  const repo = `repos/${REPOSITORY}`;
  const files = list<ChangedFile>(`${repo}/pulls/${PR_NUMBER}/files`, "{filename, status, previous_filename}");
  const comments = list<{ id: number; body: string; login: string }>(
    `${repo}/issues/${PR_NUMBER}/comments`,
    "{id, body, login: .user.login}",
  );
  const mine = comments.find((c) => c.login === "github-actions[bot]" && c.body.startsWith(MARKER));
  const folders = readdirSync(GAMES, { withFileTypes: true }).filter((e) => e.isDirectory());
  const text = comment(files, new Set(folders.map((e) => e.name)), mine !== undefined, REPOSITORY);
  if (text === null || text === mine?.body) return;
  if (mine) api(["-X", "PATCH", `${repo}/issues/comments/${mine.id}`], { body: text });
  else api(["-X", "POST", `${repo}/issues/${PR_NUMBER}/comments`], { body: text });
}

if (import.meta.main) main();

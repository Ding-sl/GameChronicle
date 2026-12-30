import { describe, expect, it } from "vitest";
import { comment, filesOutOfScope, newGames, type ChangedFile } from "../scripts/gamePr";

const EXISTING = new Set(["skyrim", "example"]);
const added = (filename: string): ChangedFile => ({ filename, status: "added" });
const modified = (filename: string): ChangedFile => ({ filename, status: "modified" });
const commentOn = (files: ChangedFile[], hadComment = false) => comment(files, EXISTING, hadComment, "someone/app");

/** What a pull request that adds a game may hold. */
const GAME = [
  added("src/core/games/newgame/index.ts"),
  added("src/core/games/newgame/saveFile.ts"),
  modified("src/core/games/index.ts"),
  added("tests/newGame.test.ts"),
  added("docs/new-game.md"),
  added("docs/games/new-game.md"),
  modified("docs/games/README.md"),
  modified("docs/games/README.fr.md"),
  added("third-party/newhash.txt"),
  modified("README.md"),
  modified("CHANGELOG.md"),
  modified("docs/user-guide.md"),
];

describe("game pull requests", () => {
  it("knows a new game by its folder", () => {
    expect(newGames(GAME, EXISTING)).toEqual(["newgame"]);
    expect(newGames([modified("src/core/games/skyrim/index.ts"), modified("src/core/games/lz4.ts")], EXISTING)).toEqual([]);
  });

  it("says nothing of a game that keeps to its scope, nor of any other pull request", () => {
    expect(commentOn(GAME)).toBeNull();
    expect(commentOn([modified("src/core/types.ts"), modified("src/core/games/skyrim/index.ts")])).toBeNull();
  });

  it("lists what belongs in another pull request", () => {
    const core = [
      modified("src/core/types.ts"),
      modified("src/core/games/lz4.ts"),
      added("src/core/games/shared.ts"),
      modified("src/core/games/skyrim/index.ts"),
      modified("tests/timeline.test.ts"),
      modified("docs/architecture.md"),
      modified("package.json"),
      { filename: "tests/skyrim.test.ts", status: "removed" },
    ];
    expect(filesOutOfScope([...GAME, ...core], ["newgame"])).toEqual(core.map((f) => f.filename));
    expect(commentOn([...GAME, modified("src/core/types.ts")])).toContain("```text\nsrc/core/types.ts\n```");
  });

  it("counts a file taken from the core", () => {
    const moved = { filename: "src/core/games/newgame/lz4.ts", status: "renamed", previous_filename: "src/core/games/lz4.ts" };
    expect(filesOutOfScope([moved], ["newgame"])).toEqual([moved.filename]);
  });

  it("takes its remark back once the pull request is in order", () => {
    expect(commentOn(GAME, true)).toContain("within its scope");
  });

  it("keeps a file's name inside the code block", () => {
    expect(commentOn([...GAME, added("src/```\nother.ts")])).toContain("src/????other.ts");
  });
});

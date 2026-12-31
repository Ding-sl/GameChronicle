# Game Chronicle

## Reviewing pull requests

**Adding a game.** When a pull request creates a folder in `src/core/games/`, it adds a
game, and it must leave the core of the app alone. It may only contain:

- files of that new folder;
- changes to `src/core/games/index.ts`, `README.md`, `CHANGELOG.md` and
  `docs/user-guide.md`, to list the game;
- `docs/games/`, written by `npm run game-pages`;
- new files in `tests/`, `docs/` and `third-party/`.

If it changes or adds anything else, say so in a review comment on each of those files: the
change is outside the scope of the pull request and goes in a separate one, opened first.
Point to `docs/adding-a-game.md`. This includes the modules of other games, the tools
shared between games (files directly in `src/core/games/`), `src/core/types.ts`,
`src-tauri/`, `src/ui/`, existing tests and new dependencies.

A pull request that does not create such a folder is not concerned, even when it changes
an existing game's module.

**Every pull request.** Point out:

- personal data: saves, character names, access keys, file paths holding a user name, what
  someone has installed or how they play;
- content taken from a game: texts, images, data tables (a list of proper names is
  accepted when the game's files cannot be read: `docs/adding-a-game.md`);
- anything that writes to a game's folder;
- a game's module importing from `src/ui`, `src/io`, Tauri or Node, instead of
  going through the `Io` interface;
- new network access from the app (the maintainer's scripts under `scripts/` may
  reach the repository), or a Rust command that runs a program or accepts any path.

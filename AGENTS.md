# Instructions for coding agents

Game Chronicle is a Windows desktop app that reads a game's saves and has a language model
tell the playthrough as episodes. Tauri 2 (a thin Rust layer), React 19, TypeScript.

Read [CONTRIBUTING.md](CONTRIBUTING.md) first, then the document that matches the task:

| Task | Document |
| --- | --- |
| Anything in the core, the prompts or the storage | [docs/architecture.md](docs/architecture.md) |
| A new game | [docs/adding-a-game.md](docs/adding-a-game.md) |
| A supported game | its own file in [docs/](docs/); when what it reads changes, its `coverage.ts`, then `npm run game-pages` |
| The interface | [docs/accessibility.md](docs/accessibility.md) |
| The Rust layer, the network, access keys | [SECURITY.md](SECURITY.md) |

## Rules that come before the task

1. **Privacy.** Nothing about the person you work for may end up in a file, a commit
   message, an issue or a pull request: names, email addresses, folder paths, what they have
   installed, saves, character names, or anything from their chronicles and notes. This
   holds for what you read while testing: describe the format, never their file. Tests use
   made-up data (character "Brynja", id `0A1B2C3D`).
2. **Accessibility.** Keyboard, screen reader, contrast, zoom and reduced motion keep
   working after every interface change.
3. **No invented story facts.** A recap only says what its sources say. Improve it with
   more data from the saves rather than with a cleverer prompt.
4. **Game folders are read-only.** The app copies saves to its backup folder and works on
   the copies.
5. **The player's notes and tasks are theirs.** No update rewrites or deletes them.
6. **The security model holds.** No new network access from the app, no tools for the model,
   no wider Rust command, no looser content security policy, no output of the model shown as
   HTML.

If a task seems to need breaking one of these, stop and say so.

## Ask the person first

- Before you push, open a pull request or an issue, or post a comment: they read and test
  what goes out in their name.
- Before you add a dependency, a Rust command or a Tauri permission.
- Before `npm run smoke` and `npm run tauri dev`: both open the app on their own data, and
  some scenarios make calls that their writing service may charge for.

Never simulate the keyboard or the mouse of their desktop: `scripts/smoke.mjs` drives the
page through the DevTools protocol.

## Branches

Work goes on branches made from `develop`, named `feat/…`, `fix/…`…, and pull requests are
opened against `develop`, not `main` which GitHub offers. Their title, `type: description`,
decides the next version ([CONTRIBUTING.md](CONTRIBUTING.md#pull-requests)). A change
players will notice gets a line under "Unreleased" in `CHANGELOG.md`. Never change a version
number yourself. `main` only moves when a version is released. Never push to either: both change through pull
requests, which only the maintainer merges.

## Checks

Run these before you call a task finished, and report what failed:

```bash
npm test
npm run typecheck
npm run privacy          # must report nothing; it cannot judge a sentence, so reread yours
npm run contrast         # after a change of colours
cargo test --locked      # in src-tauri, after a change in Rust
```

Markdown passes markdownlint (`.markdownlint-cli2.jsonc`).

## Where things are

| Folder | What it holds |
| --- | --- |
| `src/core/` | all the logic, which runs in the app, the command line and the tests |
| `src/core/games/<game>/` | everything that knows about one game, behind `GameModule` (`src/core/types.ts`) |
| `src/core/games/example/` | a module to copy |
| `src/io/`, `scripts/nodeIo.ts` | the two implementations of `Io`, for the app and for Node |
| `src/ui/` | React screens |
| `src/ui/i18n/` | the interface texts, in six languages |
| `src-tauri/src/` | Rust commands |
| `tests/` | vitest |

## Conventions

- `src/core/` imports nothing from Node, Tauri, `src/ui/` or `src/io/`: files and models go
  through `Io`.
- What is specific to a game stays in its folder. A pull request that adds a game changes
  nothing in the core; what the game needs there goes in another one, first.
- A new interface text goes in all six files of `src/ui/i18n/`; `fr.ts` is the reference and
  the type. Say which languages you are unsure of.
- An error the user may see is an `AppError` code, which the interface translates.
- A reader that does without something it could not read calls `warn()`
  (`src/core/warnings.ts`), not `console.warn`; its message holds nothing personal.
- A failed read never changes an episode's hash: leave the save out of `readProgress`, or
  mark it `isDialogueUnreadable`.
- `PROMPT_VERSION` rewrites every stored episode of every user when it goes up. Change it
  only if the existing texts have to be rewritten, and say so in the pull request.
  `STATUS_PROMPT_VERSION` and `CHAPTER_PROMPT_VERSION` do the same for their own texts.
- Nothing may depend on the language model used.
- The fields `version`, `game` and `store` of the issue forms are filled in by the app: keep
  their ids.
- Code, comments, documentation and commit messages are in English; commits follow
  `type: description`. A comment says why the code is so, not who asked for it.

## Pitfalls

- `@tauri-apps/api` and the `tauri` crate must stay on the same minor version, or the build
  fails with "mismatched Tauri packages".
- The content security policy needs `connect-src ipc: http://ipc.localhost`: without it
  Tauri still works, through a slower path that returns binary data as arrays of numbers.
- On Windows, run vitest from a path whose drive letter is in upper case.
- The command line has no Oodle decompression: Galactic Racer shows no dialogue there, and
  Mass Effect no missions.

# Contributing

Bug reports, game requests and pull requests are welcome. For anything larger than a fix,
open an issue first, so that we agree on it before you write code.

## Never post personal data

Issues, pull requests and commits are public. Never include saves, chronicles, exports,
character names, access keys, files taken from a game, or paths holding your Windows user
name. Tests use made-up data only (character "Brynja", id `0A1B2C3D`).

`npm run privacy` looks for the most common leaks before you commit. List your own private
words, one per line, in `privacy-terms.local.txt`: git ignores that file.

## Development

Requirements: Windows, Node 24, Rust 1.91 with the MSVC build tools, WebView2 and, to write
recaps, Claude Code signed in or another
[writing service](docs/user-guide.md#writing-service).

Fork the repository on GitHub, then get the sources and a branch made from `develop`:

```bash
git clone https://github.com/<you>/GameChronicle.git
cd GameChronicle
git remote add upstream https://github.com/Ding-sl/GameChronicle.git
git fetch upstream
git switch -c feat/my-change upstream/develop
npm install
```

Then:

```bash
npm test                       # vitest
npm run typecheck
npm run tauri dev              # app with hot reload
npx tauri build --no-bundle    # release exe
npx tauri build                # release exe and the NSIS installer (downloads NSIS once)
npm run smoke -- a11y          # drive the release exe: inspect | a11y | hub | trash | screens | control | settings | gamesettings | about | quickaccess | settingssearch | notifications | services | diagnostics | stop | todos | language | appearance
npm run contrast               # WCAG contrast of the palette
npm run privacy                # no personal or machine data in files git would commit

# Same core from the command line (no window):
npm run cli -- characters
npm run cli -- episodes <characterId>
npm run cli -- transcript <characterId> <n>
npm run cli -- update <characterId> [--full] [--data <dir>]
npm run cli -- episodes slot-0 --game control-resonant   # another game than Skyrim
npm run cli -- episodes kliff --game crimson-desert
npm run cli -- episodes shade --game star-wars-galactic-racer   # no dialogue from Node (no Oodle)
npm run cli -- characters --game mass-effect-legendary-edition  # no missions from Node (no Oodle)
```

The app in development and the smoke scenarios run on your own app data, and the
scenarios `stop` and `diagnostics` make real calls to the writing service.

Stack: Tauri 2 (Rust layer limited to file access, launching `claude`, calling the chosen
writing server, the "Save as" and "Open" dialogs, checking whether the game runs, the
recycle bin, reading an executable's icon and decompressing Oodle blocks of a game's
archive), React 19, Lucide icons, TypeScript; game logic lives in `src/core` and runs in
both the app and Node.

## Branches and pull requests

- `develop` is where the work happens: branch from it, and open pull requests against it.
  GitHub offers `main` as the base of a pull request: change it to `develop`.
- `main` holds the released versions only. It is the branch GitHub shows, so that its pages
  match the version players download.

Both change through pull requests only, the maintainer's included, and only the maintainer
merges them.

### Pull requests

1. Name your branch after the kind of change: `feat/new-game`, `fix/empty-notes`.
2. Title the pull request `type: description`. The title becomes its only commit on
   `develop`, and tells which version comes next.
3. If players will notice the change, tell them so in one line under "Unreleased" in
   [CHANGELOG.md](CHANGELOG.md).
4. The tests and the title are checked; both have to pass.

| Type | What it is | Next version |
| --- | --- | --- |
| `feat` | a new game, a new feature | minor |
| `fix`, `perf` | something repaired, or faster | patch |
| `refactor`, `docs`, `test`, `chore`, `ci` | nothing players can see | none |
| any type followed by `!` | players' existing data no longer reads as it is | major |

### Versions

Numbers follow [Semantic Versioning](https://semver.org), `major.minor.patch`. What must not
break between two major versions is the players' data: chronicles, notes, tasks, settings
and exports. Before 1.0.0, a minor version may break it.

## Rules

- **Privacy comes first**: nothing about you or anyone else, your PC or your playthroughs
  ([above](#never-post-personal-data)).
- **So does accessibility**: keyboard, screen reader, contrast, zoom and reduced motion
  keep working ([docs/accessibility.md](docs/accessibility.md)).
- **Never invent story facts**: a recap only says what its sources say.
- **Game folders are read-only.**
- **User notes are never rewritten.**
- **The security model holds**: no new network access from the app, no tools for the
  model, no wider Rust command ([SECURITY.md](SECURITY.md)).
- Interface texts exist in six languages (`src/ui/i18n/`). If you do not speak one of them,
  say so in the pull request.
- Code, comments and docs are in English.

## Adding a game

[docs/adding-a-game.md](docs/adding-a-game.md) takes you from getting the sources to sending
the pull request, with a module to copy. Two rules matter most:

- A module reads the player's own files and never includes any of the game's: no texts, no
  images, no data tables. A list of proper names is accepted when the game's files cannot be
  read ([the rule](docs/adding-a-game.md#before-you-start)).
- **A pull request that adds a game does not change the core of the app.** If your game
  needs it to, open a separate pull request for that part first. What counts as the core is
  [in the guide](docs/adding-a-game.md#send-the-pull-request).

## Releases

For the maintainer.

1. On a branch made from `develop`, run `npm run release`. It works out the next version
   from the pull requests merged since the last one, writes it wherever it is needed and
   dates the changelog. `npm run release -- 1.0.0` sets the number instead.
2. Open a pull request to `develop`, titled `chore: release 0.2.0`, and merge it.
3. Open one from `develop` to `main`, with the same title, and merge it with a merge commit:
   the two branches keep the same history.
4. Push a tag named after the version:

   ```bash
   git fetch origin
   git tag v0.2.0 origin/main
   git push origin v0.2.0
   ```

5. GitHub builds the installer and drafts the release, with what the changelog says of it.
   Try the installer, then publish.

An urgent fix goes to `develop` like any other change. If `develop` holds something that is
not ready, branch from `main` instead, bring the fix over (`git cherry-pick`), follow the
steps above with a pull request to `main`, then bring the new version back to `develop`.

A published version is never changed: the next one corrects it. Never upload an installer built on your own PC: the compiler writes your Windows user name into it.

## Documentation

- [CHANGELOG.md](CHANGELOG.md): what each version changes for players.
- [docs/user-guide.md](docs/user-guide.md): how the app is used, its data and settings.
- [docs/architecture.md](docs/architecture.md): update flow, episode rules, prompts,
  storage, Rust commands.
- [docs/adding-a-game.md](docs/adding-a-game.md): writing a game's module, from the sources
  to the pull request.
- [docs/games/](docs/games/README.md): what each game's story tells and leaves out, for players.
  Written by `npm run game-pages` from the modules: never edit it by hand.
- One file per game in [docs/](docs/), such as [docs/skyrim.md](docs/skyrim.md): the
  game's files, how they are read, known gaps.
- [docs/accessibility.md](docs/accessibility.md): rules, checks, current state, backlog.
- [AGENTS.md](AGENTS.md): instructions for coding agents. Yours should read it; you stay
  responsible for what you send, so read it and try it first.

## Licence of contributions

By contributing, you agree to publish your work under the
[GPL, version 3 or later](LICENSE).

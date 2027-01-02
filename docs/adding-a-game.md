# Adding a game

How to teach Game Chronicle to read a new game, from getting the sources to sending the
pull request. A game is a *module*: a folder of TypeScript files that reads the player's
saves and hands the app what it needs. The rest of the app does not know which game it is
dealing with.

## Before you start

- **Check that it is possible.** The saves, or files next to them, must tell what
  happened: quests, choices, dialogue, places. A game that only saves a position and an
  inventory has no story to tell.
- **Open an [issue](../../../issues/new/choose)** to say that you are working on it, and
  what you found in the saves. If they are encrypted, or if the app's core seems to need a
  change, let us talk about it there first.
- **Nothing from the game goes in the repository**: no text, image, data table or save.
  The module reads the player's own files, on their PC. One exception: when the game's own files
  cannot be read, a list of proper names (bosses, places, items) with the numbers the save gives
  them, and nothing more. It comes from a source whose licence allows it, credited in
  [third-party/](../third-party/README.md).
- **Nothing from you either**: no character name, save or path holding your Windows user
  name. See [CONTRIBUTING.md](../CONTRIBUTING.md#never-post-personal-data).

## Get the sources

You need what [CONTRIBUTING.md](../CONTRIBUTING.md#development) lists. Fork the repository
on GitHub, then:

```bash
git clone https://github.com/<you>/GameChronicle.git
cd GameChronicle
git remote add upstream https://github.com/Ding-sl/GameChronicle.git
git fetch upstream
git switch -c my-game upstream/develop
npm install
npm test
npm run tauri dev
```

`npm run tauri dev` uses the same data folder as the installed app: your chronicles, notes
and settings. Export the games you care about first ("Data backup" in a game's settings),
and close the installed app.

## Study the saves

Find the answers before writing the module. They decide everything else.

| Question | Why it matters |
| --- | --- |
| Where are the saves, and what are their files called? | The default folder, found from the user's home folder or through Steam, never written out in full. |
| Does the game overwrite them? | If so, the story can only be told from the copies the app makes. |
| What identifies a playthrough? | A character, a slot, a profile: one "partie" in the app. |
| When was it saved, and after how much play? | Episodes are cut by play session. Without a playtime, a clock of the game that only moves forward will do. A playtime worked out for a save that cannot be read is marked `isPlaytimeEstimated`: it places the save, and is not shown as time played. |
| What has the player done? | Dialogue, quest journal, or facts such as "quest completed": the matter of the story. |
| Where are the names? | A save often holds numbers only; the names are in the game's archives, read on the player's PC. |

Compare a copy of a save before and after doing one thing in the game, and look for
existing tools or documentation of the format. Credit what you use, and check that its
licence is compatible with the GPL. Keep your experiments out of the repository.

## Write the module

Copy [src/core/games/example/](../src/core/games/example/), a small module for a made-up
game, into `src/core/games/<game>/`. It is complete and tested
([tests/exampleGame.test.ts](../tests/exampleGame.test.ts)), but not registered, so it
never shows in the app. Then register yours in
[src/core/games/index.ts](../src/core/games/index.ts).

Every module is a `GameModule`, described in [src/core/types.ts](../src/core/types.ts):

| Member | Role |
| --- | --- |
| `id`, `name`, `tagline` | The id names the game in the user's data: it can never change. |
| `coverage` | What the story tells and what it leaves out, for the player (`src/core/coverage.ts`). |
| `settingFields`, `resolveFolders` | The folders the user can set, and the ones in effect. An option turned on or off has `kind: "switch"` and is read with `isSwitchOn` (`src/core/gameSettings.ts`). |
| `detect` | Whether the game seems to be on this PC. |
| `listCharacters` | The playthroughs found. |
| `backup`, `backupFolders` | Copies the new saves, with `copySave`; the folders these copies are in. |
| `unneededCopies` (optional) | The copies the story does without, for the [clean-up](architecture.md#clean-up). Leave it out when the story needs them all; see [below](#a-game-whose-copies-can-be-cleaned-up). |
| `loadCharacter` | One playthrough's saves, in the order they were made, with their dialogue if there is any. |
| `readProgress` (optional) | What each save says the player has done. |
| `readJournals` (optional) | The quest journal in each save, for the quest panel. |
| `readDeaths` (optional) | The characters dead in each save, so that the story does not present them as alive. |
| `processNames` (optional) | The game's executables, to update the story when it closes. |
| `steamAppIds`, `installDir` (optional) | To recognize the game and find its image. |
| `isOwnExe` (optional) | Whether an executable of that name is this game's, when another game has the same: an earlier one of the series for instance. |

Rules a module must keep:

- **Read only.** It never writes to the game's folders. `backup` copies saves to the
  app's own folder, and leaves alone a file the game may still be writing.
- **A copy is whole, or not made.** Give `copySave` (`src/core/games/copySave.ts`) the entry
  `listDir` returned: it answers false, and writes nothing, when the game has replaced the file
  since. Count that save as skipped, the next backup takes it. Compare the size of a copy already
  there with the save's: another one was cut short, and is made again. For a save made of several
  files, stop at the first false, and copy last the file that tells the save is complete.
- **Everything goes through `Io`.** No import from Node, Tauri, `src/ui` or `src/io`: the
  module also runs in the command line and in the tests.
- **Never invent.** What the save does not say, the story must not say. Leave out what you
  are not sure you understand.
- **A save it cannot read is left out**, with a call to `warn()`, which the diagnostics
  show: never half-read. Its message holds nothing personal.
- **Stable ids.** A progress item's `id` stays the same from one save to the next: that is
  how the app knows what is new in an episode.
- **Progress texts are in English**, one line each, with the game's own names in the
  writing language when the game's files give them. When they do not, use the official name in
  the writing language if you could check it, else the English one: never a translation of your own.
- **Every text the player sees is in six languages.** If you do not speak one, say so in
  the pull request.

Tools shared by the modules are in `src/core/games/`: Steam folders (`steam.ts`),
decompression (`lz4.ts` for blocks and frames, `zlib.ts`, `zstd.ts`), XML (`xml.ts`), files that keep
what was read from one start to the next (`cacheFile.ts`), the
saves, archives and texts of Unreal Engine games (`unreal/`, see
[unreal-engine.md](unreal-engine.md)), and what Bethesda's games have in common
(`bethesda/`: plugins, texts, references to forms). `Io` also decompresses Oodle blocks.

### A game whose copies can be cleaned up

`unneededCopies` deletes the player's files, so every doubt means keeping them:

- name only copies no episode, quest, death nor place depends on, now or once more is played;
- a save of the game that cannot be read or identified may be the one of any copy: throw. Never
  take it for one the game no longer has;
- every read that fails without stopping calls `warn()`: the core then removes nothing;
- what the module keeps in memory stays in the module, never in a variable of the file: the check
  makes the module anew to read the copies again;
- texts of the game, if it needs any, are read in the `language` it is given;
- `liveSavesDir` is in one of the folders of `resolveFolders`: nothing inside those is ever removed,
  nor what a link in them leads to. The setting of the install folder is named `gameDir`: it is the
  only one where links are not looked for;
- a playthrough may have thousands of saves: do not compare each one with all the others.

The recycle bin command does not trust the module. In the backup folder, it only
takes the names listed in `src-tauri/src/copies.rs`, where each game has one entry: its id, the names
of the copies that may go (`unneeded`) and those of its other copies (`kept`), of which only what an
interrupted copy left may go. A name is written as its path from the backup folder:

```text
playline{n}/{w}_{s}.whs
```

| In a name | Stands for |
| --- | --- |
| `{n}` | digits; `{n:14}`, exactly 14 of them (any of these can have a length) |
| `{s}` | a time in seconds: 10 digits |
| `{a}` | letters |
| `{w}` | letters, digits, `_` and `-` |
| `{hex}`, `{HEX}` | hexadecimal digits, in lower or upper case |
| `{id}` | 8 hexadecimal digits in upper case, the same each time |
| `{name}` | anything within one name: only for what the player or the game may name freely |
| `{HEX?}` | the same, or nothing (any of these can end with `?`) |
| `{save\|lobby}` | one of these words |

Be as narrow as the regular expression your module knows its copies with, and add to the tests of
that file each name `backup` gives, and some close to them that it never gives. This entry is a
change to the core ([below](#when-the-core-has-to-change)). A game without an entry works, but
what an interrupted copy left stays.

## Try it

Write tests as you go, with made-up saves (character "Brynja", id `0A1B2C3D`): build small
files in the format, as the other modules' fixtures do.

```bash
npm test
npm run typecheck
npm run cli -- characters --game <id>
npm run cli -- episodes <characterId> --game <id>
npm run cli -- transcript <characterId> <n> --game <id>   # what the model gets for episode n
```

Read the transcript closely: if an episode's is thin or puzzling, its story will be too.
Then try your own saves in the app, with the game installed elsewhere than in the default
folder if you can, and run the diagnostics in the settings.

## Document it

- `docs/<game>.md`: the files, how they are read, what makes a partie and an episode, what
  is left out. See [crimson-desert.md](crimson-desert.md).
- `coverage`, in the module: what the story tells, what the saves do not hold, what the app does
  not read yet, and what is good to know. It shows on the game's page in the app, and
  `npm run game-pages` writes the pages of [docs/games/](games/README.md) from it, in English and
  in French; `npm test` fails when they are missing or out of date. No test can tell whether it is
  true: "not in the saves" is for what you have looked for, and what you have not checked is said
  so. Update it whenever the module reads something more.
- The game's line in the [README](../README.md#supported-games), and its folders in the
  [user guide](user-guide.md#data).
- A line under "Unreleased" in the [changelog](../CHANGELOG.md).

## Send the pull request

Run `npm test`, `npm run typecheck` and `npm run privacy`, push your branch to your fork
and open the pull request against `develop` (GitHub offers `main`), titled
`feat: read <game>`.

One pull request adds one game, **and does not touch the core of the app**. It may contain:

| Files | Change |
| --- | --- |
| `src/core/games/<game>/` | anything |
| `src/core/games/index.ts`, `README.md`, `CHANGELOG.md`, `docs/user-guide.md` | the lines that list the game |
| `docs/games/README.md`, `docs/games/README.fr.md` | as `npm run game-pages` writes them |
| `tests/`, `docs/`, `third-party/` | new files |

Everything else is the core: the other games' modules, the tools shared between games,
`src/core/types.ts`, the interface, the Rust code, dependencies. If the pull request
changes any of it, a comment lists the files to move.

### When the core has to change

A game sometimes needs something the app does not have yet, such as a new kind of fact or
a decompression. That part goes first, in a pull request of its own that says which game
needs it:

```bash
git fetch upstream
git switch -c core-for-my-game upstream/develop
# change the core alone, with its tests, then push and open the first pull request
```

Once it is merged, put your game on top of it and open the second one:

```bash
git fetch upstream
git switch my-game
git rebase upstream/develop
git push --force-with-lease
```

The core change must be worth having for any game, and the other modules must still work:
make new members of `GameModule` optional.

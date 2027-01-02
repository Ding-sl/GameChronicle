# Architecture

## Overview

```text
 React UI (src/ui)                       Node CLI (scripts/cli.ts)
        |                                         |
        +----------- src/core (TypeScript) -------+
                     |            |
              GameModule      Io interface
   (skyrim, control, crimson, |              \
    galacticracer, masseffect)|               \
                              |               \
                 src/io/tauriIo.ts        scripts/nodeIo.ts
                              |
                 src-tauri/src/lib.rs (Rust commands)
                    |                     |
             file system           claude.exe -p (Claude Code),
                                   or the writing server the user chose
```

All logic lives in `src/core` and is plain TypeScript with no Tauri dependency, so the
same code runs in the app, in the CLI and in vitest. Side effects go through the `Io`
interface (`src/core/io.ts`).

## Update flow

`updateChronicle(io, game, characterId, options)` in `src/core/chronicle.ts`:

1. **Backup**: `game.backup()` copies the character's new save files and history files. A file the
   game replaces meanwhile is left for the next backup (`copySave`).
2. **Snapshot**: the current `chronicle.json` is kept in memory.
3. **Load**: `loadView()` asks the game module for every known save and its dialogue
   history, builds the episodes (`timeline.ts`), adds the quest journal before and after
   each one when the module has `readJournals` (the last save of the previous episode and
   of this one; optional, a failure only drops it), the game progress that appeared during
   each one when it has `readProgress` (same saves, same rule; texts in the writing
   language), the characters who died during each one and those dead at its end when it has
   `readDeaths` (same saves; optional too), reads the stored texts and notes, and computes for each episode a
   `sourceHash`. An episode whose progress or dialogue could not be read is marked
   `isUnreadable`.
4. **Write**: for each episode whose stored hash differs (all of them when `full`), except
   the unreadable ones, in chronological order, call the writing service with the episode prompt plus what came before (the
   summaries of earlier chapters, then the previous episodes of the current chapter) and
   the user's notes. Before the first episode of a chapter, the complete chapter before it
   gets its summary if it needs one. Save `chronicle.json` after each text.
5. **Status**: if anything changed and the last episode is readable, write "Statut" (where the player is and the open
   threads) from all summaries plus the last session's transcript and the threads the
   player removed. A full update leaves these out and, once "Statut" is written, forgets them.
   An update that follows a correction (`isCorrectionOnly`) skips the backup and the episodes:
   it writes the summaries that the corrected episodes' chapters already had, then "Statut".
6. **Stop**: if the `AbortSignal` fires, the running Claude process is killed
   (`cancel_claude`) or the request to the server dropped (`cancel_server_chat`), the snapshot is written back, and `UpdateCancelled` is thrown.

The update runs on "Mettre à jour", and when a chronicle opens and when the game closes while
the chronicle is open (`watchGames` checks the `processNames` of the enabled games every 15 s, then
waits `AFTER_EXIT_MS`, so that the backup no longer takes the last save for one being written; a game
started again meanwhile is not updated; one watch for the whole app, which changes of the settings do
not start again: it only checks at once then, and when a chronicle opens). The
last two only write for a game whose automatic update is on (`autoUpdateGames` in the
config, `isAutoUpdated` in `src/core/activation.ts`, off by default); for the others
they only copy the saves (`isBackupOnly`), without a notification or a Stop button, and the
screen counts the episodes left to write (`countEpisodesToWrite`; a note edited changes its
episode's hash at once, `withEpisodeNote`; the count also goes to the live region). Updates
asked while another runs (a copy, the app's own update, or the game closing during any
update) run once it ends, merged into one
that does all they asked. With a model that runs on this PC, an automatic update stops
after the backup while the game runs (`isBackupOnly`, step `postponed`), checked as it
starts, also after waiting its turn: the writing waits until it closes. An update the player
asks for, from the chronicle or the icon, always writes.

The app also runs updates of its own (`src/ui/useBackgroundUpdates.ts`), whatever the
screen: every enabled game is watched the same way, and when one closes, the party of its
latest save is updated (`latestParty` in `src/core/background.ts`), unless it is the one on
screen, which updates itself. Its texts are written only when its chronicle has at least one
episode and the game's automatic update is on; otherwise its saves are only copied, in
silence: a first chronicle is only written from its screen. The notification area icon's
"Mettre à jour" writes for the game played last (`lastPlayedGame`), if its chronicle has
begun (`backgroundParty`), through the chronicle on screen when it shows that party
(`ChronicleHandle`). The queue holds one request per game: the icon's and a closed game's
make one, which writes if the chronicle has begun and copies the saves otherwise. One update at a time: these wait for the chronicle's
own update and for imports, and the chronicle on screen waits for them (an update asked
or started there meanwhile runs once they end, and says so; its buttons stay enabled, so the
focus stays on them); they lock navigation like it and show
in `BackgroundBar`; a party being written this way opens once it is done. The icon's tooltip
follows whichever update runs. "Quitter" during an import quits once the import has ended.

Every update, the chronicle's own or the app's, also has a Windows notification
(`src/ui/updateNotice.ts`, started by `useUpdateNotices`), fed by the same `Progress`
events, while the window is out of view (`document.visibilityState` and
`document.hasFocus()`): the start with a progress bar, then the end or the failure under
the same tag, which replaces it; a stopped update's notification is taken away. The start
also shows when the window loses focus or is hidden between two steps (`blur`,
`visibilitychange`), since a step may last minutes. The end says how many episodes were
written, rewritten ones included. Which of
the three kinds show is set in `config.json` (`notifications`, `src/core/notices.ts`, all on
by default). A click brings the window back and opens the party's chronicle, unless an
update or an import holds the navigation.

`Progress` events (`backup`, `episode`, `chapter`, `status`, `postponed`, `done`) drive the UI; the work screen
appears only from `episode` on, so updates with nothing to write stay discreet. `done`
gives what was written and the update's wall-clock duration, shown in the status line
("3 épisodes rédigés en 1 min 05 s") when something was written. The cost Claude Code
reports is not shown: with a subscription it is an API-price equivalent, not a charge.

## Episodes (src/core/timeline.ts)

| Step | Rule |
| --- | --- |
| Canonical branch | Walking back from the latest save, keep a save only if its playtime is not above the playtime of every later kept save. Saves of a branch abandoned by reloading drop out. Games without playtime give an in-game clock instead (`gameClockSec`); a save whose clock could not be read is kept. |
| Sessions | Two consecutive canonical saves are in the same session while `real time between them − playtime between them ≤ 20 min` (`SESSION_BREAK_MS`); without playtime, while they are less than 20 min apart. |
| Reload-only sessions | Skipped when they add under 2 min of playtime (or of the in-game clock) (`MIN_EPISODE_PLAYTIME_SEC`) and no dialogue. One whose dialogue cannot be read is skipped too, unless it has a text or a note, or its playtime is unknown or estimated: it would change the number of every later episode while the game's files are missing. The next episode then waits until the files can be read. |
| Dialogue attribution | Entries come from the latest canonical history (cumulative). Each entry goes to the first canonical save whose history already contains it. Loading an older save gives up the lines that came after it: they are missing from the later saves only. While the newest save cannot be read, the episode of the last lines read keeps its text, as they may be such lines; without a text, it is written. |
| Episode id | File name of the session's first save; stable as long as the session start does not change. |

## Rewriting rules

`sourceHash = sha256({ PROMPT_VERSION, save files, dialogue entry keys, note })`.

- A failed read never rewrites anything: an
  episode whose progress or dialogue could not be read, or whose previous save could not,
  is left as it is, even by "Tout régénérer", until it can be. The chronicle says so.
- New saves in the last session change its hash: the last episode is rewritten.
- Editing a note marks its episode outdated (badge "à mettre à jour"); it is rewritten at
  the next update and the model treats the note as authoritative.
- Bumping `PROMPT_VERSION` rewrites everything at the next update.
- A chapter hash covers its episodes' hashes and `CHAPTER_PROMPT_VERSION`; bumping the
  latter rewrites the chapter summaries alone.
- The status hash covers every episode hash and `STATUS_PROMPT_VERSION`; bumping the
  latter rewrites "Statut" alone (one Claude call).
- A rewritten episode's previous text goes to its history (5 kept). Restoring one makes it
  current with the episode's current hash, so it stays until the material changes.
- A text corrected by the player (`correctEpisode`, `withCorrection` in `history.ts`) is
  stored with a copy in `correction`. While both are the same (`isPlayerText`) and no save,
  dialogue or note changed (`isMaterialNew`), no update rewrites it, not even "Tout
  régénérer" (`isKeptCorrection`) nor a new `PROMPT_VERSION`: each text records the
  `promptVersion` of its hash, so the two kinds of change can be told apart. A correction
  keeps the hash of the text the player started from: a session played before it and not told
  yet, or told by an update while they were typing, still counts as new.
- Once there is new material, the episode is written again from `correction`, given as
  authoritative, and keeps it for the next rewrites. Restoring a version from before the
  correction drops it.
- The chapter and status hashes also cover the text of an episode that has a `correction`,
  so a correction makes both outdated.
- Deaths ([below](#prompts-srccorepromptsts)) are not part of the hash: each text records
  the ids of those it was written with (`deaths`), and is outdated once its episode has one
  it does not know; "Statut" likewise, for the dead who have spoken. Deaths that can no
  longer be read or named, after a mod is removed for instance, so rewrite nothing. A text
  corrected by the player stays as it is, and a restored version is taken to know them. The
  chapter and status hashes cover the recorded ids.
- The writing language is not part of the hash: changing it leaves existing texts in their
  language (each stored text records it) and only new or rewritten texts use the new one;
  "Tout régénérer" rewrites everything in it.

## Prompts (src/core/prompts.ts)

- One system prompt, written in English and built by `systemPrompt(language)` for the
  writing language: second person with the form of address of that language ("tu", "ты",
  "tú", "você"…), past tense, brevity, no invented events, identify NPCs from content and
  voice/quest hints, notes are authoritative, newer episodes win over older ones. Proper
  names stay as the game wrote them unless the model is certain of the official name in the
  writing language. The episode and status prompts repeat the language in their last line.
- Episode output schema: `{ title, summary }` (40 to 90 words).
- Chapters (`src/core/chapters.ts`): ten episodes each, complete once an episode follows.
  A complete chapter is summed up in `{ title, summary }` (60 to 120 words) from its
  episodes and the earlier chapter summaries; that summary replaces its episodes in later
  prompts.
- Character creation: the first episode, when it has no dialogue and nobody died, gets an instruction to
  write one sentence (the adventure begins) and no quest changes, since the quests in the
  journal at that point are started by the game and its mods on their own.
- Corrected episodes: their text is followed, wherever it is given as what came before, by a
  line saying that its facts are authoritative. The other prompts are unchanged.
- Places without a name are absent from `SaveInfo.location` and from the prompts.
- Status output schema: `{ whereNow, openThreads[] }`. With a quest journal, at most 3
  threads, only leads from the dialogue that the journal does not cover (its quests are
  shown in the side panel); without one, at most 6 quests and leads. The core cuts the
  list to that maximum (`maxOpenThreads`).
- Removed threads: the status prompt lists the last 30 the player removed and asks not to
  give them again, even in other words. One removed before the last session began may come
  back if that session clearly brings it up (`mayComeBack`). Without any, the prompt is
  unchanged. `keepThreads` then drops the others when the model gives them word for word, and
  `restoreThreads` no longer counts as removed those that came back.
- Transcripts: player lines prefixed with `You:`, NPC headers with the in-game date, the
  place when it changes, the speaker name or form id, and a hint `[voice type · quest id]`
  derived from the voice file path. Names and places come from the game module (for
  Skyrim, [skyrim.md](skyrim.md#real-names)); the prompt tells the model they are exact. Repeated lines and identical consecutive entries are dropped; capped at
  60,000 characters per call.
- Quest journal ([skyrim.md](skyrim.md#quest-journal)), authoritative for the model:
  the episode prompt lists what started, got a new objective, was completed or stopped
  during the session (`formatQuestChanges`); the status prompt gives the active quests
  with their current objectives and the names of finished ones (`formatJournal`), and
  asks for threads it does not cover. Journals are not part of `sourceHash`, so a
  journal that cannot be read never triggers a rewrite.
- Game progress (for CONTROL Resonant
  [control-resonant.md](control-resonant.md#progress), for Crimson Desert
  [crimson-desert.md](crimson-desert.md#progress), for Galactic Racer
  [galactic-racer.md](galactic-racer.md#progress), for Mass Effect
  [mass-effect.md](mass-effect.md#progress)): items `{ id, text, detail?,
  isOngoing? }` per save. The episode prompt lists the items new during the session
  (`formatProgress`), with the game's official text under each when there is one; the
  status prompt gives the ongoing ones, unless a quest journal already does. Their ids are part of `sourceHash` (only for games
  with progress, so other games' hashes are unchanged). For such games the system prompt
  names the progress as material and asks to retell official texts without quoting them.
- Deaths (for Skyrim, [skyrim.md](skyrim.md#deaths)): `{ id, name, isByPlayer, hasSpoken }`
  per save. The episode prompt lists those of the session and the status prompt those of the
  characters who have spoken, who could be taken for waiting (`formatDeaths`); neither
  prompt changes when there are none. The player's victims are to be told. The others are
  given so that the text does not present them as waiting, with the instruction not to
  reveal a death the player may not know of. They stay out of what a server's model sums up
  first, so they always reach it whole.
- Levels are optional (CONTROL Resonant, Crimson Desert, Galactic Racer and The Long Dark have none):
  prompts and interface leave them out. A level lower than the one before (the next game
  of a series) starts the episode at its own first level. So is the playtime (Crimson Desert, Galactic
  Racer and The Long Dark have none): episodes then have no
  duration. A transcript header without date nor place has no bracket.
- Dialogue language: `loadCharacter` receives the writing language, for games whose lines
  come from the game's texts rather than from the saves (Galactic Racer); only entry keys
  make the hashes. `readJournals` receives it too, for quest names that come from the
  game's texts (Mass Effect).

## Writing services (src/core/services.ts, writer.ts, server.ts)

`resolveWriter(config)` gives the `Writer` in use: Claude and its model, or a server with
its address, model and context size.
`writeTask` has one text written by it.

- **Claude** gets the whole request in one call (next section).
- **A server** (LM Studio, Ollama, OpenAI, Mistral, OpenRouter or any other that speaks
  OpenAI's API) goes through `askServer`: `POST <address>/chat/completions`, with the JSON
  schema enforced, else only described, else with the instructions in the user's message.
  The simplest way each server and model needed is remembered until the app closes.
  `findAnswer` finds the JSON in the answer (after a model's thinking, inside a code
  block…) and checks its fields; one more request if it is not there.
- **Too long for the model**: the request is
  measured first; the oldest story goes, then the material is summed up part by part
  (`digestPrompt`) and the text written from the notes.
- `listServerModels` lists the models, with their context size when the server tells it.

The access key never reaches the page: Rust reads it from Windows' credential store when
it sends a request. The Node CLI uses the service of the config too, without a key.

## Claude Code call

`claude -p --output-format json --model <model> --tools "" --no-session-persistence
--strict-mcp-config --system-prompt <…> --json-schema <…>`, the prompt on stdin. The
structured result is read from the JSON field `structured_output`. The Rust side looks for
`%USERPROFILE%\.local\bin\claude.exe` first (a GUI app may not have it on its PATH) and
starts it without a console window. It uses the user's Claude subscription; no API key.

## Diagnostics (src/core/diagnostics.ts)

`runDiagnostics` checks the writing service (Claude: version, then one real call stopped
after 30 s; a server: one real call stopped after 120 s, since it may have to load the
model), the app's own files, then each enabled game: folders, newest copied save, and the partie
played last through `loadView`. It gets a read-only `Io`, without what was kept of the saves
(`cacheFile.ts`), and new game modules. Each check
is `{ status, info }`; the interface turns `info` into a sentence (`diagnosticText.ts`)
and `diagnosticsReport.ts` into the text to copy, without personal data.

A failure a reader does without (a save, names, quests) is reported with
`warn(area, message, error, subject?)` from `src/core/warnings.ts`: the console keeps it
and the diagnostics show it. `message` must hold nothing personal.

## Storage (src/core/store.ts)

| File | Content |
| --- | --- |
| `%APPDATA%\dev.local.gamechronicle\config.json` | `enabledGames` and `seenGames`, `removedGames` and `hiddenInstalledGames`, `manualGames` (`name`, `path`), `lastCharacter` per game, `model` (Claude's), `service` and `servers` (`url`, `model`, `contextTokens`, `confirmedFor` per server; keys are in Windows' credential store), `gameSettings` (path overrides and switches, `on` or `off`, per game), `uiLanguage`, `writingLanguage`, `theme` (`system`, `light`, `dark`), `palette` (`gold`, `frost`, `forest`, `blood`), `textSize` (50, 75, 100, 115, 130, 150) |
| `…\<gameId>\<characterId>\chronicle.json` | `episodes[id] = { title, summary, sourceHash, generatedAt, language, model, promptVersion, correction?, deaths? }` (`correction`: the player's `{ title, summary }`; `deaths`: ids of those it was written with), `status` (same `language` and `deaths`), `chapters[number]` (same fields as an episode), `history[id]` = up to 5 earlier texts of the episode, newest first |
| `…\<gameId>\<characterId>\notes.json` | `{ [episodeId]: text }`, never written by the update |
| `…\.window-state.json` | window size, position, maximized state (window-state plugin) |
| `…\cache\skyrim-se-names.json` | resolved NPC, place and quest names, objective texts; rebuilt when the game's plugins, archives or translations change ([skyrim.md](skyrim.md#data-folder-and-cache)) |
| `…\cache\skyrim-se-journals-<characterId>.json` | raw quest states per save read, never invalidated ([skyrim.md](skyrim.md#cache)) |
| `…\cache\skyrim-se-deaths-<characterId>.json` | dead actors per save read, never invalidated ([skyrim.md](skyrim.md#deaths)) |
| `…\cache\control-resonant-facts.json` | CONTROL Resonant fact names by key, harvested from the game's level bundles; rebuilt when its archives change ([control-resonant.md](control-resonant.md#world-facts)) |
| `…\cache\baldurs-gate-3-stories-<campaign>.read.json` | story of each save read, while its file stays the same ([baldurs-gate-3.md](baldurs-gate-3.md#cache)) |
| `…\cache\elden-ring-saves.read.json` | characters of each save read, while its file stays the same ([elden-ring.md](elden-ring.md#cache)) |
| `…\elden-ring\ids.json` | the id given to each Elden Ring character, by the states it was seen in; never changed for a known state ([elden-ring.md](elden-ring.md#ids)) |
| `…\<gameId>\<characterId>\todos.json` | `{ items: [{ id, text, episodeId?, createdAt, doneAt? }] }`, never written by the update |
| `…\<gameId>\<characterId>\dismissed.json` | `{ items: [{ text, language?, dismissedAt, isByTask?, restoredAt? }] }`, the open threads removed from "Statut"; an update marks those a later session brought back, a full one empties the list |
| `…\import-backups\<gameId>\safety-<1-5>.json` | the game's data as it was before an import replaced or merged it, five slots overwritten in turn |

A game's data (chronicles, notes, tasks and removed threads of all its characters) can be exported to one
JSON file and imported back from the game's settings screen (`src/core/transfer.ts`):
import adds new characters and replaces, merges or skips the existing ones, after a
safety copy. Saves and paths are never part of it.

Deleting a game (`src/core/removal.ts`) sends to
the recycle bin its folder, its import safety copies and its `cache\<gameId>-*` files,
and on request the save copy folders its module reports (`backupFolders`); then its
settings and default character leave the config and it is listed as removed.

Writes are atomic (temporary file then rename). Notes whose episode id no longer exists
are shown under "Notes sans épisode", never deleted. A task whose episode no longer
exists keeps its `episodeId` and shows "épisode introuvable" until the user links it
again. A malformed `todos.json` or `dismissed.json` stops the screen with an error instead
of being replaced.

### Clean-up

"Nettoyer les copies", in a game's settings, sends to the recycle bin the save copies the story
does without (`src/core/cleanup.ts`). It runs on that button only.

1. **Candidates**: the module's `unneededCopies` names them, one playthrough at a time, with the
   game's own folder of saves. A game without this member needs all its copies. One that is not in
   the module's backup folders, or that the guard below would refuse, drops the whole playthrough.
2. **Not copied again**: the next backup is simulated without the candidates, its writes kept in
   memory and its copies said to be done, for one that stops at the first failure to go through its
   whole list. If it would copy one again, the playthrough keeps them all.
3. **Proof**: the playthrough is loaded with and without the candidates, with the game's folder
   and without it, as when the game is uninstalled. Everything must be the same: the episodes and
   their order, their hashes, quests, deaths, places and playtime, the journal and the saves
   before each episode. The window gets its turn before each of these readings. Only the number of
   saves behind an episode may fall. A difference, an error or an episode that cannot be read
   drops the whole playthrough, and the app says it could not check it. So does anything that
   could not be read on the way, a call to `warn()` during these steps, caches aside: optional
   material such as the quests is otherwise left out in silence, and would look the same. The list
   of the playthroughs is watched in the same way: one that cannot be listed is said not to be
   checked. So does a missing save folder of the game: its drive may not be there.
   Nothing already read counts: each plan, the one made again on confirmation included, makes the
   module anew (`CreateGame`) and leaves the caches on disk out, and the readings without the
   game's folder have a module of their own. What was read earlier, or of the game's own save,
   would otherwise stand in for a copy that can no longer be read. The language is that of the
   chronicles, for the module's names too.
4. **Leftovers**: `.tmp` files left by a copy interrupted more than a day ago go too, by the time in
   their name, when the guard knows the name before it as that of a copy.
5. **Agreement**: a dialog gives the number of files and their size. The plan is then worked out
   again: if its files, their sizes or what could not be checked are no longer those agreed to, the
   new one is shown and nothing has gone.
6. **Guard**: `move_to_trash` accepts a file of a backup folder, set by the user or not, only
   under the names the game's module gives to its copies, part by part. For the other copies of a
   game, only what an interruption left may go. These names are listed in
   `src-tauri/src/copies.rs` and nowhere else: `removable_copies` gives the plan the same answer
   beforehand. A path that goes through a link inside the app's data or a backup folder is refused,
   whatever goes: the file at its end would, and not the one that was checked. The backup folder
   itself may be a link.
7. **The game's own files**: a backup folder may overlap the folders of a game, whose saves then have
   the names and places of copies. Whatever the names, the guard refuses a path that is in one of
   these folders or holds one, links followed. It reads those the user set in `config.json`; the
   default ones, or found automatically, are not there: the page gives them (`resolveFolders`), and
   the plan leaves out by itself any file inside them. The folder of the saves, of a profile or of an
   account may itself be a link: the guard looks for links at any depth of these folders and refuses
   what they lead to as well. Only the install folders (`gameDir`, `gameDataDir`), which can be huge
   and hold no save, are not searched. When one of these places cannot be located, unless it is
   simply not there, nothing goes. All this also holds for the folders of copies that go with a
   deleted game.
   Each link is read before it is followed: one that leads to a share of another machine, by
   itself or through others, is left alone without contacting that machine.

Nothing else may update, copy, import or delete meanwhile (`held` in `App.tsx`).

## To-do list (src/core/todos.ts)

The player's own tasks for a character, optionally linked to an episode. Pure functions
(`createTodo`, `setTodoDone`, `updateTodo`, `removeTodo`, `splitTodos`, `parseTodos`);
`loadView` reads the list for display, nothing in the update flow writes it, and it is
never part of a prompt or a hash, so editing tasks never rewrites an episode. In the UI,
`useTodos` holds the list and chains saves so a quick series of changes always ends with
the latest list on disk.

## Removed threads (src/core/threads.ts)

The open threads the player removed from "Statut", because they are done, not worth picking
up or wrong. `visibleThreads` gives those the card, the Markdown export and the CLI show:
the ones written, without the removed ones, then the ones put back since the last writing.
Removing one calls nothing and is not part of the status hash: the next writing of "Statut"
takes it into account. The player and an update both write the list, so every change goes
through `changeDismissed` (`store.ts`), one after the other. An update changes it last: Stop
puts back the chronicle, not this list. In the UI, `useDismissedThreads` holds it.
Ticking off a task whose text is that of a shown thread removes the thread (`isByTask`),
and reopening the task puts it back; removing a thread never changes the to-do list.

## Languages (src/core/language.ts, src/ui/i18n)

Six languages: French, English, Simplified Chinese, Russian, Spanish, Brazilian
Portuguese (`LANGUAGES`, BCP 47 tags used as is for `lang` attributes and `Intl`).

- Two independent settings: `uiLanguage` (interface) and `writingLanguage` (recaps).
  Unset, the interface follows the system (`matchLanguage(navigator.languages)`, English
  when nothing matches) and the writing follows the interface (`resolveLanguages`).
- Interface texts live in `src/ui/i18n/<language>.ts`. `fr.ts` is the reference and
  defines the `Messages` type, so a missing entry in another language fails the
  typecheck. Entries with numbers are functions; plurals go through `Intl.PluralRules`
  (`plural.ts`). Components read them with `useI18n()`; dates use `Intl` with the
  interface language.
- Game modules give their own texts (`tagline`, setting labels and help) as `Localized`
  records, one entry per language.
- The core runs without a language: errors the user may see are `AppError`s carrying a
  code and data (`src/core/errors.ts`), turned into a sentence by `errorText()`.
  Technical messages (parsers, logs) stay in English.
- Generated texts carry their own `lang` (from the stored `language`, French for texts
  written before the setting existed), so a screen reader reads a French recap in French
  inside an English interface.

## Rust commands (src-tauri/src/lib.rs, claude.rs, server.rs, vault.rs, links.rs)

| Command | Role |
| --- | --- |
| `list_dir` | entries with size and mtime |
| `read_bytes` | raw bytes (optionally from an offset, optionally only N), returned as a binary IPC response |
| `write_text` | atomic write, creates folders; only inside the app data folder or a backup folder set in `config.json` (`backupRoot`), never a whole drive; unit-tested with `cargo test` |
| `copy_file` | atomic copy, creates folders; same destinations as `write_text`; copies nothing and returns false when the source is gone, in use or no longer as `list_dir` gave it (`seen`), before or after the copy; unit-tested with `cargo test` |
| `path_exists` | |
| `run_claude` | spawns Claude Code for one text (a model, the instructions, a JSON schema and the prompt, sent through stdin); its options are fixed in `claude.rs`, no tools and no MCP server; returns stdout/stderr/exit code; can be stopped by its id (`calls.rs`); unit-tested with `cargo test` |
| `claude_version` | `claude --version` |
| `cancel_claude` | `taskkill /T /F` on one call, at once or as it starts |
| `server_chat` | one request to `<address>/chat/completions` of the server the user chose, with its key; no redirect, 8 MB of answer at most; unit-tested with `cargo test` |
| `cancel_server_chat` | drops one of those requests, named by its call |
| `server_list` | GET of one of three fixed paths of that server: its models (`models`), or the models in memory (LM Studio, Ollama) |
| `set_server_key`, `has_server_key` | saves or removes a server's key in Windows' credential store (`vault.rs`), says whether there is one; never returns it |
| `is_process_running` | whether one of the given executable names runs (ToolHelp snapshot, read only) |
| `save_markdown_as` | Windows "Save as" dialog (`rfd`), writes the text where the user chose, returns the path or nothing |
| `save_json_as` | the same for a game's data export |
| `open_json_file` | Windows "Open" dialog for a JSON file, returns its text (64 MB at most) or nothing |
| `move_to_trash` | recycle bin (`SHFileOperationW` with undo); refuses the whole list unless every path exists and is inside the app data folder (not `config.json` and its neighbours; in its `backups` folder, no file but a save copy) or, in a backup folder set in `config.json`, a folder directly inside it or a save copy under one of that game's names (`copies.rs`), and none overlaps the games' own folders ([Clean-up](#clean-up)); unit-tested with `cargo test` |
| `removable_copies` | which of the given files `move_to_trash` would take as save copies; only looks |
| `read_game_registry` | no input; Steam's install folder, GOG's games, the executables Windows recognized as games, the programs of Windows' uninstall list with their install folder, and `%ProgramData%`, from fixed registry keys, read only |
| `pick_folder` | Windows folder picker (`rfd`), returns the chosen path or nothing; reads nothing |
| `exe_icon` | main icon of an existing `.exe` on a local drive (never started), as width, height and RGBA pixels in a binary IPC response; refuses any other path; unit-tested with `cargo test` |
| `open_folder` | shows an existing folder on a local drive in the Windows explorer (`ShellExecuteW`, `explore` verb); refuses files and network paths, so nothing can be started; unit-tested with `cargo test` |
| `open_link` | opens in the browser one of the pages of the project's GitHub repository, named and never given as an address, the component licences file next to the executable, or Windows' notification settings (`ms-settings:notifications`) (`links.rs`); unit-tested with `cargo test` |
| `has_component_licenses` | whether that file is there: only the installer brings it |
| `show_notification` | shows a Windows notification built in Rust from the page's texts: a title, a line, an optional progress bar, under a tag of letters, digits and dashes; text only, no image, address or button (`notifications.rs`). A click shows the window and sends the tag to the page (`notification` event); unit-tested with `cargo test` |
| `update_notification`, `hide_notification` | moves the progress bar of a notification, or takes one away, by its tag |
| `notification_state` | whether Windows shows the app's notifications (turned off for the app, for every app, by policy, or unavailable when the app was not started from its installed shortcut) |
| `set_tray` | shows the notification area icon with the page's texts (tooltip, Ouvrir, Mettre à jour, Quitter), or removes it; while it is there, the window's close button hides the window (`tray.rs`). Texts are cut to what Windows keeps; unit-tested with `cargo test` |
| `set_tray_tooltip` | the icon's tooltip: the app's name, then what the update under way is doing |
| `show_window`, `quit_app` | bring the window back; quit the app (the page asks first during an update) |
| `oodle_decompress` | raw bytes in (block count, each block's compressed and decompressed sizes, the blocks), the blocks decompressed out, in memory with the `oozextract` crate; no path, no file, sizes capped (Galactic Racer's texts, Mass Effect's packages); unit-tested with `cargo test` |

The window's size, position and maximized state are restored at launch by
`tauri-plugin-window-state`, registered on the Rust side only. `tauri-plugin-single-instance`,
registered first, makes a second launch bring the running app's window back (its arguments
are ignored), so two copies never write the same files. The icon's menu shows the window
itself; "Mettre à jour" and "Quitter" reach the page as a `tray` event.

Windows shows an app's notifications only through a Start menu shortcut that carries its
AppUserModelID; the installer's shortcut has the app's identifier, which `notifications.rs`
uses. A notification is built with the `windows` crate's WinRT API (the version Tauri
already depends on); its texts go into the XML as element text.

The window CSP is `default-src 'self'; connect-src ipc: http://ipc.localhost; …`.

## UI (src/ui)

- `App.tsx`: the games screen (its grid, or a game opened with its page or chronicle,
  `HubView`), the bottom menu (`BottomNav.tsx`:
  "Jeux" and "Paramètres", first landmark of the page), and the two settings overlays. The current screen stays mounted (hidden) under an overlay so
  closing it neither reloads nor re-runs an update. It always opens on the hub, and scans
  the installed games once per launch (`src/core/games/installed.ts`: games added by
  hand, Steam, Epic, GOG, Xbox, programs of Windows' uninstall list built with a known
  engine, Windows' recognized games, plus each module's `detect`), and again after a game
  is added or forgotten.
- `GameHub.tsx`: one screen per tab:
  Activés, Disponibles ("Nouveau" badge, "Pas trouvé sur ce PC" when it applies), Non
  pris en charge (installed games the app cannot read, with the images the scan can
  find), and Retirés, shown only when it holds a game. After an action the screen stays,
  the change is announced and focus goes to the game now at the same place. Each game
  whose install folder exists gets "Ouvrir dans l'explorateur" first
  (`installFolder` in `installed.ts`).
  Every screen ends with a "+ Ajouter un jeu" tile: folder picker, then
  `AddGameDialog.tsx` for the name; a game added by hand has "Retirer de la liste"
  instead of "Masquer".
  An unsupported game also has "Demander la prise en charge" (`RequestGameDialog.tsx`): a
  confirmation, then the game request form on GitHub.
  `src/core/activation.ts` holds the enabled list and its migration. "Supprimer" opens
  `DeleteGameDialog.tsx` (an alert dialog with what will be deleted, the save copies as
  an option and "Exporter d'abord"); deleted games and hidden unsupported names go to
  Retirés. Games show as wide banner tiles
  (image and title; the action icons appear over the blurred image on hover or focus) or
  as table rows (square icon of the size set in the appearance, title, icons). A "Trier"
  menu orders them by name either way or by last played (`src/core/gameOrder.ts`).
  `hubEntries.ts` builds each tab's games and their actions for the grid, the sidebar and
  the page. `GameArt.tsx` picks the image per place (`banner`, `icon`, `detail`, `hero`):
  a store image from the launcher's cache, else the executable's icon, else the game's
  initials (`src/core/games/artwork.ts`).
- `GameView.tsx`: a game opened from the grid, beside a sidebar with the games of its tab
  (filter by name, arrows to move, folding into a list button under 48 rem);
  `GameDetail.tsx`: the game's page (image, actions, its parties through
  `PartiesList.tsx`, what its story tells, details); choosing a partie opens its chronicle in the same panel. After an
  action the page follows the game to its new tab.
- `GameCoverage.tsx`: what a game's story tells and leaves out, from the `coverage` of its module
  (`src/core/coverage.ts`), which also makes the pages of [docs/games/](games/README.md).
- `BackupSpace.tsx`: in a game's settings, the space its save copies take and the button that cleans
  them up ([Clean-up](#clean-up)).
- `IconButton.tsx`: every secondary action is an icon whose accessible name stays on the
  button; its label shows in a tooltip on hover and keyboard focus, Escape hides it.
  Primary actions (Mettre à jour, Tout régénérer, Importer, dialog buttons) keep their
  text.
- `SettingsScreen.tsx`: app-wide settings only (interface and writing languages,
  appearance with the games view (banner or table) and the icon size, writing service), behind "Paramètres" in the menu. `useAppearance` applies the theme
  (`data-theme` on `<html>`, "system" follows Windows live), the colour palette
  (`data-palette`) and the text size (root font size).
- `ServerSettings.tsx`: in the settings, the address, key, model and context size of the
  server chosen. Saving one outside this PC asks for confirmation first.
- `About.tsx`: the "À propos" card at the bottom of the settings: version, licence and the
  project's pages.
- `SetupScreen.tsx`: at launch, when Claude Code is not found and no service was chosen:
  Claude, a model on this PC or an online service; leads to the settings.
- `GameSettingsScreen.tsx`: one game's settings, built from its `settingFields` (Skyrim:
  game folder in Documents, backup folder; the other games: save
  folder, install folder, backup folder; a field with `kind: "switch"` is a checkbox, above
  them, kept as `on` or `off`), opened by "Paramètres du jeu" on that game's
  hub tile, its page or its chronicle header. Settings specific to a game never go in the app-wide screen. Below
  them, `GameDataTransfer.tsx`: export and import of the game's data, with an import
  dialog listing the parties and the three modes.
- `ChronicleScreen.tsx`: auto update on mount, "Mettre à jour", "Tout régénérer" with a
  confirmation dialog, "Exporter" (Markdown built by `exportMarkdown.ts`, saved through
  the native dialog), work screen with Stop, the date of the last text written,
  "Statut", episodes newest first, and the game's Steam hero image as a band under
  the title when Steam has one. Ctrl+F focuses the search. A two-column layout: header, then a sidebar on the
  left (`SearchField.tsx`, `TableOfContents.tsx`, `QuestPanel.tsx`; the contents open and
  the quests collapsed by default) and the story on the right; one column, sidebar first, when the panel
  it sits in is under 52rem wide (a container query on `.game-panel` that follows the
  text size). A search
  (`src/core/search.ts`: case- and accent-insensitive, every word must appear) looks in
  episode titles, texts, places and notes and in chapter titles and summaries; it hides
  the other episodes and chapters, "Statut" and "À faire", and opens the results
  with the words marked (`Highlighted.tsx`). Links from the contents, quests and tasks
  clear the search before moving to their target.
- `QuestPanel.tsx`: "Quêtes en cours", the active quests at the last save
  (`activeQuests` in `src/core/journal.ts`, most recently advanced first); a quest opens
  a native modal `<dialog>` with its objectives and links to the episode since which it
  is in the journal and to the episode of its last progress.
- `ChapterSection.tsx`: once there are two chapters, episodes are grouped under them,
  newest first, only the latest open; a closed chapter shows its range and summary.
  Episode headings are then `h4`.
- `Modal.tsx`: the native modal `<dialog>` shared by the quest details and the
  confirmations.
- `EpisodeVersions.tsx`: "Versions précédentes (N)" on an episode card, a dialog listing
  the earlier texts with "Remettre cette version" (`restoreEpisodeVersion`).
- `EpisodeEditor.tsx`: the form that corrects an episode's title and story. What is typed is
  kept by `ChronicleScreen`, since the work screen of an update takes the cards away. Once
  saved, the screen runs an update of its own kind (`correction`), which waits its turn like
  the others and goes first.
- `EpisodeCard.tsx`: episode text, the date it was written, and its note (debounced
  autosave, 800 ms, and on blur), the tasks linked to the episode and a form to add one.
- `StatusCard.tsx`: "Statut", its open threads with "Ajouter aux tâches" and "Retirer", and
  the removed ones folded in a `details` with "Remettre".
- `JourneySection.tsx`: "Parcours", closed at first: the playthrough in short, a table with one row
  per episode and the places of the saves. `src/core/journey.ts` works it out from the episodes
  already loaded, once it is open: the durations are added up, and those the saves do not give are counted, not
  guessed. The period goes from the first episode's date to the last one's, not from a save to
  another: a module may date sessions older than any save known. A game that gives neither playtime, level nor place has no such section.
  A duration is shown, there, on the episode's card and in the Markdown export, only when the
  game's counter is known at both ends of the episode (`episodePlaytimeSec`): neither after a save
  without one, nor from an estimate (`isPlaytimeEstimated`), nor when the counter also has the
  hours of an earlier game that is not known (`isPlaytimeStartUnknown`). The prompt says nothing of
  one that is not known either. Estimates still cut the sessions, and these marks do not change the
  hashes: a text is not written again for its duration.
- `TodoSection.tsx`: "À faire" (open tasks, add form linked to the latest episode by
  default, done tasks folded in a `details`). `TodoList.tsx` renders a list of tasks with
  tick, edit, delete (inline confirmation) and moves focus to the next task when the
  focused one leaves the list; `TodoForm.tsx` is shared by every task form.

## Adding a game

See [adding-a-game.md](adding-a-game.md).

# Skyrim Special Edition module

Code: `src/core/games/skyrim/`. Findings below come from version 1.6.1170 of the game.

## Where things are

| What | Path |
| --- | --- |
| Saves | `Documents\My Games\Skyrim Special Edition\Saves\` and its subfolders |
| Active save folder | `SLocalSavePath` in `Skyrim.ini` (Vortex sets one subfolder per profile, e.g. `Saves\<profile id>\`) |
| Dialogue history | `Saves\DialogueHistory\<save base name>.json` (global, not per profile) |
| Conversation history | `Saves\ConversationHistory\<save base name>.json` (backed up, not read yet) |
| Backups | `<backupRoot>\<name>_<characterId>\{saves,DialogueHistory,ConversationHistory}`; `backupRoot` defaults to `%APPDATA%\dev.local.gamechronicle\backups\skyrim-se` |

The module scans `Saves` and every subfolder except `DialogueHistory`,
`ConversationHistory` and `PhotoMode`, so all profiles are covered.

## Save file names

```text
Quicksave0_0A1B2C3D_0_4272796E6A61_RiverwoodWorld_000230_20261201200000_3_1.ess
<kind><n>_<characterId>_<0|1>_<name in hex>_<cell EditorID>_<hhhhmm playtime>_<yyyymmddhhmmss>_<level>_<n>
```

- `characterId` is random per new game and stable across its saves.
- The name is hex-encoded (`4272796E6A61` = "Brynja"). Unnamed starts use "Player"
  (Alternate Perspective), listed apart as test runs.
- The cell is an EditorID (`Tamriel` = the open world, `APStartCell` = Alternate
  Perspective's start cell).
- Playtime: the last two digits are minutes, the rest hours (`000230` = 2 h 30).
- Each save comes with a `.skse` co-save.

## Save header (.ess)

```text
"TESV_SAVEGAME" | u32 header size | u32 version | u32 save number
wstring player name | u32 level | wstring location | wstring playtime "hhh.mm.ss"
wstring race EditorID | u16 sex | …
```

`wstring` = u16 length + bytes (Windows-1252 or UTF-8). The location is the translated
display name ("Rivebois"), or `???` for a place without a name
(Alternate Perspective's start cell). Only the first 1 KiB is read. For the place of
saves known only by name, see [Place names](#place-names).

## Rotation

Autosaves (3 slots) and the quicksave are overwritten by the game, but their dialogue
history file stays. The module therefore also lists saves known only from
`DialogueHistory\*.json` (name fields give time, playtime, level, cell), which keeps old
sessions in the timeline. The backup copies every new file, so nothing is lost when the
game rotates or the user deletes saves. A `.skse` co-save is copied only when its `.ess` is still
in the game's folder or already copied: the game leaves the co-saves of the saves it deletes, and
one alone cannot be loaded.

## Dialogue History (powerofthree, Nexus 114238)

```json
[
  {
    "time": 20107181200,
    "id": [66, 191, 158],
    "speaker": "Ralof",
    "loc": [64, 152, 104],
    "lines": [
      { "line": "<what the NPC says>", "wav": "Sound\\Voice\\Skyrim.esm\\MaleNord\\MQ102B__00012345_1.wav" },
      { "line": "<what the player chose>", "wav": "" }
    ]
  }
]
```

- The file is cumulative for the save's branch.
- `time`: era year (201), month index (07, 0-based: Last Seed), day, hour, minute.
  `gameDateLabel` renders "18 Last Seed 4E 201, 12:00" (English, like the prompt).
- `speaker` is often missing. `id` (speaker) and `loc` (place) are save RefIDs, resolved
  to names as described in [Real names](#real-names).
- Lines with an empty `wav` are the player's choices. The voice path gives a voice type and
  a quest/topic id (`MaleNord · MQ102B`), passed to the model as a hint.
- Encoding: UTF-8 normally; the reader falls back to Windows-1252.
- MCM settings of the mod control which dialogue kinds are recorded (scenes, combat,
  favours, detection, misc).

## Real names

Code: `names.ts` (resolution and cache), `bsa.ts`, `compression.ts`, `parseSaveTables` in
`saveFile.ts`, and the readers in `../bethesda/` (`plugin.ts`, `strings.ts`, `forms.ts`).
Runs inside `loadCharacter`; any failure leaves the transcript as Dialogue History recorded it.

### RefIDs

Three bytes; the top two bits give the kind, the other 22 bits the value.

| Kind | Meaning | Example |
| --- | --- | --- |
| 0 | 1-based index into the save's form id table | `000123` -> a form of a mod |
| 1 | object id in the first plugin (Skyrim.esm) | `42BF9E` -> `0002BF9E`, `RalofRef` |
| 2 | form created during play (`FF…`), no plugin record | `800ABC` |

The form id of kind 0 carries a load order index: `xx` into the save's plugin list, or
`FE` + 12-bit index into its light plugin list. The table only grows along a branch, so
the latest save (whole `.ess`) resolves every reference recorded before it.

### Save body (.ess)

```text
header (see above) … u32 screenshot width | u32 height | u16 compression (2 = LZ4)
screenshot: width * height * 4 bytes
u32 uncompressed size | u32 compressed size | LZ4 block
body: u8 form version | u32 plugin info size | u8 count + wstrings (plugins)
      u16 count + wstrings (light plugins, form version >= 78)
      file location table: u32 form id array count offset | u32 next table offset | …
```

Offsets in the file location table are relative to the uncompressed file: subtract the
bytes before the body (17 + header size + screenshot). The form id array is followed by
the visited worldspace array, then the table the second offset points to; the reader
checks that chain before trusting the table.

### From form to name

- Speakers are placed references (`ACHR`); their `NAME` is the base `NPC_`, whose `FULL`
  is the name. An NPC without `FULL` follows its template (`TPLT`).
- Places are `LCTN` records (`RiverwoodLocation` -> "Rivebois"); exterior wilderness
  cells have no name and are left out.
- Localized plugins (TES4 flag `0x80`: Skyrim.esm, the DLCs, Creation Club) store a
  string id in `FULL`. The table is `strings\<plugin>_<language>.strings`, looked up in
  `Data\Strings`, then `Skyrim - Interface.bsa`, then `<plugin>.bsa`. The language comes
  from `sLanguage` in `Skyrim.ini`.
- Mod translations installed through Dynamic String Distributor live in
  `Data\SKSE\Plugins\DynamicStringDistributor\<plugin>\*.json` (`form_id`
  `"00000801|Plugin.esp"`, `type` `"NPC_ FULL"`, `string`). The folder of the plugin that
  defines the record is read; a translation there wins over the plugin's text.
- A `speaker` recorded by Dialogue History always wins: NPCs Names Distributor renames
  generic NPCs during play, so their record name ("Shady Guard") is not what the game
  showed.
- Records overridden by later plugins are not followed: names come from the plugin that
  defines the record.

### Place names

A save's file name gives its cell as an EditorID; `loadCharacter` turns it into a
display name, in this order:

1. The header of any save made in that cell (`???` means the place has no name).
2. Otherwise (the `.ess` was rotated out, only the co-save and history remain), the `FULL`
   of the `CELL` or `WRLD` record defining that EditorID, through the same DSD and
   strings lookup as other names (`GameNames.placeNames`). Finding the record means
   scanning the plugins of `Data`, masters first, until every wanted EditorID is found:
   a few seconds with a long list of mods, once, since the result goes in
   the names cache (an EditorID found nowhere is cached as unnamed too).
3. A place without a name (`???`, or found in no plugin) is left out: not shown on the
   episode, not sent to the model. Without the game's data, the EditorID stays.

### Data folder and cache

The `gameDataDir` setting is empty by default; the module then reads Steam's
`steamapps\libraryfolders.vdf` (under the default Steam install folders) and takes the
first library holding `Skyrim Special Edition\Data\Skyrim.esm`. Without it, names stay
as recorded.

Resolved names are cached in `%APPDATA%\dev.local.gamechronicle\cache\skyrim-se-names.json`,
keyed by plugin and object id (and by EditorID for place names). The cache is dropped when the plugins
and the archives of `Data`, the loose tables of texts (name, size, date), the dates of the DSD folders or the
language change; a miss reads the plugins it needs (Skyrim.esm is about 240 MB) once.

A name or text that could not be read is not kept, and is looked for again the next time. So is one of
`<plugin>.bsa` read while `Skyrim - Interface.bsa` cannot be opened, held by another program for instance: the
one that comes first may say otherwise. A damaged archive reads the same until it changes, and the cache is
then dropped anyway.

A DSD file repaired in place leaves the date of its folder alone, and going through all of them each time
could take long: only those that could not be read whole are noted in the cache, with their size and date,
and looked at each time. The cache is dropped once one of them has changed.

### Archives (BSA 104/105)

```text
"BSA\0" | u32 version | u32 36 | u32 archive flags | u32 folders | u32 files
u32 folder names length | u32 file names length | u16 file flags | u16 padding
folder records (16 bytes, 24 in 105): u64 hash | u32 file count | … | offset
per folder: bzstring name | file records (u64 hash | u32 size | u32 offset)
file names: zstrings
```

Archive flag `0x4` compresses every file, bit `0x40000000` of a size inverts it; flag
`0x100` prefixes each file with its bstring path. Compressed files start with their u32
size, then an LZ4 frame (105) or zlib (104). Only the directory and the wanted file are
read (`Io.readBytes` with an offset). An archive shorter than its own list of files is refused, with a
warning: a file missing from it would pass for one it does not have.

## Quest journal

Code: `quests.ts` (`readQuestStates`, `nameQuests`, `readRawJournals`), names through
`GameNames` in `names.ts`; the module's `readJournals` serves the core, which reads the
save before and after each episode.

### Change forms

The file location table holds 10 u32: form id array count offset, next table offset,
global data tables 1 and 2 offsets, **change forms offset**, global data table 3 offset,
the counts of the three global data tables, **change form count**.

```text
change form (changeForms.ts): RefID (3 bytes, big-endian) | u32 change flags
             u8 type (low 6 bits; top 2 = width of the lengths: u8, u16, u32) | u8 version
             length | uncompressed length (0 = not compressed, else zlib) | data
quest (type 8), each part present when its change flag is set:
  u16 runtime flags                       (0x2)
  vsval count, u16 stage index + u8 flags (0x80000000; flag bit 1 = done)
  vsval count, u32 objective index + u32 state (0x20000000)
  run data, aliases… (not read)
vsval: the low 2 bits give the width (1, 2 or 4 bytes), value = raw >> 2
```

| Runtime flag | Meaning |
| --- | --- |
| `0x1` | enabled (running) |
| `0x2` | completed |
| `0x20` | shown in the HUD |
| `0x40` | failed |
| `0x800` | active (tracked) |

- Only quests whose objectives changed are kept: that leaves out technical quests.
- Status: completed (`0x2`), else ended when failed or no longer enabled (a freeform
  quest the player ended differently: neither enabled nor completed), else active.
- Objective state 1 is shown and in progress, 3 completed; 2 appears on objectives of
  stopped quests. Only state 1 objectives of active quests are given to the model.
- Texts: the quest's `FULL`, and per objective the `NNAM` that follows its `QOBJ` index
  (lstrings in localized plugins). DSD translates both (`"QUST FULL"`, and `"QUST NNAM"`
  with `index` = objective index). Placeholders filled at play time
  (`<Alias=RiverwoodFriend>`, `<Global=…>`) become "…".
- All quests are kept, mods included.

### Cache

`%APPDATA%\dev.local.gamechronicle\cache\skyrim-se-journals-<characterId>.json` keeps the
raw quests of each save read (plugin, object id, flags, objectives); a save never changes,
so entries are never invalidated. Names and objective texts go through the names cache.

## Deaths

Code: `deaths.ts` (`readDeadActors`, `nameDeaths`), `GameNames.properName` in `names.ts`; the
module's `readDeaths` serves the core, which reads the save before and after each episode.

Read from the change forms of actors (type 1), whose data starts with:

```text
initial data: 31 bytes for an actor created during play (RefID of kind 2)
              else 34 with change flag 0x8, 0x2000000 or 0x4000000 (cell changed, persistent)
              else 27 with 0x2 or 0x4 (moved)
              else nothing
vsval length + that many bytes   (0x4, physics)
u32
u32 actor state: bits 22 to 25 = 0010 (0x800000 under mask 0x3c00000) when dead
```

- The change flag of the life state (`0x400`) is set on every dead actor, but also on the
  player and on actors never met: only the state tells. Other values of these bits are not
  decoded, and count as alive.
- The initial data of a created actor ends with a flags byte at 27 and the RefID of its base
  at 28.
- Killer: a RefID further on, in a part whose place varies. It is found by what follows it, one
  byte of flags then `00 00 00 02 00 00 00 00 00 01 00 00 00 00 01 00 00 00 00`. `400014` is
  the player, 0 nobody known. Not found, or found twice, the killer counts as unknown.

Which deaths are kept:

- those of characters who have spoken, found by their RefID in the dialogue history of the
  same save, under the name recorded there if any;
- the player's victims with a name of their own: no other NPC of the plugin that defines them
  has it (a dungeon's boss, not a wolf), and no other victim kept in any save read either (one
  record placed several times is a kind of enemy). Counting the names of Skyrim.esm takes a second or
  so, once: the answer for each actor goes in the names cache;
- an actor created during play only if it has spoken under the name of its base: the game gives
  the RefID of a removed actor to another one.

The dead actors of each save go in
`%APPDATA%\dev.local.gamechronicle\cache\skyrim-se-deaths-<characterId>.json`, before any name
is looked up; like the quests, they never need to be read again.

## Clean-up

`cleanup.ts` and `unneededCopies` say which copies the story does without; the
[core](architecture.md#clean-up) then checks it before anything is offered. The dialogue histories
always stay: a save without its `.ess` is still in the timeline through its history.

- **`.skse`**: nothing reads them. One goes when its `.ess` is neither copied nor in the game's
  folder, or goes with it.
- **`.ess`**: only of a save whose history is copied and readable, whose header is readable, and
  which the game no longer has. The first and last saves of a session stay (the episode's id, its
  exact playtime, its quests and deaths), and so does the whole last session, which may go on.
- Without its `.ess`, a save's playtime comes from its name, to the minute. The `.ess` goes only
  when that changes neither the order nor the sessions, against each other save the rounding may
  concern (`savesWithoutEss`): a rounded playtime could otherwise drop a save, or cut a session in
  two, once an earlier save is loaded again.

Nothing is proposed without the game's Data folder: the names in the story come from it, so the
comparison would prove nothing.

One case is left. When the player loads an older save, the session it belongs to may come to end on
a save whose `.ess` has gone. That episode is then written again without its last quest changes and
deaths, as with a save rotated out before any backup.

## Known limits

- The character list does not scan the plugins: a latest save without a header would
  show its cell EditorID there.
- Journal log entries (the stage texts of the quest journal, `CNAM` in `.dlstrings`,
  length-prefixed strings; DSD translates them as `"QUST CNAM"` with the stage as
  `index`) are not read; the model gets quests
  and current objectives only. A stage may have several texts picked by conditions.
- A session whose last save was rotated out before any backup has no journal: its quest
  changes are left out of the prompt, and so are the deaths of the session and of the next one.
- Ordinary enemies have no name, or share it: the chronicle does not count them.
- The boss of a dungeon may be missed when its name is also that of another NPC; conversely, an
  ordinary enemy passes for somebody when no other NPC has its name. Removing a mod, or damaging one, may leave
  such a name to a single victim, whose episode is then written again once.
- Exploration without dialogue (dungeons) leaves only quest changes, locations, playtime and
  the victims with a name.

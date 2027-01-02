# Kingdom Come: Deliverance II

What the module in `src/core/games/kingdomcome2/` reads, and how. Formats were worked out on
the Steam version of the game (app 1771300) in December 2026, from the files themselves. The
container of the saves is also described by a community tool,
[KCD_2_SaveGAme_Editor](https://github.com/Mizkii/KCD_2_SaveGAme_Editor); no code was copied
from it.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Description of a save | real time, hours played, place | timeline, places |
| Quest tree of a save | dialogue sequences played, journal entries received | dialogue, progress, quests |
| Statistics of a save | quests completed and failed | quests |
| `Data\Scripts.pak` | quests, objectives, dialogues | who says what, in which quest |
| `Data\Tables.pak`, `Data\IPL_GameData.pak` | characters, rules giving the roles | names of the speakers |
| `Localization\<Language>_xml.pak` | texts | lines, journal, names, in the writing language |

The saves hold no text of the story: without the game's archives, the sessions are known but
their dialogue is marked as unreadable, and the episodes are left as they are.

## Saves

`%USERPROFILE%\Saved Games\kingdomcome2\saves\playline<n>\` holds one playthrough: `autosave<n>`,
`save<n>`, `permanent<n>` and `exit`, with the extension `.whs`. The game deletes its oldest
automatic saves as it makes new ones.

Little-endian:

| Part | Content |
| --- | --- |
| Description | u32 `FFFFFFFF`, u32 length, then XML |
| Blocks | u32 packed size, u32 size (32 KB at most), then a zlib stream; a packed size of `FFFFFFFF` means the block is stored as it is |
| Trailer | 64 bytes, starting with `0XBP` |

The description's first element, `C_SaveGameDescription`, has `SaveTime` (seconds since 1970)
and `UIDescription`, whose parts are separated by `|`: kind, save, quest, objective, place,
real time, date, hours played. The place is a text key: `location_…` for one with a name,
`ui_…` for a mere kind of place, which gives no place to the episode.

The decompressed blocks follow each other to make the state. Two parts of it are read:

- **Quest tree**, near the start: XML from `<Roots>` to `</Roots>`. The nodes are those of the
  [scripts](#scripts), named with an underscore before them:
  `<_Barbora><Nodes><_region><Nodes><_quest>…`. A dialogue holds
  `<Sequences><name LastUsedTime="…"/>`, an objective `<Logs><name UpdateTime="…"/>`. Times
  are in milliseconds, on a clock of the game that only orders events: to within a few seconds, and
  but for a few lines dated weeks ahead. `LastUsedTime` moves when a line is played again. The branch
  `open_world`, the generic lines, is passed over. Nothing leaves the tree but the lines of random
  encounters (the folders `eventPlaces`), which the game forgets when it uses their place again.
- **Finished quests**, among the statistics: `UniqueQuestsCompleted` and `UniqueQuestsFailed`,
  each a zero-ended name, 2 bytes, u32 size, u32 count, then as many zero-ended quest names.

Only the start of a file is read for the tree; the finished quests need all of it.

The backup keeps every save as `<backupRoot>\playline<n>\<save>_<seconds>.whs`, so the history
survives the game deleting or reusing its files. A save written in the last 15 seconds waits
for the next run. A copy of another size than its save is made again. A save whose description
is not understood is copied under the time of its file, as `<save>_<seconds>.unknown.whs`, for a
later version to read. A copy that cannot be opened leaves its whole episode as it is; without
its description, its hours played are estimated from the nearest save, which keeps the session
in one piece; they are not shown as time played. A damaged copy in the middle of a session does not hold its episode back: the saves
after it hold the same dialogue, but for an encounter the game would have forgotten in between. While
a copy cannot be opened, the episodes before it that tell an encounter the newest save no longer has
wait too: that copy may be the one to show that the encounter was given up.

## Scripts

The `.pak` archives are ordinary zip files, stored or deflated (`zip.ts`).

`Scripts.pak` holds one project, `Quests/Final/Barbora.xml`, and the folder of the same name.
Each file defines one thing: a folder, a quest, a dialogue. A definition lists:

- `Definitions`: the files of the definitions it holds, relative to its own. A file may have
  another name than its definition;
- `Nodes`: what the saves remember. The element is the name of the definition, `Name` that of
  the node, `Namespace="a.b"` tells to look for it in the definition b of a.

A path of the saves is followed node by node; a definition is looked up from the innermost one
out. Files are read as paths need them.

| Element | Content |
| --- | --- |
| `FaderDialog`, `ForcedDialog` | a conversation with the player |
| `Dialog` | lines called out in passing: left out |
| `Sequence` | in a dialogue, `Elements/Response` with a `Role` and a text id; may hold others, after a choice |
| `Quest` | `QuestName`, `Objectives` |
| `Objective` | `LocalizedName`, and `Logs`: the journal entries, `EnumLog` with a type (`Started`, `Updated`, `Completed`, `Canceled`) or `Log` for one that leaves the objective as it is |

The definitions under `open_world` and `utils` serve everywhere (arrests, baths, trade): their
dialogues are left out too.

## Texts

`text_ui_dialog.xml` has the lines, `text_ui_quest.xml` the quests, the journal and the places,
`text_ui_soul.xml` the characters. A row holds an id, the English text and the text in the
archive's language, which falls back on the English one. A text that is only `<…>` or
`<laughs>` is a note for the actors: whether there is one is told from the English text, so
that an episode holds the same in every language.

The tables are large: only the texts asked for are kept in memory. What was read of the archives
is dropped when one of them changes, as after an update of the game.

## Characters

A line only has a role. Its character comes from, in this order:

1. `skald_character.xml`: the main role of a character, and the text id of their name;
2. the rules of `Libs/Storm/roles/` in `IPL_GameData.pak`, which give roles to souls (the
   bodies in the world) by name; `soul.xml` and `soul__<quest>.xml` link a soul to a character.
   A role that several characters can play has no name;
3. `skald_character2role.xml`;
4. the character named `char_<role>`, without the suffix `_NPC` or `_PLAYER`.

The others go to the prompt as unnamed NPCs. The player speaks as `HENRY`, `HRAC` (whoever is
played) or `BOHUTA_PLAYER`: Father Godwin, played for parts of the story. A hint then says so,
and the two quests played as him from end to end say it in their journal entries.

## Episodes

- **Dialogue** (`story.ts`): one entry per sequence played, whose key is its path. Its time is
  the earliest one found in the saves, since a save only knows the last; those of a branch
  abandoned by loading an older save do not count. The quest is named
  when it changes, and again for each save, as an episode may start at any of them. An encounter the
  game has forgotten is taken from the saves before. Two saves that date the same thing at the same
  time tell one story up to there, so what came before it counts. What came after only does in the one
  save that the later one goes on from: when something else is missing, a time went back, or something
  new is dated before what has changed, an older save was loaded in between, and of the saves left,
  the one that shares the most counts.
- **Progress**: the journal entries, in the hero's own words, with their quest and objective.
  The entry that opens an objective is left out once the last one closes it: that one says it
  again, in the past.
- **Quest panel**: the quests the journal has entries for and the game gives a name to, with
  the objectives still open. They end when the save lists them as completed or failed.
- What happened before the oldest save left is told in the first episode.

The [clean-up of the copies](architecture.md#clean-up) removes the copies no episode is made from:
those of a branch abandoned by loading an older save, and those of a session where nothing was
played, once the game no longer has them. Every save of an episode stays: a conversation's time is
the earliest one found among them.

## Known gaps

- Lines called out in passing, greetings, trade and fights are left out.
- The deaths are not read.
- Only the Steam version was tried: the saves of the Xbox app are not looked for.
- A role without a name is an unnamed NPC, even when the game shows one on screen.
- A new playthrough in the folder of a deleted one would join its copies.
- When an older save is loaded and played for longer than what was given up, an encounter given up
  with it is still told if the saves cannot show it: nothing else was given up, or all of it was played
  again later than the encounter.
- When the saves cannot show which of two a save goes on from, the latest counts: an encounter that
  only the other one has is left out.
- A line dated weeks ahead may mislead when it is played again, given up, or shared: an encounter with
  nothing after it in its save may then be left out, or told although it was given up.

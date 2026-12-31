# Mortal Shell II

What the module in `src/core/games/mortalshell2/` reads, and how. Formats were worked out in
December 2026 from the game's own files (Unreal Engine 5.6); no code from other tools was
used.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Save `WorldState_<slot>.sav` | story tags, places, equipment, shell memories, deaths, level, playtime | dialogue, progress, timeline |
| Dialogue assets (IoStore archives) | the graph of each dialogue: lines, speakers, tags recorded | the lines a tag confirms |
| Records and tables (IoStore archives) | bosses, equipment, shell memories, places | their names |
| `Game.locres` (`.pak` archive) | the game's texts in each language | everything above, in the writing language |

The game overwrites its save as the player goes. It keeps up to three earlier states of each
slot beside it; further back, the history exists only through the app's copies.

## Saves

`%LOCALAPPDATA%\MortalShell2\Saved\SaveGames\` holds `WorldState_<slot>.sav` and the game's own
copies, `WorldState_Backup_<slot>_<n>.sav`. They are GVAS files of class
`/Script/Sparta.SpartaSaveGame`, read as described in [unreal-engine.md](unreal-engine.md#saves).

After the properties come a u32, a count, then that many objects: class name, GUID (16 bytes),
a u32, a byte, tagged properties, a u32. Those that are read:

| Object | Property | Content |
| --- | --- | --- |
| `BP_SpartaPlayerSaveObject_C` | `LastSaveDateTime` | when the save was made, in universal time |
| | `TotalPlayTimeSeconds` | playtime, New Game+ included |
| | `NewGamePlus` | number of the New Game+; absent in the first run |
| | `TotalDeaths` | the player's deaths, New Game+ included |
| | `UnlockedLandingAreas` | internal names of the places reached |
| | `CleansedLandingAreas` | those of them that were cleansed |
| | `EquipmentUnlockState` | tag of each weapon, sidearm, seal and shell, and whether it is unlocked |
| `BPSO_QuestLogComponent_C` | `NarrativeTags` | what the story recorded, in the order it happened (`Dialogue.Gorf.1stMeet`) |
| `BPSO_Progression_C` | `CurrentLevel` | level |
| `BPSO_ShellMemories_C` | `MemoriesWatched` | internal names of the shell memories seen |

The save's own property `ActorNames` holds the place where the player comes back
(`Sparta_Player`, `RespawnPlayerStart`): the place of the episode.

A property that is absent has its default value. One that is there and cannot be read, or is of
another type than expected, makes the whole save unreadable, rather than counting less. So does
a save with places reached and no story object.

## Archives

`MortalShell2\Content\Paks` holds `.pak` archives for the texts
([unreal-engine.md](unreal-engine.md#archives)) and IoStore archives, a `.utoc` index beside a
`.ucas` data file, for the assets (`ioStore.ts`). They are neither encrypted nor signed; an
archive that is, or that is split into several data files, is refused.

A `.utoc` holds a header of 144 bytes (magic `-==--==--==--==-`, header size at 20, then the
counts and sizes of what follows), the files' ids (12 bytes each), their offsets and sizes in
the decompressed data (5 bytes each, highest first), hash tables, the blocks (offset 5 bytes,
compressed size 3, size 3, method 1, lowest first), the names of the compression methods, then the
directory index: a mount point, folders and files as linked lists, and their names. Blocks are
of 64 KiB, stored as they are or compressed with Oodle, which `Io.decompressOodle`
decompresses. Only the blocks of the wanted files are read, close ones together.

An asset (`package.ts`) starts with its header size at 4, its export table at 32 and its names at
60. An export's properties carry no name: the module looks for the few things it
knows the form of.

- A name is its number in the asset's list, then a suffix number.
- A text is flags (u32), a kind, then its content. Kind 0: a namespace, a key of 32 hexadecimal
  digits and the original. Kind 11: a string table (name) and a key. Kind 255: empty.

Two string tables have their translations filed under another name:
`ST_Core_LandingAreaNames` under `ST_LandingAreaNames`, `ST_Dialogue_Gorf` under
`ST_GorfDialogues`.

## Dialogues

A `Dlg_*` asset is a graph of nodes (`dialogues.ts`). The root export lists the start nodes, then
the other ones; objects outside these lists are leftovers of the game's making. A
node holds, in this order, its texts (the speaker's name when the game shows one, the line),
who speaks (an internal name), optional conditions, an optional byte, optional events, a GUID,
its links, then the bytes `00 00 00 00 05 00`.

- A link is `80 0F 14` and the number of the node it leads to, or `80 0F 15` for node 0, then a
  condition count (always 0), a boolean, the text of the button and an argument count. A
  node without links ends the dialogue.
- A `DlgNode_Proxy` only leads to another node, its first property.
- An event is `80 13 FD 00 09` and an object of the asset, or `80 13 FC 00`, a participant, `09`
  and an object. With `01` in place of `00`, no object was chosen and none is written. End nodes
  and proxies may have events too. `BP_DE_AddNarrativeTag_C` and `BP_DE_AddGameplayTag_C` record
  a tag in the save.

A dialogue one part of which is not understood is left out, with a warning: a missing link
would make lines look certain. The saves that hold one of its tags are marked as unreadable, and
their episodes wait: another dialogue may seem to be the only one to record that tag.

### Which lines are told

The save does not say which lines were heard, only which tags were recorded. A line is told when
it is certain: every path from the start of the dialogue to an end that goes through a node
recording the tag also goes through the line. Lines of a branch the player may not have
taken are left out, and a tag that several dialogues record gives no line. The lines that lead to
the tag come first, then those that follow it, each group in the order of the graph.

Each tag makes one dialogue entry, keyed by the dialogue and the tag. A line that two tags
confirm is told once, with the first. The shell the player wears may answer: its lines are
marked `(the player's shell)`, and never as the player's own words, since the player does not
choose them.

Someone the game has no shown name for is told under the internal, English name.

## Names

- Bosses and equipment: the records `CD_*` (characters) and `ID_*` (items) hold a tag and the key
  of a name. A record also holds the tags of others: the name equal to the end of the tag wins,
  then the one most records agree on. A tag still in doubt has no name and is not told.
- Shell memories: `DT_ShellMemories` gives each one its shell and its title. The later parts of
  a memory have no title of their own and take the first part's.
- Places: the objects `BP_LandingArea*` of the world's map hold a place's internal name and the
  key of its text.

## Progress

`progress.ts` turns a save into progress items:

- each boss defeated: the game records the enemy's tag then;
- what the story recorded and no dialogue tells, under its internal label (`Grisha › Rescued`).
  Labels that tell nothing are left out: meetings, services opened, steps of a count, a
  character's name alone;
- each weapon, sidearm and seal obtained, each shell that can be inhabited;
- each shell memory relived, with its title;
- each place reached, and each one cleansed;
- the player's deaths since the start of the run (an item is new when the count changes);
- for a run that a New Game+ follows, that it reached its end. How the last fight and the ending
  went is not recorded, and the item says so. The saves that the last one adds too little to for an
  episode of its own have the item too;
- for a New Game+ of which the run just before is not known, that part of what it holds may come
  from an earlier run.

Boss and story items use the tags kept from the earlier saves, like the dialogues (see below).

## Parties and timeline

- A partie is a run of a save slot: `slot-0`, then `slot-0-ng1` for its first New Game+. A New
  Game+ replaces the run before in the same file.
- Another game started in the slot is told apart by its playtime: at least one hour less than the
  state before, and no more than the time passed since. Its parties are `slot-0-game2`,
  `slot-0-game2-ng1`, and so on.
- Every state known of a run, copied or still in the game's folder, is one save. The oldest one
  tells everything before it as a prologue; each later one, what was added since.
- The game takes some story tags back. Those of the earlier saves that lead to the last one are
  kept, so that no conversation told disappears.
- A New Game+ keeps the equipment, the memories, the level and part of the story tags. What was
  there at the end of the run before and is still there in the first save known of the new one is
  not told again; playtime and deaths are counted from the end of the run before. When no save of
  an earlier run is known, nothing is taken as kept.
- The app's copies are `<backupRoot>\<partie>\<seconds>-WorldState_<slot>.sav`, `<seconds>` being
  the time written in the save. A copy smaller than the live file was cut short: it is made again.
- A copy that cannot be read keeps its place in the timeline, by its name and folder, with an
  estimated playtime: its episode and the next one wait. While the file itself cannot be opened,
  its whole session waits, and so does a New Game+ that needs it to know what was kept.

## Known gaps

- What is said inside the shell memories is not told, only that they were relived.
- A dialogue left before its end is told up to its end: the save does not say where it stopped.
- Some places have no name in the world's map: they are not told.
- The game has no quest list in its saves: no quest panel.
- The order of events is known inside the story tags only: not for places, equipment and memories.
- From the command line, there is no Oodle decompression: the episodes are marked as unreadable.
- A game started over within an hour of play is not told apart from the one before it in the slot.
- A game update may change the save or archive formats; the readers then fail, and the episodes
  wait until the module is fixed.

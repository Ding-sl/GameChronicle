# Starfield

What the module in `src/core/games/starfield/` reads, and how. The layout of the saves comes
from [FORMAT.md](https://github.com/taosecurity/sf-save-reader) of sf-save-reader (taosecurity,
MIT), written for save version 153, and was checked on saves of earlier versions; what it
does not cover (places, lines said, perks) and the game's own files were worked out in December
2026. No code from other tools was used. What Starfield shares with Skyrim, plugins, texts and
references to forms, is read by `src/core/games/bethesda/`.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Saves `*.sfs` | lines said, quests, places, perks, counters | everything |
| `Data\Starfield.esm` and the other plugins | scenes, speakers, quests, names | conversations, journal, names |
| `Data\Starfield - Localization.ba2` and the archives of the other plugins | the texts in each language | all of it, in the writing language |

No mod is needed: the save keeps the list of the lines said, the player's own included.

## Saves

`Documents\My Games\Starfield\Saves` holds the saves of every character, named

```text
<kind><n>_<character id><mark><name in hexadecimal>_<hhhhmm>_<yyyymmddhhmmss>_<level>_<universe>_4.sfs
```

The date is in UTC. The mark is `_`, or `M` for a session played with mods. The universe is 0,
then one more for each passage through the Unity (New Game+).

### Container and header

`BCPS`, then at 0x08 the offset of the table of chunk sizes (u32 each), at 0x18 the first chunk, at 0x20
the unpacked size, at 0x30 the chunk size and at 0x38 the alignment of the chunks (u64 each). A
chunk is a zlib stream, or stored as is when it takes its full size and does not unpack to it. The app
refuses a file whose chunks do not give the announced size.

Unpacked: `SFS_SAVEGAME`, the header (size, engine version, save version, number, name, level,
location, playtime, race…), the load order, then 25 offsets and counts (u32). The save version must be
between 140 and 153: the others are refused, with a message in the diagnostics.

The load order has three lists: full plugins, light ones (`FE` in form ids, 12 bits per form) and medium ones
(`FD`, 16 bits per form).

### Change forms

A directory gives the types, in runs: a type (u8) and a count. Each record has a byte of flags for the fields
that follow (own version, change flags, references, strings, size), a reference to its form, the
references its data needs, in order, then the data. The records must end where the next part begins.

| Type | Record | Read |
| --- | --- | --- |
| 7 | INFO, a line | said when the change flag `0x40000000` is set |
| 8 | QUST, a quest | flags, stages done, objectives, what fills its roles, rank |
| 36 | LCTN, a place | hour of the first visit |
| 1 | ACHR, an actor | the player's one (`14` of Starfield.esm): its references hold the perks |

A quest's data has one block per change flag, in the order FORMAT.md gives; bit 24 is its rank
among the quests the player met. Objectives: 1 shown, 2 done, 3 done and shown, 4 failed, 5
failed and shown. A quest the game stopped without completing it counts as ended, whatever its
objectives. A record that does not end where it should is an error, never a quest without
news.

A place's data has, by change flag:

| Flag | Content |
| --- | --- |
| `0x1` | 6 bytes |
| `0x8000000` | 2 bytes |
| `0x1000000`, `0x10000000` | a count (vsval) each |
| `0x4000000` | 4 u32: hour of the last visit, a number, hour of the first visit, level |
| `0x2000000` | a count of values, one bit for each that is there, a f32 for each of these, a count |

The level is 0 for systems, orbits and the game's own cells: only the others are places the
player set foot in. A record that does not end exactly is left out.

The counters ("People Killed"…) are entry 1 of the first list of global data: indexes of their
names in the table of strings that follows the directory of types, then a category (u8) and a value
(u32) for each.

## The game's files

`Starfield.esm` takes 1.5 GB: only the groups needed are read, by their offset (`QUST`, about 45
MB, `NPC_`, `LCTN`, `PERK`). The records are those of Skyrim, but form ids inside a plugin
number the masters of each kind apart.

Texts are in `BTDX` archives (`ba2.ts`): `.strings` for names, `.dlstrings` for the journal and
`.ilstrings` for the lines. The game has no Russian: English is used. The English text alone says
whether there is something to tell, so the language never changes what an episode is made of.

What is found is kept by language in `cache/starfield-texts-<language>.json` of the app's data, until
the plugin or its archive changes. `cache/starfield-forms.json`, common to the languages, holds all that was
ever known, with the ids the episodes are made of. So the episodes told do not change:

- when a game update takes texts away or moves them: new texts replace the old ones, under the same ids;
- when a plugin is removed: what it said stays, in another language if it was never read in this one;
- when the writing language changes, before or after either of these.

Without the common file, it is made again from those of the languages. A plugin already gone the first
time it is looked for is left out, with a warning. A file that cannot be read, or whose records do not
end exactly where they should, is an error: the episodes wait, and only the subject of the warning, which
the copied diagnostics leave out, names the plugin.

Of a save, the record of a place, and for the dialogue that of a quest, which only orders the conversations,
is left out when it does not end where it should. `cache/` keeps how many were (`notUnderstood`), so that the
warning is given each time the save is used, not only the first.

### Conversations

A line (`INFO`) belongs to a topic, and a topic to a scene (`SCEN`) of a quest. In a scene, each action has a role, a
phase and topics: said by the role (`DATA`), or choices of the player (`ESCE`) and replies (`ESCS`), the n-th
choice going with the n-th reply. The role is one of the quest's aliases: a unique character
(`ALUA`), one made for the quest (`ALCO`), or the role of another quest. Role -2 is the player; -4
leaves it to the line (`ANAM`).

Told (`story.ts`):

- the scenes where a character with a name, of whom the game has only one, speaks, if the player answers or
  if the scene is of a quest of the journal;
- in these quests, the scenes where the player answers someone whose name was not found.

A scene may only pass this test some saves after its first lines: these wait, and are told with the lines
that made it pass, in the episode of the latter.

Left out: passers-by, radio, murals, audio logs, and the lines outside any scene, called out in
passing or in a fight.

### Quests

The keyword `QTYP` gives the kind of a quest:

| Kind | Told as |
| --- | --- |
| main, faction and side quests, and those without a kind that have objectives (companions') | journal entries and quest panel |
| activities | each one done, in a line; those under way together in the panel, by their objectives, as their names are internal |
| contracts (mission boards) | those under way, together in the panel; the save forgets the completed ones |

Quests named in brackets, and tutorials, are the game's own mechanisms. The journal entry of a stage is
told when the stage has only one, without conditions; stages that lead to the same entry count
once. Roles named in a text (`<Alias=Target>`) are replaced by what fills them in the save, or by "…".

## Episodes

- A partie is a character, by the id of the save names. Sessions are cut as for every game.
- The dialogue of an episode: a save says which lines were said, not when. They come save after
  save, then by the rank of their quest, by the name of their scene, and by phase. One entry holds
  what was said in a scene between two saves.
- The progress: background, traits and skills (without their rank), journal entries, activities done, places
  entered for the first time, and one line for what a few counters added during the session.
- Statistics, contracts and activities never take more than a line each.

### The Unity

The playthrough goes on in the next universe, and the episode of the passage says so. This has not been
checked on real saves, so the module works whether the game starts the lines and the quests over or
not:

- What was told stays: the dialogue is added up save after save, not taken from the last one.
- When more than half of what the last save of a universe held is gone from the first save of the next one,
  the story starts over there: what is said or done again is told again, under ids of its own
  (`universe1/…`). Otherwise only what is new is told. These two saves are looked for on purpose, as the
  last save of a session may already have it all again; while one of them is locked, the episodes from
  the passage on wait.
- When the playtime starts from zero, that of the universe before is added: these saves would pass for
  the return to an older one. It is worked out at each passage, as an older save may lead through the
  Unity again.

## What cannot be read

- A save the game holds, or that disappears meanwhile, makes the episode of its session and the next one wait.
- A damaged save, or one of an unknown version, only does so when it is the last of its session.
- Without the game's folder, what is already known is enough; anything new waits.

## Known limits

- Deaths, the companions' affinity, the powers and the rank of the skills are not read.
- The order of the scenes of a quest within a session is that of their names: most often that of the
  story, not always.
- Some roles have no name in the files read (a voice on the radio of the ship): the writing service gets the
  name of the role.
- The saves of the Xbox app are not looked for.
- Saves of version 153, a New Game+ and the Shattered Space expansion have not been tried.

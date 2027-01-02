# Baldur's Gate 3

What the module in `src/core/games/baldursgate3/` reads, and how. Formats were worked out on
the Steam version of the game (app 1086940) in December 2026, from the files themselves and with
the help of two open projects, both under the MIT licence: [LSLib](https://github.com/Norbyte/lslib),
for the packages and the binary resources, and [bg3-newage](https://github.com/NodeJSmith/bg3-newage),
for what the saves hold. No code was copied from them.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| `meta.lsf` of a save | campaign, hero, real time, place | timeline, places |
| `SaveInfo.json` of a save | party, levels, classes, difficulty | level, progress |
| `Globals.lsf` of a save | time played, last conversations, journal, switches of the story | dialogue, progress, quests |
| `Data\Shared.pak`, `Gustav.pak`, `GustavX.pak`, `Patch*.pak` | quests, characters, places, classes, conversations | what the saves name |
| `Data\Localization` | texts | lines, journal, names, in the writing language |

The saves hold no text of the story: without the game's archives, the sessions are known but
their dialogue is marked as unreadable, and the episodes are left as they are.

`StorySave.bin`, the state of the game's scripts, is masked: it is not read. The conversations
and the switches of `Globals.lsf` tell enough without it.

## Saves

`%LOCALAPPDATA%\Larian Studios\Baldur's Gate 3\PlayerProfiles\<profile>\Savegames\Story\` has a
folder per save, with its `.lsv` file and its picture. `saveDir` may name the folder of the
profiles, one of them, the `Story` folder, or Steam's cloud folder of the game
(`<Steam>\userdata\<account>\1086940\remote`), where `_SAVE_Public` stands for the profile
`Public`: saves made on another PC may only be there.

A save is a [package](#packages) whose files are [resources](#resources), but for the JSON.

| File | Read there |
| --- | --- |
| `meta.lsf` | `GameSessionID`, `LeaderName`, `SaveTime` (seconds since 1970), `CurrentSubRegion` |
| `SaveInfo.json`, or `Info.json` | `Active Party` → `Characters` → `Level`, `Origin`, `Classes`; `Difficulty` |
| `Globals.lsf`, `GameControl` | `TotalDurationTimer`: minutes played |
| `Globals.lsf`, `Journal` | `CurrentGameTime`, `DialogLogs`, `Quests` |
| `Globals.lsf`, `OsirisVariableHelper` | the switches of the story, by UUID |

- **Playthrough**: `GameSessionID` stays the same for a whole campaign; `GameID` changes. It names the
  folder of the copies, so only a UUID is taken, in lower case; with anything else, the save is not read.
- **Time played**: the game's own clock (`CurrentGameTime`, in seconds) starts over now and then,
  mostly after an update, and the names the game gives to saves follow it. `TotalDurationTimer` only
  goes forward, so it is the one that orders the saves and that the app shows.
- **Hero**: the party's character of the origin `Generic`, whom the player made, or `DarkUrge`, as
  no companion has them; else the one whose origin is the name in `LeaderName`; else the first one,
  although the hero may be anywhere in the list. Creatures summoned and guests are in the party
  too, without a class.

### Conversations

`DialogLogs` holds the last hundred conversations, those overheard included. Each has its file
(`DLOG_FileName`), its time on the game's clock (`DLOG_Timestamp`), its day (`DLOG_GameDay`, from 0),
its region (`DLOG_LevelName`) and its lines:

| Attribute | Content |
| --- | --- |
| `DLogLine_Text`, `DLogLine_SpeakerName` | text ids; the names `ResStr_…` only exist while the game runs |
| `CustomIconImg` | template of the character: names the companions |
| `DLogLine_SpeakerNameColour` | 43 for the character the player controls |
| `DLogLine_SpeakerIndex` | -1 for the narrator and the dice |
| `DLogLine_SpeakerIdentity`, `DLogLine_AddressedSpeakerIdentity` | 0 for a man, 1 for a woman |
| `RollIsSuccess`, `RollIsPassive`, `RollAbility`, `RollSkill` | on a line whose text id is `s_HandleUnknown`: the result of a die |

The player may have a companion talk to somebody, or answer for a companion who is spoken to: these lines
have the color of the player's too. They stay the player's choice, and say who speaks: "(spoken by
<companion>)". The template tells them apart, unless it is that of the origin character the player is.

`history.ts` puts the whole story together from one save to the next, on the time played. A
conversation that the save before has and this one does not is either older than its whole log, and
kept, or belongs to a branch given up by loading an older save, and dropped. When the game's clock
starts over, the log is emptied with it: the former conversations are kept.

A save made during a conversation only has its first lines. The next saves of the session complete
it. When it goes on in a later session, the lines added are told there, under a key of their own (that
of the conversation, `+`, the number of lines already told): the first episode may be written, and
stays as it was.

Loading a save made during a conversation and answering otherwise gives other lines under the same key.
The last save is right: in the same session, its lines replace the others; in a later one, they are
told there from the first one that differs. Lines are compared by their text and the result of the dice.

### Quests

`Quests` has, per quest, whether it is in the journal (`QuestUnlocked`), whether it is over
(`QuestDisabled`), its objective and the entries received, in order but without a date. Left out:

- the quests the game's files do not make visible, which count things for the game;
- `ORI_Avatar_<name>`, the story of an origin character played as the hero, which the game also
  fills in when somebody else is.

## Saves copied

Saves are large and the game makes many: only those the story needs are copied, as
`<backupRoot>\<campaign>\<save>_<seconds since 1970>_<seconds played>.lsv`. A save not
copied may be erased or written over at any time; that must change nothing to an episode already
written. So `neededSaves` goes through the saves in order and leaves one out only if all of this
holds without it:

- it is not copied yet: a copy always stays in the story;
- another save follows it in the same session, and the sessions are cut at the same places;
- the conversations told are the same, one by one, to their last line and in the same order;
- the place it was made in is already known from a save before it, or is that of the next one;
- it is not what tells that a save before it belongs to an abandoned branch.

The saves of an abandoned branch are chosen among themselves the same way: the player may go
back to them. The story on screen is told from the same choice, made on the copies and
the saves there are, so that a copy never changes it.

- **App started late**: the choice is made on all that is left.
- **Honour mode**: its only file is written over again and again. Each backup copies what it finds,
  as the last save of its session.
- **Saves the game erases** (it keeps a limited number of automatic and quick ones): whatever told
  something was copied at the backup before. What is made and erased between two backups is lost.
- More than a hundred conversations between two saves: the oldest are lost, as the game keeps no
  more.

A save just written is copied at once when it is understood, as the story on screen is told from it: another
one copied in its place would change the episode. One that is not waits 15 seconds, as the game may still
be writing it. A copy of another size than its
save, or damaged, is made again while the game still has the save.

A copy that cannot be read may be the only one to hold part of its session's conversations. The
session is then marked, and its episode is neither written nor rewritten, nor is the next one, whose
start is not known for sure:

- a copy in use, always: it can be read later;
- a damaged one, if it is the last of its session, or if the log of the next save does not go back to the
  last conversation known before it. Damaged for good, it holds its episode back for good; once it
  is taken out of the folder of the copies, the episode is told from what is left.

The last session is marked too while a save newer than all those known, and not copied yet, cannot be
read: it may be its end. So is it while such a save is not understood and was written in the last 15 seconds,
as the game may not be done; past that, the story is told without it.

Meanwhile, the saves older than the last copy that were not copied stay out of the story: the choice
was made with the copy that is missing, and without it they would seem needed again.

A save whose campaign is known but whose story is not understood is copied as
`<save>_<seconds>.unknown.lsv`, for a later version to read. Nothing tells the hours
played there, so it takes no part in the story and marks no session: the other saves are told
without it.

### Cache

Code: `storyCache.ts`. Reading the story of a save takes about a tenth of a second, and a long campaign may have
hundreds of them, so `%APPDATA%\dev.local.gamechronicle\cache\baldurs-gate-3-stories-<campaign>.read.json` keeps
what was read: the log, the journal and the switches of each save and copy, each conversation, quest and
switch written once for all. A story is taken from there when its file has the same date and size, and still
starts the same: the start of a package has a checksum of what it holds. The description of each save is read
every time. `STORY_VERSION` must be raised when `readStory` gives something else. A copy whose
story gets damaged without its date changing is still told, from the cache; the diagnostics do without it, and
say so.

## Packages

`.pak` and `.lsv` files (`package.ts`), little-endian:

| Offset | Type | Content |
| --- | --- | --- |
| 0 | char[4] | `LSPK` |
| 4 | u32 | version: 18, the only one read |
| 8 | u64 | offset of the list of files |
| 16 | u32 | size of the list |
| 20, 21 | u8 | flags (4: all the files in one block, not read), priority |
| 22 | 16 bytes | checksum |
| 38 | u16 | parts |

The list is a u32 count, a u32 packed size, then an LZ4 block of 272 bytes per file: name
(256 bytes), offset (u32, then u16 for the high bits), part (u8), compression (low 4 bits of a u8:
0 none, 1 zlib, 2 LZ4 block, 3 Zstandard), packed size (u32), size (u32). When several archives
hold the same file, the one of the highest priority wins, which is how updates replace files;
of two with the same priority, the module takes the one with the highest number.

The parts after the first are files of their own beside the package, `<package>_1.pak`,
`<package>_2.pak`…, which hold the bytes of the files and nothing else. As the name of an update
could end this way too, `Patch8_1.pak` is taken for a part only if `Patch8.pak` says it has that many;
`Patch8_HotFix10.pak` is always an update. None of the archives listed above has several parts in
the version tried; the large ones for the textures do.

The archives of the game are large: only the list and the files needed are read. What was read is
dropped when an archive changes, as after an update of the game.

## Resources

`.lsf` files (`lsf.ts`), versions 5 to 7: trees of nodes with typed attributes. After `LSOF`, the
version (u32) and that of the game (i64) come the size and packed size of each section, the
compression (u8, then 3 bytes) and the layout (u32). The sizes come in this order: names, keys (from
version 6 on), nodes, attributes, values. The sections follow in the same order, but for the keys,
stored last and not read. The nodes are linked by their parents alone: the link to the next sibling says
the same. The names are one LZ4 block, the others LZ4 frames; or all are Zstandard.

| Record | Layout 1 | Otherwise |
| --- | --- | --- |
| Node | name, parent, next sibling, first attribute | name, first attribute, parent |
| Attribute | name, type and length, next attribute, offset of its value | name, type and length, group |

A name is a list number (high half) and a place in that list. The type is in the low 6 bits, the
length in the others. In the second layout, the attributes of a node have the same group, a number
that is not always that of the node, which gives the first one; the values follow each other. The last
eight bytes of a UUID are swapped two by two.

An attribute that is missing and one of another type than expected are told apart: the second is
an error, and the save is not read.

## Texts

`Data\Localization\English.pak` is always there; the game installs one other language,
`<Language>\<Language>.pak`. Without it, the texts are in English. Whether there is a text is always told
from the English one, so that an episode holds the same in every language.

A `.loca` table is `LOCA`, a u32 count, the u32 offset of the texts, then 70 bytes per text: id
(64 bytes), u16 version, u32 length. Some languages have other tables for the lines that change with
who speaks and who listens: `french_to_F` (to a woman), `Gender/Female/french` (said by one)…

In a text, `<i>…</i>` around the whole of an answer is an action rather than words, given in
brackets. `[GEN_PlayerName…]` is the hero's name; the other names and numbers that the game fills in
are written `…`.

## Game files

`gameData.ts`, from the `.lsx` files (XML) and the resources of the archives:

| Files | Content |
| --- | --- |
| `Mods/*/Story/Journal/quest_prototypes.lsx`, `objective_prototypes.lsx` | quests, entries, objectives |
| `Public/*/Origins/Origins.lsx` | names of the companions, by template and by origin |
| `Public/*/ClassDescriptions/ClassDescriptions.lsx`, `Ruleset/Rulesets.lsx` | classes, difficulties |
| `Mods/*/Localization/*.lsf` | places |
| `Public/*/Content/**/*.lsf`, those of conversations | `DialogBank`: the settings of each conversation |

### Great scenes

Conversations where the player only listens are told when they are great scenes of the story. The
game's own files say which: in a `DialogBank`, a few conversations have a `TimelineSplitScreenPriority`
above 0, their precedence when two players share the screen. They turn out to be turning points of the
main story and of the companions' own: meetings with the villains, visits of the guardian, endings. Some scenes one could expect are not marked by the game: they are only told when
the player answers in them.

## Episodes

- **Dialogue** (`story.ts`): one entry per conversation, whose key is its file and its time on the
  game's clock. The result of a die goes with the answer or the thought it decides.
  Somebody whose name is not found is "NPC", or "Narrator": the hero's name is never put in its place.
- **Long sessions**: past 60,000 characters, a writing service would not get the end of the episode.
  What is said between two answers is then cut down to its first and last words, in the longest
  conversations first. The player's answers stay whole. If that is not enough, only the beginning and the
  end of the longest conversations are kept, answers included, then the shortest ones are left out of the
  prompt. They still count as part of the episode: which ones they are depends on the length of the texts,
  hence on the language.
- **Progress**: the entries of the journal; the companions who join; the main enemies; who is with
  the hero at the end of the session; class and difficulty.
- **Past**: all that the first save holds is told in the first episode. When the journal has more
  than 250 entries by then, only the last ones of each quest are told. It is a number of entries, not a length,
  so that an episode is the same in every language.
- **Quest panel**: the quests of the journal, with their objective until they are over.

The switches of the story are many, named for the developers, and some mislead: one says that a
companion has died, and stays on once they are brought back to life. Only two short lists are used,
whose meaning was checked against the journal and the descriptions in the game's files:

- `COMPANION_FLAGS`: a companion belongs to the team, in the party or at camp;
- `ENEMIES`: a main enemy is defeated for good. Those who may come back or join the player are not
  in it.

Both only hold identifiers, those by which the saves know the switches and the game its texts: the
names told come from the game's files. The archives describe each switch, but in a file of its own
among tens of thousands, and nothing there says which enemies matter.

## Known gaps

- Only the Steam version was tried, with saves of the game's first versions. Those of recent versions
  are said to be compressed with Zstandard, with resources in version 7 and `Info.json` instead of
  `SaveInfo.json`: the readers take all that, and this was only tried on files made for the tests. The
  same goes for Honour mode. A version not known is refused, with a warning.
- Early access is not supported.
- Co-op was not tried. From the code, only the lines in the color of the player's own character are theirs. A
  conversation where only another player answers would be left out, unless it is one of the great scenes. In
  those that are told, their answers would be given to somebody without a name, or to the companion they
  play. The hero would be the first character
  listed among those made by players, even when the player's own is an origin character.
- No save of a playthrough as the Dark Urge, or as an origin character, was tried. An origin
  character whose name the game translates is only recognised when they are the first of the party;
  otherwise their own answers are told as those of a companion, and the companion's as theirs.
- The companions' approval, inspiration and the state of the romances are not read; the
  conversations tell of them.
- Fights, deaths of other characters, companions who die or leave: not told.
- Lines called out in passing and conversations overheard are left out, but for the great scenes.
- Only English and French texts were tried.

# Elden Ring

What the module in `src/core/games/eldenring/` reads, and how. Checked in December 2026 on saves
of the Steam version, the *Shadow of the Erdtree* expansion included.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Save `ER0000.sl2` | up to ten characters: bosses beaten, Sites of Grace, regions, items, deaths, level, playtime | progress, timeline |
| `ER0000.co2`, `ER0000.err` | the same, for the mods Seamless Co-op and ELDEN RING Reforged | parties of their own |
| Steam's achievements | when some bosses were first beaten | the past before the first copy |
| Tables in the module | proper names of bosses, graces, items and places, by number | the names |

The save holds numbers only, and the archives where the game keeps its texts are encrypted: the
module leaves them alone. This is why the names come from tables, unlike those of the other
games, and why no line of dialogue is told.

## Saves

`%APPDATA%\EldenRing\<Steam id>\` holds `ER0000.sl2`, and the state before it, `ER0000.sl2.bak`. A
mod changes the extension, not the format: `.co2` for Seamless Co-op, `.err` for ELDEN RING
Reforged, which also keeps copies in `ERR Backups`.

The file has a fixed size, 28,967,888 bytes, and little-endian numbers. A header (`BND4`) lists its 12
parts, 32 bytes each from 0x40: the size is a u64 at 8, the place in the file a u32 at 16. A part
begins with the MD5 of the rest:

| Part | At | Content |
| --- | --- | --- |
| 0 to 9 | 0x300 + n × 0x280010 | a character |
| 10 | 0x19003A0 | the account and the list of characters |
| 11 | 0x19603B0 | encrypted: never read |

In the list, after its MD5: the Steam id (u64 at 4, of which the lower half is the number of the
account), which slots are in use (10 bytes at 0x1954), then 0x24C bytes for each slot: name (UTF-16),
level (u32 at 34), playtime in seconds (u32 at 38). A slot does not hold its own playtime.

A slot has no table of contents: each block must be sized to find the next one. In order, those that
matter (`readSlotState` in `saveFile.ts`):

- version (u32, 0 when empty), and map (4 bytes: the open world is cut into tiles, `60_xx_yy` for the
  base game and `61_xx_yy` for the expansion);
- equipment: 0x1400 entries of 8 bytes, a handle and a number, with 8 more for weapons and armour, and
  5 more again for weapons;
- the character: level, name, class;
- the items held, then those in the chest: handle, quantity, and a rank that grows with each item
  obtained;
- the regions entered, in that order;
- the number of deaths;
- the event flags: one bit each, by blocks of a thousand flags, 125 bytes per block, highest bit
  first. The order of the blocks is not that of their numbers: `tables/flagBlocks.ts` gives it.

A save is refused when it is cut short, the encrypted part included, when an MD5 is wrong, when a part
is not at its place, or when the game replaces it meanwhile. A slot whose MD5 is right must also agree
with the list (name, level) and with what is known of the flags: exactly one of flags 50 to 58 is set,
6001 is, 6000 is not. If not, the game's format has changed: this character is left out, and the others
are read.

A character nobody plays keeps the same MD5 from one save to the next. Its content is interpreted once,
but the MD5 is checked in every file: the one written in a file does not prove that what follows is whole.

## Parties

A partie is a character in one kind of save, `sl2-<n>`, `co2-<n>` or `err-<n>`, where `<n>` comes from
the name and the class. A state belongs to a character already known when both agree and:

- the first 20 regions entered are the same, in the same order: this follows a character brought to
  another slot or another account, or taken back to an earlier save;
- or, for a character with fewer regions, the slot is the same, the playtime has not gone back, and
  the regions go on from those known: from the last state, or from an earlier one the player brought
  back, if the app read the save before it was played further.

Otherwise it is another character, `sl2-<n>-2`. When several match, the state goes to the one last seen
before it.

- **Mods.** A mod starts from a copy of the game's own save. A state found in both is left out of the mod
  when the character was not played there before it: the game's partie tells it. Once played there,
  the character is a partie of its own and tells everything from the beginning, so that nothing is told
  twice in one partie; it stays one when its save is copied back to the game's own. The dates of the
  files decide nothing here: Windows gives a copied file the date of the original, and the game
  rewrites a save without playing every character it holds.
- **New Game+.** Flags 50 to 58 count the runs; each New Game+ is another partie, `sl2-<n>-ng1`. What
  was there at the end of the run before and is still there in the first state of the new one is not
  told again; for bosses, graces and regions, only if none of them is gone, since that would mean the
  game took them back. Playtime and deaths are counted from the end of the run before. Only the run
  just before counts: when no save of it is known, even if one of an earlier run is, the
  first episode says that part of what it lists, of the deaths and of the playtime may come from an
  earlier run, and its duration is not counted in the journey. **No save in New Game+ has been seen yet**: this follows the format, and is not checked.

### Ids

The chronicle, notes and tasks of a character are found by its id. No number that would tell two characters
of the same name and class apart for good was found in the save, and their order changes when an older
file is found: the id given first is therefore recorded, in
`%APPDATA%\dev.local.gamechronicle\elden-ring\ids.json`, beside the notes it leads to.

- It is written each time a state is seen for the first time, before the parties are shown: for each id, its states
  (checksum and playtime), and what recognizes the character once no file holds any of them (slot,
  playtime, cycle, first 20 regions), with the earlier state brought back if there is one.
  For the mods, it also keeps the states left out as the game's own.
- **A recorded state never changes character**, nor a state left out. When a file found later shows that two
  characters are one, both parties stay, each with its notes, and what is played next goes to the one last
  seen; when it shows that one is two, they stay together.
- A number is not given again, even when its character is in no file any more.
- Nothing is recorded of a character while a file that may hold it cannot be read; its partie cannot be
  opened either.
- A record that cannot be read stops the parties, and is left as it is.
- If the record is lost, ids are given again by date, the oldest without a number: a character alone with its name
  and class keeps its own; two namesakes may exchange theirs if an older save was found
  since, or if one of them is in no file any more. It goes to the recycle bin with the chronicles when the game is
  deleted from the app, and is not part of the export of a game's data.

## Timeline

The game overwrites its save as the player goes: the history exists only through the app's copies, and
through the few states kept beside the save.

- A state is dated by the oldest file that holds it: the character was last played then, or
  before when another one was played since.
- The first state tells everything before it as a prologue, except what follows.
- An item seen once stays known: sold and found again, it is not told twice.
- When the player brings an earlier save back, its state keeps its first date, and the partie ends there
  as long as it is not played further: the last state is in none of the game's current files, and
  its slot, or the one it was seen moved to since, holds the earlier one. Episodes up to there do
  not change. Once played further, a state with more playtime than a later one is given up.

### The past

Steam keeps when each achievement was unlocked, in
`<Steam>\appcache\stats\UserGameStats_<account>_1245620.bin` (binary KeyValues:
`cache` → group → `AchievementTimes` → number → seconds). Thirty of them are for a boss. An
achievement is unlocked once per account, whichever character does it, so a date is used only when a
single known character can have it: the boss is beaten in its save, not before that date,
and still not in a state saved after it. A character first known in New Game+ leaves a doubt on every
date. So does one that does not have the boss, for a date between two of its states where a New Game+
began or an earlier save was brought back: it may have beaten the boss and lost the trace of it.
A character of a mod and that of the game's save it goes on from count as one when 20 regions
are the same, or when the slot is; otherwise they may be two who began alike, and no date is used.
Achievements unlocked within a minute of each other are ignored: the game gave them afterwards.

These dates make episodes that tell the bosses only, without level nor playtime, a new one after three
hours without a victory. Those too close to a save are told with it. The other facts have no
date: the next save tells them, saying that when is not known, and without playtime.

What was decided for each state is kept in `<backupRoot>\steam\dates.json` and does not change
afterwards: another character may beat the same bosses later, and episodes already written
must stay as they are. It is kept for each content found at the same playtime, and one found later takes
what was decided for the others. A state first seen while a save or Steam's file cannot be read keeps no date: its
past is told in one episode.

## Copies

A copy is the whole file, `<backupRoot>\<sl2, co2 or err>\<seconds>-<content>.<extension>`,
`<seconds>` being the date of the save and `<content>` a checksum of what its characters are at. None is
made when every character is as in a copy already there: opening the game without playing
costs nothing. A save just written is copied at once if it is whole: the game saves all the time, and a
state that was told must have its copy.

A copy that can no longer be read is made again while the game still has the save; until then, the
parties of its kind wait, rather than being told without it. They also wait for a file of the game's
folder that cannot be opened, unless it has its own copy: one of the same account, kind and date. A
damaged one, which could never be told, is waited for only while no copy of its account is as recent:
the game may still be writing it.

### Cache

Code: `fileCache.ts`. A file is 29 MB, whose checksums are all worked out, so
`%APPDATA%\dev.local.gamechronicle\cache\elden-ring-saves.read.json` keeps what was read of the saves and of their
copies: a file is only read again when its date or size changes, or the checksum of its list of characters, which
comes after them: a copy that a power cut left empty has all the rest right. A damage elsewhere in a copy goes
unseen, except by the diagnostics, which do without this cache. A file with a character that is not understood
is left out, for a later version of the app to read. `FILE_VERSION` must be raised when `readSaveFile` gives
something else; new bosses or graces in the tables make the cache again by themselves.

## Progress

`progress.ts` turns a state into progress items:

- the character's deaths since the beginning (an item is new when the count changes);
- each boss beaten, with its place, and how many there were at once;
- each area entered, with its rank in the journey: several regions of the save make one area. Five
  maps cover two areas, one reached later than the other: there, the number of the region tells which
  one it is, checked against the Sites of Grace and the bosses the game's parameters give each region,
  and against real saves for the underground ones. The regions of the Carian Study Hall and of the two
  towers have neither: their numbers come from ER-Save-Editor or from those around them, and have not
  been checked on real saves;
- each Site of Grace found;
- each weapon, shield, talisman, spirit ashes, map, Great Rune and key item, in the order obtained.
  Affinities of weapons, and upgrades of weapons and spirit ashes, are left out: an upgraded one is
  the same item.

Two dragons that flee from a first fight have a flag for it: it is not a victory, and is not told.

## Names

The tables in `tables/` hold proper names only, with their numbers: no description, no text of the
game. They come from open-source projects ([credits](#credits)).

The names in the other languages (`officialNames.ts`) are those of the official translations,
looked up one by one. The game's Steam achievements name 23 bosses in the six languages. The others come
from the news of the game on Steam and from guides in each language, whose names were checked
against those 23. For the expansion, which no achievement names, two independent guides must agree. A
name that could not be confirmed stays in English, and so do those of items and of most Sites of Grace.

| Names | French | Simplified Chinese | Russian | Spanish | Brazilian Portuguese |
| --- | --- | --- | --- | --- | --- |
| Bosses (148) | 120 | 123 | 131 | 117 | 108 |
| Places (136) | 34 | 35 | 38 | 33 | 25 |

The places that have one are mostly the regions and the great castles; the small dungeons have not.

## Known gaps

- Dialogue, who killed the player and how fights went: not in the save.
- The characters' quests are not read yet. Their steps are event flags, which need sorting.
- The ending chosen: where the save records it is not known.
- The names are those of the original game: ELDEN RING Reforged may use the same numbers for
  something else.
- The fight against Needle Knight Leda and her allies, and eight weapons and shields, are
  not in the tables: they are not told.
- When several maps share a tile of the open world, or several areas a map, the episode has no place.
- Two regions of the map that Nokron shares with the Siofra River, 1202005 and 1202006, may be in either:
  entering them is not told.
- Two characters with the same name, class and first 20 regions would be taken for one.
- A character with fewer regions, taken back to an earlier save and played further before the app has read
  that save again, is told as another one.
- Only playtime tells that a state was given up: when an earlier save is brought back and played for
  longer than the state it replaced, that state is told as part of the journey.
- In a mod, going back to the character as the game's own save has it is not noticed until it is played.
- Whether helping to beat a boss in someone else's game counts as a victory in the save was not
  checked.

## Credits

- [er-save-parser](https://github.com/zebbedaja/er-save-parser) (MIT): layout of the slots, event
  flags, names of the bosses, Sites of Grace and places.
- [ER-Save-Editor](https://github.com/ClayAmore/ER-Save-Editor) (MIT or Apache-2.0): layout of the slots.
- [ER-save-Reader](https://github.com/laszloprekop/ER-save-Reader) (MIT or Apache-2.0), which comes from
  it: names of the items, and of two bosses.

Their licences are in [third-party/](../third-party/README.md).

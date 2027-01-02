# Crimson Desert

What the module in `src/core/games/crimson/` reads, and how. Formats were worked out on
the Steam version of the game (app 3321460) in December 2026, from the files themselves
and from the format descriptions published by community tools; no code was copied from
them.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| `lobby.save` | save time (local wall clock) | timeline |
| `save.save` | quests, missions, knowledge, world clock | progress, abandoned branches |
| Static-info tables (archives) | one record per quest, mission, knowledge entry | links to texts, mission → quest |
| String tables (archives) | names, objectives, mission summaries, descriptions | texts, in the writing language |

The saves hold no dialogue, no playtime and no character level (Kliff stays at level 1);
the position they record could not be turned into a place name (no region geometry in
the tables read), so episodes have no places.

## Saves

`%LOCALAPPDATA%\Pearl Abyss\CD\save\<account>\slot<n>\` holds one save per slot:
`slot0` to `slot2` are the rotating autosaves, `slot100` and up the manual saves. Each
slot has `save.save` and `lobby.save` (the summary shown in the game's menu).

Both files share one container, little-endian:

| Offset | Size | Content |
| --- | --- | --- |
| `0x00` | 4 | `SAVE` |
| `0x04` | 2 | container version (2; 1 for early saves) |
| `0x06` | 2 | flags |
| `0x12` | 4 | size of the decompressed payload |
| `0x16` | 4 | size of the stored payload |
| `0x1A` | 16 | ChaCha20 IV: block counter (u32), then the 12-byte nonce |
| `0x2A` | 32 | HMAC-SHA256 of the compressed payload (not checked) |
| `0x80` | … | payload: ChaCha20, then one raw LZ4 block |

The app's backup keeps every save as `<backupRoot>\kliff\slot<n>_<local seconds>-save.save`
and `…-lobby.save` (lobby copied last), so the history survives the game reusing its
slots. `copies.json`, next to them, lists the times of the backup runs that copied
something, that left out a save, or that failed midway. A save is left out while it is still being written
or held by another program, or when the game replaces it during the copy. It is told all the same, from the
game's folder: the time of the run keeps it apart from what is played next.

## PARC

The decrypted payload is a self-describing serialization, read by `parc.ts`:

- `FF FF 04 00`, then at `0x12` a u16 count of types. Each type is a length-prefixed
  name, a u16 field count, and per field: name, type name (both u32 length + ASCII), u16
  kind, u16 size, u32 flags.
- After the schema: u32 0, u32 count of top-level objects, u32 stream size, then per
  object 20 bytes: type index, two `FFFFFFFF`, absolute offset, size.
- A top-level object: u16 mask length, presence mask (one bit per field), u32 0, then
  its present fields in schema order.
- An object inside another (field kinds 4 and 5, list items): u16 mask length, mask,
  u16 type index, a byte, two `FFFFFFFF`, u32 absolute offset of its payload (right
  after this header); the payload is u32 0, its fields, then a u32 giving the payload's
  size, which the reader checks. Kind 5 (pointer) has one more byte before the header.
- Field kinds: 0 and 2 scalar (`size` bytes), 1 bytes (u32 count × size), 3 array of
  scalars, 6 and 7 list of objects. Arrays and lists start with a byte: 1 means null,
  0 is followed by a u32 count (lists then have 13 reserved bytes). An absent array or
  list still writes its null byte.

With these rules every object of the saves tried decodes with all sizes matching. Types
read by the module:

| Type | Fields used |
| --- | --- |
| `LobbySaveData` → `SlotSaveData` | `_generatedTime`: local wall-clock seconds |
| `QuestSaveData` | `_missionStateList`, `_questStateList` |
| `MissionStateData` | `_key`, `_state`, `_branchedTime`, `_completedTime` |
| `QuestStateData` | `_questKey`, `_state`, `_branchedTime`, `_completedTime` |
| `KnowledgeSaveData` → `KnowledgeElementSaveData` | `_key`, `_learnedFieldTime` |
| `TransformSaveData` | `_lastfieldInfoKey`, then its `_fieldTimeRaw` (world clock, ms) |

States seen: 1 locked, 2 available (not started, or a quest under way), 3 started by the
world (conquest quests the player never touched), 5 completed. Mission and quest times
share one clock that only orders events; knowledge uses the world clock.

## Archives

The install holds numbered folders (`0000`, `0001`…). Each has an index `0.pamt` and data
files `<n>.paz`; `archive.ts` reads them.

- `0.pamt`: 4 bytes, u32 count of `.paz` files, 8 bytes, 8 bytes per `.paz` and 4 between
  them; then a folder name tree and a file name tree (each a u32 size, then nodes: parent,
  u8 length, a piece of the path). In the compact layout (game version 2.04 and later) the
  parent is a LEB128 distance back to the parent node, 0 for none, and file extensions
  come from a list after the file records; otherwise the parent is a u32 offset.
- Then folder records (16 bytes: ?, name node, first file, file count) and file records
  (20 bytes: name node, offset in the `.paz`, stored size, size, flags). Flags: `.paz`
  number in the low 16 bits, compression in bits 16–19 (2 = one LZ4 block), extension
  index in the top byte.
- `.paloc` files, once read by `crypto.ts`: `paloc`, stored and decompressed sizes
  at 9 and 13, an LZ4 block at `0x200`; entries are 8 bytes, then u32 length + key (decimal
  digits), u32 length + UTF-8 text.

Files read, found by path in whichever folder lists them (the smallest indexes first):

| Path | Content |
| --- | --- |
| `gamedata/binarystaticinfo__/bin/{questinfo,missioninfo,knowledgeinfo}.staticinfoheader` | u16 or u32 count (told apart by the header's size), then per record: u32 key, u32 length + developer name, u32 offset in the body, u32 size |
| `….staticinfobody` | records: u32 key, then the record's data |
| `gamedata/stringtable/binary__/<lang>/quest.paloc` | quest and mission texts |
| `gamedata/stringtable/binary__/<lang>/knowledge.paloc` | knowledge texts |

Languages: `fre`, `eng`, `zho-cn`, `rus`, `spa-es`, `por-br` for the six writing
languages (the game also ships others).

A record holds the 64-bit keys of its texts: the high half identifies the record, the low
half says which text it is (`texts.ts`):

| Low half | Text |
| --- | --- |
| `0x100` | quest name |
| `0x101` | mission name |
| `0x102` | mission objective |
| `0x105` | mission summary, second person ("Vous avez…") |
| `0x49D` | knowledge name |
| `0x49E` | knowledge description |

A mission's quest key sits 41 bytes into its record.

## Progress

`progress.ts` turns a save into progress items:

- each completed mission with a name: "Mission completed" with the game's summary when it
  has one, else "Step completed" (the steps of a mission have no summary), with its quest;
- each quest completed, or still under way (ongoing item), but only once one of its
  missions is done: this leaves out the internal quests the game completes when a new
  game starts and the world's quests the player has not touched;
- everything Kliff learned (people, places, creatures, objects, skills), with the start of
  its description, except the entries that only teach the interface.

Items follow the game's clocks: missions and quests by completion, then knowledge by the
moment it was learned. The game's markup (`<br/>`, key placeholders) is removed.

## Timeline

There is no playtime:

- Every save found before the app's first backup run is told as one prologue episode,
  from the newest of them; after that, each backup run gives the newest save written
  before it, so an episode covers what happened between two copies.
- The world clock stands in for the playtime to drop abandoned branches (an older save
  reloaded) and runs where nothing happened; the interface and the prompts show no
  playtime for this game. The game writes `lobby.save` before `save.save`: a save read between
  the two has no clock for that time, and its episode waits.

The [clean-up of the copies](architecture.md#clean-up) uses the same rule: among the states
copied by one backup run, only the newest is told. The others can go once the game no longer has
them, when that newest one is readable. Without `copies.json`, the runs are unknown and nothing is
proposed.
The same goes when an entry is no past time, or when a copy is later than the last run: a time is
missing. When the app finds this file damaged, or missing beside copies, the next run starts it
again with `null` first, for the runs that were lost; the clean-up then never removes anything.

## Known gaps

- No place per episode.
- Knowledge has no category in the records read: items and skills come with people and
  places.
- Mission under way: the saves do not single it out from the available ones.
- Formats changed three times during 2026 (the last on 2026-12-11, when the static-info
  headers took in the records' names and sizes); a game update may break the reader. It then
  fails loudly on the size checks rather than reading wrong values, and the episodes are left
  as they are.

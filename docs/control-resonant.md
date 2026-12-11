# CONTROL Resonant

What the module in `src/core/games/control/` reads, and how. Formats were worked out on
version 1.4.2 of the game (Steam app 3669870); nothing here comes from official
documentation.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Save header | real time, playtime, path of the save point | timeline, places |
| World facts (`persi-global`) | booleans and numbers keyed by fact | progress |
| Level bundles (game archives) | fact path ↔ fact key | naming the facts |
| String table (game archives) | quest titles, descriptions, ending summaries, place names | texts |

The saves hold no dialogue and no quest journal. The hero is always Dylan Faden and has no
level.

## Saves

The save folder (Steam Cloud `remote` folder) holds, per slot `n`, saves named
`slot-<n>_<save>-<part>`:

- `<save>`: `auto-0` to `auto-9` (autosaves, about every five minutes, the oldest
  replaced), `key-<id>` (key moments of the story; the ids are fixed story steps) or
  `return`.
- `<part>`: `header`, `persi-global`, `bundle-container`, `player`. A save is complete
  only with all four.

Every file starts with `RMDB`. The header holds, little-endian:

| Offset | Type | Content |
| --- | --- | --- |
| `0x14` | u32 | real time, Unix seconds |
| `0x29` | u32 | playtime, seconds |
| `0x2D` | u32 | length of the save point path |
| `0x31` | bytes | save point path, e.g. `/zone_hiss/areas/hiss_nest/world_systems/save_points/save_spot_1` |

`persi-global`: a 16-byte header, two u32 of unknown use, then `u32 count` ×
`(u64 key, f64 value)` numbers, then `u32 count` × `(u64 key, u8 value)` booleans.

Because autosaves reuse their names, the backup keeps each save as
`<backupRoot>\slot-<n>\<save>_<unix time>-<part>`; that name is also the save's id in the
chronicle.

## Archives

The game's data is in Northlight archives under `<game>\data_pack2\pc`: a table of
contents `<name>.rmdtoc` (magic `COTR`, version 3) and data files `.rmdblob`.

- Header: magic, then 21 int32: version, chunk info offset and size, blob table offset and
  count, folder table offset and count, file table offset and count, names offset and
  size, two more tables, four unknown, chunk table offset and size.
- The tables themselves are stored as chunks inside the `.rmdtoc`.
- Blob entries (24 bytes): name offset and length, hash, size. Folder entries (28 bytes):
  level, first subfolder, subfolder count, first file, file count, name offset and length.
  File entries (32 bytes): chunk info offset and size, id, name offset and length, size.
- Chunk info (16 bytes): flags, blob index, offset (40 bits), size, stored size; a chunk is
  a raw LZ4 block when compressed.

The level bundles are the `data/bundles/*.bundle` files of `base-generic` and
`stream0-generic`. The string table of a language is
`data/stringtables/locale/<locale>/string_table.bin` in `base-<locale>` (`fr`, `en`,
`zhcn`, `ru`, `es`, `ptbr`): `count`, then per entry `i32 length` + UTF-8 key and
`i32 char count` + UTF-16LE text.

## World facts

A fact's key in the save is `CityHash64("wf_" + 16 hex digits)` (CityHash v1.1); the hex
name is assigned by the game's editor and cannot be derived from the path. Each level
bundle records the facts it uses as

```text
u32 length · path · u64 FNV-1a 64(path, each byte | 0x20) · 14 bytes · u32 19 · "wf_<16 hex>"
```

`facts.ts` scans every bundle for `u32 19, "wf_"`, checks the path before it against its
hash, and keeps path by key. All 57 bundles take about six seconds; the table (about 5,000
facts) is cached in `<dataDir>\cache\control-resonant-facts.json` with the size and date of
both tables of contents, and rebuilt when they change.

Fact paths are grouped by folder: `quests/<quest>/…`, `quests/resonants/…`,
`quests/mini_quests/<quest>/…`, and many folders the chronicle ignores (`tutorials`,
`encounters`, `bounties`, `collectibles`, `vending_machines`, `currency`…).

## Progress

`quests.ts` turns the true facts of a save into progress items:

- A table maps each quest's fact folders to its text keys (title, description, ending
  summary), with its start and completion facts when known. Text keys are irregular
  (`APP_HEAT_T`, `WQ_02_T_ID`, `dq_s3p1c_rescue_mission`), so the table is written by hand.
- A quest is under way when its start fact is set (or, without one, any fact of its
  folders other than state flags), completed when its completion fact is set. A completed
  quest carries its ending summary; when it has several, the outcome fact picks it
  (`body_hopper/outcomes/end_1` → `WQ_02_END_1`).
- Choices and outcomes (`chose_*`, `outcome_*`, `end_N`, `saved_*`…) are given with their
  internal label (`warehouse › chose help`).
- Resonants defeated are named by the designation in the game's field report (`ER-C`).
- A main-story quest without a known completion fact stops counting as under way once a
  later main quest has started; it is never said to be completed.

Known gaps: "Bienvenue à Manhattan", "Briefing d'Arish", the epilogue and a few side
quests have no known completion fact; the order of events between two saves is unknown.

Place names come from the save point path: a few specific places (`hiss_nest`,
`area_fbc_field_office`, `dungeon_watchtower`, `dungeon_furnace_sewers`), else the zone
(`zone_frontline` → `ZONE_FRONTLINE`, "Central").

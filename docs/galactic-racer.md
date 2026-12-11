# Star Wars Galactic Racer

What the module in `src/core/games/galacticracer/` reads, and how. Formats were worked
out in December 2026 on the game's build 386500 (Unreal Engine 5.7), from the files
themselves; no code from other tools was used.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Profile `GriffinSave.<n>.sav` | conversations played, unlocks, act, runs, planets, encounters | dialogue, progress, timeline |
| Run `GriffinRun.<n>.<n>.sav` | the run in progress | copied with the profile, not read |
| `Game.locres` (archives) | dialogue lines, names of characters, planets, acts, favours | texts, in the writing language |

The saves hold no playtime, no date and no place. There is one profile, overwritten as the
player goes: its history exists only through the app's copies.

## Saves

`%LOCALAPPDATA%\StarWarsGalacticRacer\Saved\SaveGames\<account>\` holds
`GriffinSave.6.sav` (the profile, class `/Script/Griffin.CampaignMetaSaveData`) and
`GriffinRun.0.6.sav` (the current run). The digits follow the save format's version; the
module takes the newest file of each pattern.

Both are GVAS files (`gvas.ts`): `GVAS`, save version 3, UE4 and UE5 package versions,
engine version, branch, custom versions, the class name and one more byte, then tagged
properties up to `None`. Each tag is the name, the complete type name as a tree (name,
parameter count, parameters), the value size and a flag byte (array index, GUID,
extensions, binary struct, boolean value), then the value. A value this reader does not
know is skipped by its size.

The profile's top-level properties are byte arrays holding nested data:

| Property | Content |
| --- | --- |
| `NarrativeContextData` | a flag byte, a count, then the conversations played in order (`VO.ML.Promoter.InitialWelcome`); after them, the last lines of each character (not read) |
| `UnlockSystemData` | the same layout: gameplay tags unlocked (`Unlock.Cam.Tour1Done`, `Unlock.Cam.Favours.MechanicA`…), then other lists (not read) |
| `MetaProgressionData` | a flag byte, then tagged properties |

Read in `MetaProgressionData`:

| Property | Use |
| --- | --- |
| `MainCampaignCurrentTourIx` | act under way, from 0 |
| `CampaignRunTrackers` | `NumRunsFinished`, `NumRunsFailed` |
| `PlanetPlayTrackers` | per act (`Tour`) and planet (`Planet`, a dog breed code such as `PLA_Mastiff`): `NumEventsStarted` |
| `MysteryInteractionsCompleted` | encounters completed (`MYST_106A_Rager_FavourSequence`) |

The app's backup keeps every state of the profile as
`<backupRoot>\shade\<seconds>-GriffinSave.6.sav`, with the run beside it
(`<seconds>-GriffinRun.0.6.sav`), `<seconds>` being the profile's modification time.

## Archives

`Griffin\Content\Paks\pakchunk0-Windows.pak` (the others are tried after it) is a pak of
version 12, index not encrypted (`pak.ts`):

- Footer, 221 bytes from the end: encryption GUID (16), encrypted index flag, magic
  `0x5A6F12E1`, version, index offset and size (u64), hash (20), five compression method
  names of 32 bytes (here `Oodle` first).
- Index: mount point, entry count, path hash seed, an optional path hash index (offset,
  size, hash), the full directory index (offset, size, hash), then the encoded entries.
- Full directory index: folders, each with its files and the offset of their encoded
  entry. An encoded entry packs in a u32 the block size (`(bits & 0x3F) << 11`, or a u32
  after it when `0x3F`), the block count (`bits >> 6 & 0xFFFF`), the encrypted flag (bit
  22), the method (`bits >> 23 & 0x3F`) and whether offset, size and compressed size fit
  in 32 bits (bits 31, 30, 29); the numbers follow.
- At the entry's offset, the data area repeats the entry: offset, size, size, method,
  hash (48 bytes), then for compressed entries the block count and each block's start
  and end, relative to the entry; then the encrypted flag and the block size. The blocks
  follow.

The texts are `Griffin/Content/Localization/Game/<locale>/Game.locres`, compressed with
Oodle (Kraken) in 64 KiB blocks. The game ships no Oodle library: the Rust command
`oodle_decompress` decodes the blocks with the `oozextract` crate. Locales used: `fr`,
`en`, `zh-Hans`, `es`, `pt-BR`; the game has no Russian, so Russian uses `en`.

`Game.locres` is version 3 (`locres.ts`): magic, version, offset of the string table,
entry count, then namespaces (hash, name, keys: hash, key, source hash, string index);
the string table holds each string and its reference count.

| Namespace | Keys used |
| --- | --- |
| `Dialogue` | `VO_ML_<conversation, dots as underscores>_<line number>_<speaker code>` |
| `CharacterText` | `<code>_Name` (`DarkEnigma_Name` is Shade, the player) |
| `PlanetText` | `<planet code>_Name`, `_Desc` (Lantaana is spelled `Dalmation`) |
| `CampaignText` | `UIActName_ActI` to `III`, `Logbook_Milestone_Act1` to `3` (the game's summary of each act) |
| `EndOfTourText` | `Result_Won_Act1` to `3` |
| `FavorText` | `<code>Favour[A/B]_1_Name` |
| `MysteryInteractionText` | `<code>_brief` (`106A_brief`) |

Markup (`<I>…</>`, `<H1>…</>`, `<img …/>`, `<widget …/>`) is removed.

## Dialogue

Each conversation played becomes one dialogue entry, keyed by its id, with every line of
its script in order: lines of the other characters, prefixed with their name when there
are several, and Shade's lines as the player's. Shade's lines come in up to four
recorded variants; identical ones are merged by the transcript, close ones stay. The
header gives the characters and the conversation id without `VO.ML.` (it tells, for
example, that a line follows a failed run). Conversations without lines in the texts
(cinematics only, bark triggers) are left out. The lines are those of the script: the
saves do not say which optional lines played.

## Progress

`progress.ts` turns a profile into progress items:

- each act completed (`Unlock.Cam.Tour<n>Done`), with the game's result and its own
  summary of the act; the act under way as an ongoing item;
- each planet raced on in each act, with the planet's description the first time;
- each favour granted by a character (`Unlock.Cam.Favours.<code>`), with its name;
- each encounter completed, with the game's one-line brief;
- the number of runs finished and failed (an item is new when the count changes).

## Timeline

- Every copy of the profile is one save. The first one tells everything played before
  the app as a prologue; each later one, what was added since.
- With no playtime, the module gives an in-game clock that counts steps of progress
  (conversations, events started, runs ended), two minutes each: one step is enough for an
  episode, and a profile that went back (another account, a reset) drops out of the
  canonical branch. The interface and the prompts show no playtime for this game.

## Known gaps

- No place per episode, no date.
- The order of events inside an episode is the order of the conversations only.
- Racing memories (the podracing missions) are not named: their assets do not match the
  text keys found.
- The CLI has no Oodle decompression: from Node, the episodes have no dialogue.
- A game update may change the save or archive formats; the readers then fail and the
  chronicle loses the dialogue or the progress until the module is fixed.

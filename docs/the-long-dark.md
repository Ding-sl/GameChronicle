# The Long Dark

What the module in `src/core/games/longdark/` reads, and how. Formats were worked out in
December 2026 from the game's own files (Unity 6000.0, IL2CPP), from public saves and from the
notes and test saves of two MIT-licensed save editors,
[TLD-Save-Editor-3](https://github.com/FINDarkside/TLD-Save-Editor-3) and
[TldSaveEditorWindows](https://github.com/YohanWD/TldSaveEditorWindows): only facts were taken
from them, no code.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Saves | the journal, one page per in-game day; statistics, missions, objects carried | everything |
| Profile `profile_survival` | a record of each survival run that has ended | the end of a run |
| `tld_Data\StreamingAssets\Bundles\Windows\ui\localization` | the game's texts in every language | names and missions, in the writing language |

The game is three programs, all called `tld.exe`: survival in the install folder, WINTERMUTE's
episodes 1 to 4 and episode 5 in folders of their own under `tld_dlc`. The texts of the first one
hold those of the others that the module needs.

## Saves

`%LOCALAPPDATA%\Hinterland\TheLongDark\` holds the story's saves (`story<n>`, `autosave<n>`,
`checkpoint<n>`), and its subfolder `Survival` those of survival (`sandbox<n>`). A survival run
has one file, which the game overwrites, and deletes when the character dies.

A save is raw LZF data (`lzf.ts`): no header, no checksum. A control byte below 32 announces that
many bytes plus one to copy; otherwise its 3 high bits are a length (7: the next byte is added),
plus 2, and its 5 low bits with the next byte an offset backwards, plus 1. The result is a JSON
object:

| Field | Content |
| --- | --- |
| `m_DisplayName` | the name of the save, typed by the player for a survival |
| `m_Timestamp` | when it was made, in the PC's local time |
| `m_GameMode` | `SANDBOX`; `STORY`, `CHECKPOINT` or `AUTOSAVE`; `CHALLENGE` |
| `m_Episode` | the story's episode: `One` to `Five` |
| `m_Dict` | the parts, each LZF-compressed JSON: base64, or a list of bytes in older versions |

Only the part `global` is read. Its sections are texts that hold JSON, and so are some of their
fields. This JSON may hold `NaN` and `Infinity`, and older versions write number keys without
quotes: `json.ts` turns them into standard JSON when `JSON.parse` refuses it. Recent versions
leave out the values equal to their default; a value of another type is an error, and so is a
missing section.

| Section of `global` | Content |
| --- | --- |
| `m_GameManagerSerialized` | `m_GameRandomSeed`, drawn when the run begins; `m_Location`, the place (both in `m_SceneTransitionDataSerialized` in recent versions) |
| `m_TimeOfDay_Serialized` | `m_HoursPlayedNotPausedProxy`, in-game hours survived; `m_UniStormDayNumberProxy`, the day |
| `m_LogSerialized` | the journal: `m_LogDayInfoList`, `m_TodayLogDayInfo` (its day is `m_DayToLogEndOfDayInfo`), `m_GeneralNotes` |
| `m_PanelStatsSerialized` | counters, by the signed CRC-32 of the game's name for them (`WolvesKilled`) |
| `m_StoryMissionDataSerialized` | missions and objectives, with the keys of their texts |
| `m_ExperienceModeManagerSerialized` | the difficulty |
| `m_Inventory_Serialized` | the objects carried |

A page of the journal has the places entered, in order (`m_LocationLocIDs`, with the region of each
in `m_RegionLocIDs`), what was suffered (`m_Afflictions`), the hours of rest, the lowest and the
highest condition, and the note typed by the player (`m_Notes`).

## Texts

The bundle is UnityFS, made of LZ4 blocks. Its only file is a serialized file of version 22, with
one object per language (`English`, `French (France)`…): a list of keys, each with its texts, of
which the first counts, then 16 bytes. `unityBundle.ts` decompresses only the blocks of the
language asked for. The file is read again when it changes.

The saves carry the keys of the places, regions, missions and objectives, so the module holds no list
of them. It only holds the keys of the injuries and illnesses, which the journal gives by an internal
name (`FoodPoisioning`, as the game spells it).

## Parties

- A partie is a run: `survival-<seed>` or `story-<seed>`. Two runs that follow each other in the same
  slot are two parties; all the saves of a story are one.
- The app's copies are `<backupRoot>\<partie>\<date>_<file>`, the date being the one written in the
  save. A copy of another size than the save is made again.
- There is no playtime. The in-game hours survived stand in for it, to leave out the saves the player
  came back from; they are given to the writer as in-game hours and never shown as time played.

## Episodes

Without a playtime, two saves less than 20 minutes apart are in the same session. A survival run has one
file, so each copy usually makes an episode; a long sitting of the story, whose saves may be further
apart, may be told as several.

`progress.ts` turns a state into progress items. Days, counters and notes are worded after the last save of the
episode before, and their ids hold what they were compared with: when an older copy appears between two
episodes, the later one is told again. When that save cannot be read, the later episode waits as it is.

- each day of the journal: regions and places, injuries and illnesses, rest, condition. A day already
  begun in the previous episode is told from where it was left. When more than 100 days are told at
  once, their usual rest and condition are left out;
- in survival, how much each counter has moved: animals killed, struggles, blizzards, objects crafted,
  fires. The game counts the weight of the fish caught, not their number, so only the fact is told, however
  little it adds;
- missions and objectives completed or under way, but for those the game keeps hidden
  (`invisibleInJournal`);
- in survival, the documents in the pack, by their title: the text `GAMEPLAY_<object>` of an object whose
  name says that it is to be read. Those without such a text are left out;
- the in-game hours reached, with what the game does not record, so that a quiet session stays short.

Risks, bonuses and passing pains of the journal are left out. A place without a name in the game's texts
is left out too.

### Notes typed by the player

They are part of the facts unless the setting is off. The id of the facts follows the notes either way,
so the setting changes no episode by itself: it counts for the texts written afterwards and for a full
regeneration. An episode already written keeps what it says of a note, and goes with the next requests
as every earlier episode does.

## Runs that have ended

The profile (`profile_survival`, in `Survival`, with the version that wrote it at the end of its name;
`user001` in older versions) has a list `m_SandboxRecords`. `records.ts` reads from each record its name,
difficulty, in-game hours, end date, cause of death (the key of a text), journal and statistics.

The names and types of these fields come from the game's metadata. **No filled record has been read yet**:
one that is not exactly as expected is left out, with a warning in the diagnostics.

- A record closes a run when it can be that run only: same name and difficulty, no fewer hours, a later date,
  the same finished days with the same places and regions, at least two places in common, and a save that
  is no longer in the game's folder. It then makes the last episode.
- A record that contradicts every known run is a partie of its own, `record-<end date>`, with one episode
  and no save.
- In doubt, it is neither: the same run is never told twice.
- The profile is copied to `<backupRoot>\records\` when it holds a record not copied yet.

A file that cannot be read is a doubt too, but one that may pass, so an end it touches is not told nor taken
away: it waits in its place, and an episode already written stays as it is. That is so when:

- another run, old enough, has no readable save at all: the record may be its own. If no readable run fits,
  the end waits on that run;
- the last save of the run cannot be read;
- a profile that cannot be read, or a copy of one, may hold another end. A copy is named after its latest
  record: when that one is known from elsewhere, the copy hides nothing.

The latest record of a copy that cannot be read is shown as a partie that waits, when no known run may have
ended then. Any other partie that is not found gives an error naming the first unreadable file it may be in.

## Known gaps

- Not checked on real files: the survival records, as said above, and WINTERMUTE saves made by the
  current version. Whether each of its episodes keeps the number drawn at the start is not known: if it does
  not, each episode is a partie of its own. That a survival's file is gone once its character has died has not
  been checked either: a record whose run still has its file is in doubt.
- Episode 5 is not read: where it saves is not established.
- Challenges and events are not read, nor survival saves left by versions older than the `Survival` folder.
- No dialogue is told: no list of the lines heard was found in the saves.
- A document dropped or stored before the copy is missed, and what the documents say is not read.
- In the story, the journal may lack the places of a day: it is then said to have none recorded.
- A run that continues after its character's death (Cheat Death) has not been tried.
- A long run's save is large: opening the game's page reads each copy once per launch of the app.
- A game update may change the formats; the readers then fail, and the episodes wait until the module is fixed.

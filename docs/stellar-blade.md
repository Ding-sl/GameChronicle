# Stellar Blade

What the module in `src/core/games/stellarblade/` reads, and how. Formats were worked out in
December 2026 from the game's own files (Unreal Engine 4.26); no code from other tools was
used.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Save `StellarBladeSave00.sav` | quests with their dates, scenes played, achievements, camps, playtime | everything |
| Scene assets (IoStore archives) | the lines of each scene, who says them and when | dialogue |
| `Game.locres` (`.pak` archive) | the game's texts in each language | everything above, in the writing language |

The game overwrites its save as the player goes and keeps the state before it in `Backup`. Further
back, the save itself tells a lot: see
[Sessions before the first copy](#sessions-before-the-first-copy).

## Saves

`%LOCALAPPDATA%\SB\Saved\SaveGames\<account>\` holds `StellarBladeSave00.sav` and
`Backup\StellarBladeSave00_Old.sav`; `StellarBladeSetting.sav` is not read. A save is `EVAS`, a
number (u32), then a GVAS file of class `/Script/SB.SBSaveGame`, read as described in
[unreal-engine.md](unreal-engine.md#saves).

| Property | Content |
| --- | --- |
| `DataMap_int64`, `DateTime` | when the save was made (UTC) |
| `DataMap_int64`, `EndingTimeStamp_<ending>` | when each ending was reached (local time), 0 for the others |
| `DataMap_int32`, `PlayTime` | playtime in seconds, New Game+ included |
| `DataMap_int32`, `NewGamePlusPlayCount` | number of the New Game+; 0 in the first run |
| `NewGameCreateTime` | when the run began (local time): what tells one run from another |
| `DataMap_SBQuest` | quests completed, failed and under way, with the date of their last change; stages and tasks with their state |
| `TheaterStorage`, `LevelSeqPlayingSet` | internal names of the scenes played, in the order of the first time |
| `SBAchievement`, `AchievementList` | what the game counts, in the order it happened |
| `UIStorage`, `RedDotArray` | among other things, the camps found (`DED10_Camp_01`) |
| `DataMap_SBActor`, `SoundEventAlias` | the camp of the last rest: the place of the episode |
| `NewGamePlusBaseData` | in a New Game+, the end of the run before, under other names |

In the achievement list:

- `Complete_Quest_<quest>`: a main or side quest completed;
- `Kill_Character_<zone>_M_<enemy>`, sometimes with a number: the first of a kind of enemy killed there;
- `<region>_<area>_EnterZoneTrigger` or `_EnterZone`: an area entered;
- `Ach_Album_Unlock_Item_<document>`: a document found.

A property that is absent has its default value: a run that has just begun may lack whole parts. Once
a quest is completed, a save without one of them is refused, and so is one with a property that
is there and cannot be read, or is of another type than expected, rather than counting less.

## Scenes

`SB\Content\Paks` holds `.pak` archives for the texts and IoStore archives for the assets
([unreal-engine.md](unreal-engine.md#archives)). They are neither encrypted nor signed. A scene of
the save is the asset of that name under `GameDesign`; there may be several, one of which
refers to the other.

In an asset (`sceneAsset.ts`), each line is a text key (`Seq_…`, after its length), closely preceded
by the key of the speaker's name (`Seq_Actor_…`) and followed by its start and its end: a byte 1
and an i32, then a byte 0 or 1 and an i32, in ticks of 1/24,000 of a second. The start may be
negative. Neither the order of the file nor the number in the key is the order of the scene: the
start is.

A scene also has the lines of the scenes its asset refers to, but for the transitions shared by many
(`Common`). `scenes.ts` puts these parts in the order they are played:

- The asset's header gives, at 40, 44 and 48, where its imports (ids of 8 bytes) start, then its exports
  (72 bytes each, with their own id at 56), then what follows them. At 52 and 56 are the start
  and the size of the last table before the data. A part is the import that has the id of one of
  its exports.
- In the data, an import is written as an i32, -1 for the first one, -2 for the next. A sequence (`LevelSeq`)
  gives the start and the end of the part 16 bytes further, in the form used for the lines.
  A list of scenes to play (`Theater`) gives no time: its own order counts.
- A part keeps its lines together. One that is only named, without a place, comes last.
- When two assets have the scene's name, the one that refers to the other comes first, else the one
  that has lines.

Scenes named `TS_*` and `*_QTE_Fail` or `*_QTE_Success` are the ways a scene can go on. They are
told only when the save lists them: so are the player's choices.

The game itself refers to parts it does not have: they are left out. A scene the save lists always has
its asset: without it the archives are being updated, or incomplete, and the episodes wait.

The lines are read once from the archives, then kept in `cache/stellar-blade-scenes.json` of the
app's data, until an archive changes.

### Which scenes are told

The story and the quests: films, conversations, talks at the camps, what is said during a quest. Left
out (`story.ts`):

- spawns, gestures, turns of a fight, the greetings and set phrases of shops and passers-by;
- a scene of a single line outside films, conversations and quests: called out in passing.

A line that several scenes share is told once, with the first. EVE's lines are marked
`(the player's character)`; only those of a choice are given as the player's own words.

## Episodes

`story.ts` turns a state into progress items:

- each quest completed, or ended without being completed, with the game's own summary. One
  main quest has a summary but no title;
- each boss defeated: an enemy whose name the game files as a boss's (`Char_M_<enemy>_Name`).
  A boss met again in another area is said so; two forms of one in the same area are one fight;
- each area entered that has a name (`StringTable_Activity`), and the city. The places a boss waits
  in are left out: they have its name;
- each camp found, when it was found after the oldest save known;
- each document found, by its title. Door codes, filed with them, are left out;
- the ending chosen, with the game's own text.

The quests with a title make the quest journal, with the tasks under way.

## Sessions before the first copy

The save dates its quests and keeps its scenes and its achievements in order, so what was played
before the oldest save known is not one prologue: `pastSessions.ts` cuts it into sessions.

1. The quests completed or lost and the ending are sorted by date. Three hours without any start another
   session. The save gives the ending in local time without its time zone, and the PC may have another
   one since. It is placed at the earliest time the save allows: after the last main quest before
   it, dated in UTC, no more than 14 hours before the local time, and at the same minute.
2. Each completed quest is found in the list of scenes, by the scene that ends it for the main quests and by its
   name in the scenes for the others, and in the achievements by `Complete_Quest_<quest>`.
3. Each session takes both lists up to the last of its quests. What comes between two sessions goes to
   the later one. A scene of a quest seen long after it does not count: the largest set of
   quests that follow the order of the sessions is kept, and the others are placed by
   their scenes before the later sessions.

A save the player came back from, by loading an older one, is left out first: the oldest one kept is
the one read here. These states are saves worked out from it. Their playtime is not known, nor that of the
session the oldest save was made in: these episodes have none, and only the order counts. Saves of
that session far apart are kept in one episode by repeating the state of the first between them,
since the timeline has no playtime there to tell that it went on. When the camps were found is not
known either: those of the oldest save are in no episode.

A session without any of these dates leaves no trace: it is told with the next one.

## Runs

- A partie is a run: `run-<seconds>`, from the time it began. A New Game+ replaces the run before in the
  same file and is another partie (`runs.ts`).
- A New Game+ keeps the scenes and the documents of the run before, which are taken off: only scenes
  never seen before are told. Its quests, bosses, areas and camps start over.
- The end of the run before is in the save of the New Game+: it is added after the last save known of
  that run, with the ending, unless that save already tells it all. The run is recognised by the
  dates of its quests; one without a date says nothing.
- When no save of the first run is left, it is read from there as a whole, as
  `run-<seconds of the New Game+>-before`. Of a later run, what the ones before it did
  could not be told apart: it is left out.
- A save of a run that tells more playtime than its New Game+ was given up, by loading an older one
  before that New Game+: it is left out.
- The playtime goes on from one run to the next, and the save does not tell what it was when a New Game+
  began: the first session of a New Game+ has none, the next ones do.
- The app's copies are `<backupRoot>\<partie>\<seconds>-StellarBladeSave.sav`, `<seconds>` being the
  time written in the save. None is made of a file the game replaces meanwhile. A copy counts only if
  it holds that save: one cut short, damaged, or taken as the game was saving, is made again while the
  game still has the save.
- While a copy cannot be opened, or is damaged, nothing is read of its run, nor of those its New
  Game+ came from: without that state the sessions would be cut otherwise, and episodes already
  written would change. The error names the file. The other runs are read, unless that copy
  is the only save of its run: nothing then tells which run it goes with.

## Known gaps

- What the player wears and carries is not told.
- The ending is dated too early, by up to about a day, when it comes more than an hour after the last main
  quest, and is off by less than an hour in the few time zones that do not differ from UTC by whole
  hours. It may then be told with the session before. Far from any quest, it is told with what came next.
  A main quest done again in the hours after the ending makes it later: no save like that was seen.
- No count of the player's deaths was found in the save.
- A scene stopped before its end is told up to its end.
- A few speakers have no name in the game's texts: their lines are given to an unknown voice.
- The game has a few texts in English only: they are given in English in the other languages. One without
  an English text is not told, whatever the language: an episode must be the same in all of them.
- Scenes are read from patch archives (`…_P.utoc`) first; the texts are not. The known versions have none.
- From the command line, there is no Oodle decompression: the episodes are marked as unreadable.
- A game update may change the save or archive formats; the readers then fail, and the episodes
  wait until the module is fixed.

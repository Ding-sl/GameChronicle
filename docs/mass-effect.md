# Mass Effect Legendary Edition

What the module in `src/core/games/masseffect/` reads, and how. Checked in December 2026
on the Legendary Edition's three games.

## Sources

| Source | Content | Used for |
| --- | --- | --- |
| Saves `*.pcsav` of the three games | story flags and counters, journal, date, time played, level, map, Shepard | everything |
| Packages `.pcc` | the quests (`BioQuestMap`), Mass Effect 1's texts | missions |
| Talk tables `.tlk` | Mass Effect 2 and 3's texts | missions, places |

The saves hold no dialogue: the chronicle comes from the missions, the choices, the squad
and the places.

## Saves

`Documents\BioWare\Mass Effect Legendary Edition\Save\ME1|ME2|ME3\<career>\*.pcsav`, one
folder per career. `PROFILE` folders hold settings; `ME1\Char` holds an export of each
Shepard who finished Mass Effect 1, overwritten each time, which names its career: it
counts as a save of that career when its folder is known. `saveFile.ts` reads one save
of each game down to the same form.

| Game | Format |
| --- | --- |
| 1 | package magic `0x9E2A83C1`, chunk table, zlib chunks; payload version 50 |
| 2 | not compressed, version 30; holds a second plot table, the imported Mass Effect 1 story |
| 3 | not compressed, version 59 |

Strings are an `i32` length with the terminator (negative: UTF-16), booleans a `u32`,
dates four `i32` (seconds of the day, day, month, year) in local time. Lists have a count
but no size, so everything before the plot table is walked through. The field layouts
were checked against the published ones of the Trilogy Save Editor; no code was copied.

- **Plot table**: flags packed 32 per word, then counters (in order in the first two
  games, as id and value pairs in the third).
- **Journal**: for each quest, the indexes of the tasks reached, and for Mass Effect 3 the
  index of the goal under way.

The app copies every save, of every career, to `<backupRoot>\ME<n>-<career>\` as
`<seconds>-<file name>`, `<seconds>` being the file's modification time.

## From careers to Shepards

The saves name no link between games; `careers.ts` finds it in the story flags:

- **1 to 2**: the plot table imported by Mass Effect 2 is the one of the end of Mass
  Effect 1. A career matches when the shared flags make up at least 80 % of both.
- **2 to 3**: Mass Effect 3 keeps nearly all the flags of the story it starts from. A
  career matches when at least 97 % of its flags are there.

Careers with too little story (500 flags, 1,000 for Mass Effect 2) are not compared. When
several careers come from the same one, the one played last goes on with it; the others
are parties of their own. A partie is named by its first career (`ME1-<career>`), its
saves `me<game>_<date>`; the time played adds up from one game to the next. Saves of a game
made after the next game was begun are left out. A partie played less than fifteen minutes
is provisional.

## Packages

`package.ts` reads the Legendary Edition's `.pcc`: a header with a table of chunks of
about 1 MB, each cut into Oodle blocks; name, import and export tables; then objects, whose
tagged properties come before their own binary data. Only the chunks asked for are read,
decompressed by the app's `oodle_decompress`.

| Game | Quests of the base game | Texts of the base game |
| --- | --- | --- |
| 1 | `BIOC_Materials.pcc`, `PlotManager*.pcc` | `GlobalTlk_tlk` in `Startup_<FR, INT, RU, ES>.pcc` |
| 2 | `Startup_INT.pcc` | `BIOGame_<FRA, INT, RUS, ESN>.tlk`, `BioGame_Update_<…>.tlk` |
| 3 | `SFXGameInfoSP_SF.pcc` | `BIOGame_<FRA, INT, RUS, ESN>.tlk` |

DLC and mods (`BioGame\DLC\DLC_*`) add to both and override them in load order: the rank is in
`AutoLoad.ini` (`ModMount`) for the first game, at 0x0C of `Mount.dlc` for the second, at
0x10 for the third. The games have no Chinese nor Portuguese texts: both use English.

- **Quests** (`questMap.ts`): for each, whether it is a mission; its goals (title, text,
  flag set when reached); its tasks (title, text, whether it ends the quest).
- **Texts** (`talk.ts`): Huffman-coded, under a number. Mass Effect 2 and 3 have variants
  for a female Shepard. `gameData.ts` removes the markup; a variable becomes "…".

Quests and texts are read once per app run, which takes about a second.

## Quest panel and journal

`progress.ts` keeps the missions, plus a short list of assignments that are large stories
(asteroid X57 and the squad's own stories; the Normandy's wreck, Firewalker, Overlord and
Arrival; in Mass Effect 3 Grissom Academy, the bomb on Tuchanka, the rachni, Admiral Koris,
the geth consensus, the Ardat-Yakshi monastery and the scientists who left Cerberus), less
the arena challenges and errands that Mass Effect 3 and the mod Expanded Galaxy file as
missions. A mission's name is the title of the last
goal reached; it is completed once a task that ends it is reached. Its objective is the last
task reached, or the goal under way in Mass Effect 3.

## Progress

Progress items:

- the beginning of each game, and who Shepard is (gender, origin, reputation);
- each mission's goals and tasks reached, with the game's texts, and its completion;
- major choices, squad (recruited, loyal, dead) and romances: the table in `events.ts`,
  from story flags to a sentence. It is ours; flag numbers were checked against the
  public databases of Legendary Explorer and the Trilogy Save Editor;
- whether Shepard leans towards Paragon or Renegade, without the points.

The items of a finished game stay in the next ones, so that nothing is lost when a game is
finished and the next one begun in one session.

## Places

The saves name the map (`BioP_CitHub`). `places.ts` maps the beginning of the name to a
place, whose name comes from the texts, else in English. The game comes first: "Mass
Effect 2 · Omega". Maps without a known place (uncharted worlds, N7 missions) give none.

## Known gaps

- Mass Effect 3's missions have short texts and no outcome: its episodes are told mostly
  from choices.
- A goal decided by a condition rather than a flag is not known to be reached: the
  mission then keeps its first text.
- Assignments, N7 missions and war assets are left out.
- A romance that ended is not told: the flags do not say it reliably.
- The CLI has no Oodle decompression: from Node, episodes have no mission nor choice.
- A mod may add quests or texts; an unreadable package is left out with a warning.

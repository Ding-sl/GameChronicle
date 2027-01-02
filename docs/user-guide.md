# User guide

How to install the app is in the [README](../README.md#install). The installer makes a
per-user install with a Start menu entry and an uninstaller. When the app is removed, its
[data](#data) stays where it is, unless "Delete the application data" is ticked: the data
folders then go to the recycle bin. Up to version 0.1.1, they were erased for good.

To update, run the new version's installer. When it finds an older version, it offers to
uninstall it first or to install over it. Both keep your data, as long as "Delete the
application data" stays unticked if the old version's uninstaller opens.

## Games

[Supported games](games/README.md) compares the games the app reads; each one has a page that
says what its story tells, what its saves leave out, what the app does not read yet and what it
needs ([en français](games/README.fr.md)). The app says the same on the game's page, under
"What the story tells", before you enable it as well as after.

## Use

The app opens on its game hub, split into tabs: Enabled (the games you play),
Available (supported games to enable, new ones marked), Unsupported (installed games the
app cannot read) and, when needed, Removed. Games show as wide banners, their
actions appearing over the image on hover or focus, or as a table (a setting), sorted
by name or by last played. Choosing a game opens its page beside the list of the games
of its tab (with a filter): its image, actions, playthroughs and details. Pick a
game and a playthrough (a character in Skyrim, a save slot in CONTROL, Kliff in Crimson
Desert, Shade in Galactic Racer, a Shepard in Mass Effect, a folder of saves in
Kingdom Come, a save slot or its New Game+ in Mortal Shell II, a run in Stellar Blade,
a survival or a story in The Long Dark, a character in Starfield, a campaign in Baldur's Gate 3,
a character in Elden Ring),
the last one chosen being marked; the chronicle opens in the same panel. Each game shows its image
from the launcher's cache on the PC (Steam, Xbox, GOG), else its executable's icon, else
its initials; nothing is downloaded. The menu at the bottom of the window leads to
"Games" (the hub) and "Settings". Secondary actions are icons: their label shows on
hover and on keyboard focus. An update of a chronicle:

1. copies the playthrough's new saves and dialogue histories to the backup folder;
2. splits the saves into sessions and episodes;
3. asks Claude (or the service chosen) to write the missing or outdated episodes, the
   summary of each complete chapter (ten episodes), then "Status".

By default, a chronicle is only written when you press "Update": opening it, or closing its
game, only copies the new saves (step 1), so none is lost meanwhile, and a line above the
chronicle says how many episodes are left to write. "Update the chronicle automatically",
in a game's settings, makes its chronicles write themselves: the whole update then runs
when a chronicle opens and when you close the game, whichever screen is shown, even with
the window minimized or hidden: the app watches every enabled game while it runs. Without
its chronicle on screen, the app continues the playthrough of the game's latest save, and
only once that chronicle has its first episode: a whole new chronicle is only written from
its own screen, but its saves are copied all the same. A line above every screen says what is being written and has a Stop button.

| Control | Effect |
| --- | --- |
| Update | Backup, then only what changed is rewritten. |
| Regenerate all | Rewrites every episode and chapter summary, except the episodes you corrected (asks for confirmation, with the number of texts to write). The threads you removed from "Status" are forgotten. |
| Export (icon) | Saves the chronicle as a Markdown file, where you choose. |
| Stop | Shown while writing: stops the call under way and restores the chronicle as it was. |
| Add a note (icon) | Free note per episode, saved as you type; the next update takes it into account. |
| Edit (icon) | On a written episode: opens its title and story for you to correct (see below). |
| Earlier versions (icon) | On a rewritten or corrected episode: its earlier texts (5 kept), one of which can be put back. |
| To do | The player's own to-do list for this playthrough ("sell the golden claw"). A task can be linked to an episode (the latest one by default) and is then also listed on that episode's card. Never sent to the writing service, never changed by an update. |
| Journey | Below "To do", closed at first: the playthrough at a glance. The period covered, from the first episode's date to the last one's, the time played according to the game's counter, the current level, a table with one row per episode (date, duration, level, places) and the places of your saves, with links to the episodes. A duration the saves do not give is counted as missing, not guessed. The places are where the game set you at each save, not every place you visited. Games that give neither playtime, level nor place do not have it (Crimson Desert, Star Wars Galactic Racer). |
| Add a task (icon) | On an episode card: new task linked to that episode. |
| Add to tasks | Next to each open thread of "Status": copies it into the to-do list. Ticking that task off then removes the thread from "Status". |
| Remove (icon) | Next to each open thread of "Status": takes it off the card at once, because it is done, not worth picking up or wrong. The next updates are told not to bring it back, unless a later session does. "Removed tasks", below, lists them with "Put back". |
| Ctrl+F | In a chronicle or the settings: goes to its search. |
| Settings (menu) | App settings: languages, theme (Windows, light, dark), colours (gold, frost, forest, blood and ash), text size (50 to 150 %), games view (wide banners or table), icon size (32, 48 or 64 px), what the window's close button does (see below), writing service and its model (with "Test the connection"), and the diagnostics: "Run diagnostics" checks that the service answers, that the app's files can be read and that the latest playthrough of each enabled game is read in full. "Quick access", beside the settings (above them in a narrow window), leads to each section; Save and Cancel stay at the bottom of the window. "Search the settings", at the top, keeps only the settings whose title, explanation or choices have a word starting with each word typed, case and accents aside ("notif" finds "notification"); a section whose title matches stays whole, and the notifications, the writing service, the diagnostics and "About" count as one block each. Save waits while an update runs if the writing service, its address, its model or its context size was changed, as the update goes on with the former ones. A change made to a setting the search hides is kept and saved; when a field must be corrected before saving, the search is cleared so that it shows. |
| About | At the bottom of the settings: the app's version, its licence, and links to the project's pages (new versions, reporting a problem, contributing). |
| Game settings (icon) | On a game's hub tile, its page or its chronicle: whether that game's chronicles update automatically (off by default, see above), its folders (saves, backups), "Save copies": the space the copies of its saves take, and a button that removes those the story no longer needs (see [below](#cleaning-the-save-copies)), and "Data backup": export of the game's chronicles, notes and tasks to a JSON file, and import of such a file (replace, merge or skip the playthroughs already here; a safety copy of the current data is kept first). Save and Cancel stay at the bottom of the window; Save waits while an update runs, which would go on with the former settings. |
| Open in File Explorer (icon) | On the hub: opens the game's install folder, when it exists on the PC. |
| Enable / Disable (icons) | On the hub: move a game between Enabled and Available. A disabled game keeps all its data. |
| Delete (icon) | On the hub: sends a game's chronicles, notes, tasks and caches (and, if ticked, its save copies) to the recycle bin after a confirmation that offers an export first. The game then waits in the "Removed" tab, where "Put back" makes it available again. |
| Ask for support (icon) | On an unsupported game of the hub: after a confirmation, opens GitHub in your browser, either to look for an existing request or to fill in a new one, with the game's name and store already there. Nothing is posted until you submit the form. |
| Hide (icon) | On an unsupported game of the hub: hides its name; it moves to Removed, where "Show again" brings it back. |

While episodes are being written, the chronicle is hidden behind a work screen and every
other control is locked.

The app only reads the game folders, so it can run while the game is open.

### Correcting an episode

When an episode gets something wrong, "Edit" opens its title and story. Saving replaces the
text at once; the former one joins the earlier versions. "Status", and the chapter's summary
if there is one, are then rewritten from your text (one or two calls to the writing service).
Stop, or a failure, keeps your correction: they are rewritten at the next update. The other
episodes do not change: correct them too if they repeat the mistake.

Your text then stays word for word, even after "Regenerate all" or a new version of the app.
If you play the same session further, or change the episode's note, the next update completes
the episode from your text: its facts stay, the wording may change. Putting back a version
from before your correction cancels it.

To have the writing service correct the episode instead, add a note that says what is wrong:
the next update rewrites the episode with it.

### Cleaning the save copies

The app writes the story from its own copies of your saves, which add up over the months. In a
game's settings, "Save copies" says how much space they take. "Clean up the copies" looks for
those the story no longer needs; this may take a minute. Nothing is removed on its own, nor
without your agreement:

- the app reads each playthrough with and without these copies, and proposes them only when no
  episode, quest, death or place changes. The game must be installed and its saves readable,
  otherwise the app says that it could not check and leaves everything in place;
- a copy whose save is still in the game stays, since the app would copy it again;
- the backup folder must be apart from the game's own folders, neither inside them nor around them:
  otherwise nothing is removed;
- a dialog says how many files would go and their size, then asks. The files go to the Windows
  recycle bin: the space is freed once you empty it. Until then, they can be restored from there;
- these copies can no longer be put back in the game: a save you want to keep to play from it
  should be copied elsewhere first.

Skyrim has the most to remove. Crimson Desert, Kingdom Come: Deliverance II and Star Wars Galactic
Racer may have a little; the story of the other games needs all their copies.

### Keeping the app next to the clock

The minimize button sends the app to the taskbar, as usual. To keep it out of the way while
you play, tick "The close button hides the app in the notification area" in the settings:
the close button then hides the window, out of the taskbar too, and the app keeps running
with an icon in the notification area, next to the clock. On Windows 11 the icon may be
under "Show hidden icons", the arrow next to the clock; it can be dragged out of it.

| On the icon | Effect |
| --- | --- |
| Click | Shows the window again. |
| Open (menu) | Same. |
| Update (menu) | Writes the chronicle of the game played last, as its own "Update" button does, once it has its first episode. |
| Quit (menu) | Quits the app. During an update, the window comes back and asks first: quitting stops the update and restores the chronicle. During an import, the app quits once the import has ended; the same goes for a clean-up of the save copies. |
| Tooltip | What the app is writing, or what it last wrote. |

Launching the app again while it runs only brings its window back.

### Windows notifications

When the app's window is out of sight (hidden next to the clock, minimized, or behind
another window), Windows notifications tell how an update goes: one appears when it starts,
with a progress bar, and is replaced at the end by what was written ("Skyrim — Brynja:
2 episodes written") or by the reason it failed. Nothing of the story itself is in them.
Clicking one brings the window back on that chronicle. While the window is in view, the
screen says it all and no notification appears.

The "Windows notifications" settings turn each of the three on or off (start, chronicle
updated, failure), send a test notification, and open Windows' own notification settings.
Windows only shows the notifications of the installed app, started from its shortcut; if
the test shows nothing, the message under the button says why, and Windows' settings may
have Game Chronicle's notifications turned off, or "Do not disturb" on.

## Writing service

Claude is the default. The settings also offer:

| Service | Needs |
| --- | --- |
| LM Studio, Ollama | the program running on the PC, its local server started, and a model |
| OpenAI, Mistral, OpenRouter | an account and an access key; usually paid |
| Other server | the address of any server that speaks OpenAI's API |

"Find the models" lists what the server offers; "Test the connection" checks that the
model answers. "Context size" must match what the server is set to: a session that
does not fit is summed up in several goes first. How good the recap is depends on the
model.

With a model on the PC, nothing leaves it, and an automatic update waits for the game to
close before writing; "Update" writes at once.
Any other server receives the dialogue, progress and notes of the playthroughs: the app asks
before saving. Access keys are kept in Windows' credential store (Credential Manager),
never in the files below.

## Data

| What | Where |
| --- | --- |
| Config, chronicles, notes, to-do lists, removed threads | `%APPDATA%\dev.local.gamechronicle\` |
| Skyrim backups | `%APPDATA%\dev.local.gamechronicle\backups\skyrim-se\<name>_<id>\` (default; see `backupRoot`) |
| CONTROL Resonant backups | `%APPDATA%\dev.local.gamechronicle\backups\control-resonant\slot-<n>\` (default; see `backupRoot`) |
| Crimson Desert backups | `%APPDATA%\dev.local.gamechronicle\backups\crimson-desert\kliff\` (default; see `backupRoot`) |
| Galactic Racer backups | `%APPDATA%\dev.local.gamechronicle\backups\star-wars-galactic-racer\shade\` (default; see `backupRoot`) |
| Mass Effect backups | `%APPDATA%\dev.local.gamechronicle\backups\mass-effect-legendary-edition\ME<n>-<career>\` (default; see `backupRoot`) |
| Kingdom Come backups | `%APPDATA%\dev.local.gamechronicle\backups\kingdom-come-2\playline<n>\` (default; see `backupRoot`) |
| Mortal Shell II backups | `%APPDATA%\dev.local.gamechronicle\backups\mortal-shell-2\slot-<n>\` (default; see `backupRoot`) |
| Stellar Blade backups | `%APPDATA%\dev.local.gamechronicle\backups\stellar-blade\run-<n>\` (default; see `backupRoot`) |
| The Long Dark backups | `%APPDATA%\dev.local.gamechronicle\backups\the-long-dark\survival-<n>\` and `story-<n>\` (default; see `backupRoot`) |
| Starfield backups | `%APPDATA%\dev.local.gamechronicle\backups\starfield\<name>_<id>\` (default; see `backupRoot`) |
| Baldur's Gate 3 backups | `%APPDATA%\dev.local.gamechronicle\backups\baldurs-gate-3\<campaign>\` (default; see `backupRoot`), only the saves the story needs |
| Elden Ring backups | `%APPDATA%\dev.local.gamechronicle\backups\elden-ring\<sl2, co2 or err>\`, 29 MB each (default; see `backupRoot`) |

Both settings screens write `config.json`; it can also be edited by hand:

```json
{
  "model": "sonnet",
  "gameSettings": {
    "skyrim-se": {
      "documentsDir": "C:\\Users\\me\\Documents\\My Games\\Skyrim Special Edition",
      "backupRoot": "D:\\Backups\\Skyrim",
      "gameDataDir": "D:\\Games\\Skyrim Special Edition\\Data"
    },
    "control-resonant": {
      "saveDir": "C:\\Program Files (x86)\\Steam\\userdata\\12345\\3669870\\remote",
      "gameDir": "D:\\Games\\CONTROL Resonant",
      "backupRoot": "D:\\Backups\\Control"
    },
    "crimson-desert": {
      "saveDir": "C:\\Users\\me\\AppData\\Local\\Pearl Abyss\\CD\\save",
      "gameDir": "D:\\Games\\Crimson Desert",
      "backupRoot": "D:\\Backups\\Crimson Desert"
    },
    "star-wars-galactic-racer": {
      "saveDir": "C:\\Users\\me\\AppData\\Local\\StarWarsGalacticRacer\\Saved\\SaveGames",
      "gameDir": "D:\\Games\\STAR WARS - Galactic Racer",
      "backupRoot": "D:\\Backups\\Galactic Racer"
    },
    "mass-effect-legendary-edition": {
      "saveDir": "C:\\Users\\me\\Documents\\BioWare\\Mass Effect Legendary Edition\\Save",
      "gameDir": "D:\\Games\\Mass Effect Legendary Edition",
      "backupRoot": "D:\\Backups\\Mass Effect"
    },
    "kingdom-come-2": {
      "saveDir": "C:\\Users\\me\\Saved Games\\kingdomcome2\\saves",
      "gameDir": "D:\\Games\\KingdomComeDeliverance2",
      "backupRoot": "D:\\Backups\\Kingdom Come"
    },
    "mortal-shell-2": {
      "saveDir": "C:\\Users\\me\\AppData\\Local\\MortalShell2\\Saved\\SaveGames",
      "gameDir": "D:\\Games\\Mortal Shell II",
      "backupRoot": "D:\\Backups\\Mortal Shell II"
    },
    "stellar-blade": {
      "saveDir": "C:\\Users\\me\\AppData\\Local\\SB\\Saved\\SaveGames",
      "gameDir": "D:\\Games\\StellarBlade",
      "backupRoot": "D:\\Backups\\Stellar Blade"
    },
    "the-long-dark": {
      "sendNotes": "on",
      "saveDir": "C:\\Users\\me\\AppData\\Local\\Hinterland\\TheLongDark",
      "gameDir": "D:\\Games\\TheLongDark",
      "backupRoot": "D:\\Backups\\The Long Dark"
    },
    "starfield": {
      "saveDir": "C:\\Users\\me\\Documents\\My Games\\Starfield\\Saves",
      "gameDir": "D:\\Games\\Starfield",
      "backupRoot": "D:\\Backups\\Starfield"
    },
    "baldurs-gate-3": {
      "saveDir": "C:\\Users\\me\\AppData\\Local\\Larian Studios\\Baldur's Gate 3\\PlayerProfiles",
      "gameDir": "D:\\Games\\Baldurs Gate 3",
      "backupRoot": "D:\\Backups\\Baldurs Gate 3"
    },
    "elden-ring": {
      "saveDir": "C:\\Users\\me\\AppData\\Roaming\\EldenRing",
      "backupRoot": "D:\\Backups\\Elden Ring"
    }
  }
}
```

`model` is Claude's: it accepts a Claude Code alias (`sonnet`, `opus`, `haiku`) or a full model id. An
empty or missing path means the default. `gameDataDir` is the game's `Data` folder, read
to name NPCs and places; by default it is found through Steam's library list. For
CONTROL Resonant, `saveDir` (Steam Cloud `remote` folder of app 3669870) and `gameDir`
(the install folder, holding `data_pack2`) are found through Steam by default. For
Crimson Desert, `saveDir` defaults to `%LOCALAPPDATA%\Pearl Abyss\CD\save` and `gameDir`
(the install folder, holding the numbered archive folders) is found through Steam.
For Star Wars Galactic Racer, `saveDir` defaults to
`%LOCALAPPDATA%\StarWarsGalacticRacer\Saved\SaveGames` and `gameDir` (the folder holding
`SWGR.exe`) is found in Windows' list of installed programs. For Mass Effect Legendary
Edition, `saveDir` defaults to the folder above and `gameDir` (the folder holding `Game`) is
found through Steam or Windows. For Kingdom Come: Deliverance II, `saveDir` defaults to
`%USERPROFILE%\Saved Games\kingdomcome2\saves` and `gameDir` (the folder holding `Data` and
`Localization`) is found through Steam. For Mortal Shell II, `saveDir` defaults to
`%LOCALAPPDATA%\MortalShell2\Saved\SaveGames` and `gameDir` (the folder holding
`MortalShell2.exe`) is found through Steam or Windows. For Stellar Blade, `saveDir` defaults to
`%LOCALAPPDATA%\SB\Saved\SaveGames` and `gameDir` (the folder holding `SB.exe`) is found
through Steam or Windows. For The Long Dark, `saveDir` defaults to
`%LOCALAPPDATA%\Hinterland\TheLongDark` and `gameDir` (the folder holding `tld.exe`) is found
through Steam or Windows; `sendNotes`, `on` by default, sends the notes you type in the game's
journal to the writing service with the rest of the request, and `off` keeps them on the PC.
For Starfield, `saveDir` defaults to
`Documents\My Games\Starfield\Saves` and `gameDir` (the folder holding `Starfield.exe`) is found
through Steam. For Baldur's Gate 3, `saveDir` defaults to
`%LOCALAPPDATA%\Larian Studios\Baldur's Gate 3\PlayerProfiles` and `gameDir` (the folder holding
`Data`) is found through Steam. When the saves are only in Steam Cloud's copy, `saveDir` can be that
folder: `<Steam>\userdata\<account>\1086940\remote`.
For Elden Ring, `saveDir` defaults to `%APPDATA%\EldenRing`; the game's own files are not read.

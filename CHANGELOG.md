# Changelog

What changes for players, version by version. The numbers follow
[Semantic Versioning](https://semver.org): see
[CONTRIBUTING.md](CONTRIBUTING.md#versions).

## Unreleased

- The save made when you quit a game is no longer missed by the copy that follows: the app now
  waits 20 seconds after the game closes, instead of 5, before it copies the saves and updates
  the chronicle. Saving the settings, or enabling another game, during that time no longer cancels
  this copy.
- The copies of your saves are safer, for every game: a copy that is interrupted, or made just as
  the game writes a new save, no longer takes the place of a good one. The save is copied the next
  time. A copy cut short earlier is made again if the game still has the save.
- "Journey", in a chronicle, shows the playthrough at a glance: the time played, the current level,
  a table of the episodes with their date, duration, level and places, and every place where you
  saved, with links to the episodes. It is closed at first, below "To do". Crimson Desert and Star
  Wars Galactic Racer do not have it: their saves give nothing to show there.
- A duration just under an hour no longer shows as "60 min".
- Closing the line that tells how an automatic update went no longer loses the keyboard focus. Neither
  does another update that starts while its "Close" button has it.
- When your saves do not tell how long an episode lasted, the recap is no longer given a duration that may
  be wrong. Texts already written stay as they are.
- When your newest save cannot be read for a moment, the episode before it is no longer written again with
  lines you had given up by loading an older save.
- Crimson Desert: when the copy of your saves fails midway, on a full disk for instance, what you play next
  is no longer told in the same episode as what came before.
- Crimson Desert: when you update just after saving, that session is no longer merged later with the next
  one.
- While a game's files cannot be read, for instance once it is uninstalled, a session too short to
  be told no longer shows as an episode. The later episodes keep their numbers, and the summaries of
  the chapters are not written again for nothing.
- "Save copies", in each game's settings, shows the space the copies of its saves take, and "Clean
  up the copies" removes those the story no longer needs. The app first checks that no episode,
  quest or place changes, then tells you how much would go and asks; the files go to the recycle
  bin. Only some games have copies to spare: Skyrim above all, and also Crimson Desert, Kingdom
  Come: Deliverance II and Star Wars Galactic Racer. The game must be installed.
- The app no longer copies files its story does not use: Skyrim's `.skse` files whose save is gone,
  and the run in progress of Star Wars Galactic Racer.
- New game: Kingdom Come: Deliverance II (Steam version). The recap tells the conversations
  held, with the game's own lines, the quests, what Henry wrote in his journal and the places;
  the quests under way show in their panel. One playthrough per folder of saves. The game
  deletes its oldest automatic saves: the app copies those that are left, and tells them all.
- In "Status", the cross that removes a task no longer ends up alone on the next line: it stays
  beside "Add to tasks".
- A game you hid before the app could read it no longer shows twice, among the games to enable and the
  hidden ones.
- New game: Mortal Shell II. The recap tells the conversations its saves confirm, with the
  game's own lines, the bosses defeated, the shells and their memories, the equipment, the places
  reached and your deaths. Each New Game+ is a playthrough of its own. Everything played before
  the first copy of a save is one prologue episode.
- While you confirm the import of a game's data, the button no longer loses the keyboard focus when an
  update starts: it says why it has to wait.
- New game: Stellar Blade. The recap tells the scenes you played with the game's own lines, the
  quests, the bosses, the documents, the places and the ending you chose, with a quest panel. What
  you played before the first copy of the save is told too, one episode per session, from the
  dates of the quests. Each New Game+ is a playthrough of its own.
- Star Wars Galactic Racer bought on Steam, Mass Effect Legendary Edition bought elsewhere or added by hand,
  and Crimson Desert added by hand are no longer also listed among the games that are not supported.
- New game: The Long Dark. A survival is told from the game's own journal, day after day: the places
  you entered, your injuries and illnesses, the rest, then the animals killed, the documents you carry and
  the missions. WINTERMUTE's episodes 1 to 4 are told from their missions, without dialogue. The notes
  you type in the journal are part of the story, which means they are sent to the writing service: an
  option in the game's settings keeps them on your PC. Everything played before the first copy of a save
  is one prologue episode. How a survival ended is told from the record the game keeps, which has not
  been tried on a real one yet.
- The diagnostics you copy no longer name a Skyrim mod whose file cannot be read; the screen still does.
- Nor do they hold the number of your Steam or Epic Games account, which some games name a folder of
  saves after, nor the name of a Mass Effect character whose notes, tasks or chronicle are damaged.
- The settings of a game can no longer be saved while an update runs, as it would go on with the former
  ones. They can still be left.
- The writing service can no longer be changed while an update runs, as the update would go on sending its
  texts to the former one: "Save" waits for it to finish. The other settings can still be saved.
- Skyrim: names and quest texts a damaged mod file had left missing, or in another language, come back once
  the file is repaired. The diagnostics now report a damaged archive that leaves a name missing.
- Leaving a chronicle while it opens no longer starts an update out of sight, which nothing could stop.
- "Stop", and the buttons of the windows that delete or add a game, no longer lose the keyboard focus
  once pressed.
- New game: Starfield (Steam version), without any mod. The recap tells the conversations with named
  characters, with the game's own lines and your answers, the quests with the entries of your
  journal, the places you set foot in, your skills, traits and background; the quests under way
  show in their panel, contracts and activities in one line each. Going through the Unity goes on
  with the same playthrough. Deaths, the companions' affinity and the powers are not read yet.
- New game: Baldur's Gate 3. The recap tells the conversations you answer in, with the game's own
  lines, your choices and your dice rolls, and the great scenes of the story; the quests and the
  journal, with a quest panel; the places, the companions who join you and the main enemies
  defeated. One playthrough per campaign. Saves are large, so the app only copies the ones the story
  needs. Tried with saves of the game's first versions on Steam; early access is not supported.
- New game: Elden Ring. The recap tells the bosses defeated, the regions in the order of the
  journey, the Sites of Grace, the weapons, talismans and key items, the level and your deaths. The
  saves of ELDEN RING Reforged and Seamless Co-op are read too, as playthroughs of their own.
  Everything played before the first copy of a save is one prologue episode, except for the
  victories dated by Steam achievements when only one of your characters can have won them. The
  characters' quests are not told yet.
- What each game's story tells is now written down: what its saves leave out, what the app does
  not read yet, and what it needs. It is on the game's page in the app, under "What the story
  tells", even before the game is enabled, and on GitHub, with a table that compares the games.

## 0.3.0 - 2026-12-19

- An episode can be corrected: "Edit", on its card, opens its title and story. Your text
  replaces it at once, the former one joins the earlier versions, and "Status" and the
  chapter's summary are rewritten to match. "Regenerate everything" keeps your text word for
  word; if you play the same session further, the episode is completed from it.
- Skyrim: the deaths recorded in the saves reach the chronicle. A character you killed is told
  as dead and no longer as waiting for you, and the bosses of dungeons without dialogue get
  their place in the story. Somebody killed by another hand is not announced: you may not have
  found out yet. At the next update, the episodes where you killed a named character and the
  ones where somebody you talked to died are written again, except those you corrected.
- A task listed in "Status" can be removed when it is done, not worth picking up or wrong.
  The next updates are told not to bring it back, unless a later session does; "Removed
  tasks", on the same card, puts it back. Ticking off a task added to "To do" from "Status"
  removes it there too.
- While the app loads, reads the saves, looks for the installed games or writes a chronicle,
  a small book turns its pages above the message, in the colours of the palette. It stays
  still when Windows' animations are turned off.
- In a game's settings, "Save" and "Cancel" now stay at the bottom of the window, as in the
  app's settings.

## 0.2.0 - 2026-12-16

- Chronicles are now written only when you press "Update": opening one, or closing its
  game, copies the new saves and says how many episodes are left to write. "Update the
  chronicle automatically", in each game's settings, brings back the automatic writing for
  that game.
- A chronicle updates when you close its game even if it is not on screen, as long as it
  has begun and its game updates automatically: the app watches every enabled game while
  it runs.
- New setting: the window's close button can hide the app next to the clock, in the
  notification area, where its icon brings it back or quits. Its "Update" continues the
  chronicle of the game played last at once, like the chronicle's own button, even while
  the game runs with a model on your PC.
- Launching the app again while it runs brings its window back instead of opening a second
  one.
- The settings have a quick access to each of their sections, and Save and Cancel stay in
  view at the bottom of the window.
- Windows notifications follow an update while the window is out of sight: its start with a
  progress bar, then the new episodes or the reason it failed; clicking one opens the
  chronicle. Each kind can be turned off in the settings, which can also send a test
  notification and open Windows' notification settings.
- A search field at the top of the settings shows only the settings whose title,
  explanation or choices have words starting with those typed (Ctrl+F goes to it).
- Closing a game while its chronicle is being updated no longer leaves its last saves
  aside: they are copied, and written if the game updates automatically, once that update
  ends.

## 0.1.2 - 2026-12-11

- Ticking "Delete the application data" when uninstalling sends the app's data
  (chronicles, notes, tasks, and the save copies kept there) to the recycle bin instead of
  erasing it.

## 0.1.1 - 2026-12-11

- The installer shows the app's icon.

## 0.1.0 - 2026-12-11

First public version.

- Turns your saves into a story: one episode per play session, grouped into chapters, and
  a summary of where you left off.
- Five games: Skyrim Special Edition (with the Dialogue History mod), CONTROL Resonant,
  Crimson Desert, Star Wars Galactic Racer and Mass Effect Legendary Edition.
- Your own notes on each episode, and a to-do list, which the app never changes.
- Stories written by Claude, by a model on your PC (LM Studio, Ollama) or by an online
  service (OpenAI, Mistral, OpenRouter or a compatible server).
- Six languages, for the interface and the stories: English, French, Spanish, Brazilian
  Portuguese, Russian and Simplified Chinese.
- Made to be used with the keyboard, a screen reader, zoom, light or dark colours and
  reduced motion.
- Only reads your games' folders, and works on copies of your saves.

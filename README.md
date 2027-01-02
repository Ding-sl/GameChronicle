<img src="src-tauri/icons/128x128@2x.png" alt="Game Chronicle's icon: an open book and a quill" width="96" height="96">

# Game Chronicle

Game Chronicle reads your game saves and tells your playthrough as a story: one episode
per play session, a summary of where you left off, and room for your own notes. Come back
to a game after six months and find out what you were doing.

It is a Windows app, free and open source. The stories are written by an artificial
intelligence of your choice, from what your saves record.

![A chronicle: where a Skyrim playthrough stands, its table of contents, and its latest
episode told in a paragraph, with the player's own note below](docs/images/chronicle.png)

## What it does

- **Episodes** written from your saves after each play session, grouped into chapters.
- **Status**: where you are and which threads are still open.
- **Active quests**, for the games whose saves list them.
- **Your own notes and to-do list**, never changed by the app.
- **Safe for your games**: the app only reads their folders, and works on copies of your
  saves.
- **Six languages**, for the interface and the stories alike: English, French, Spanish,
  Brazilian Portuguese, Russian and Simplified Chinese.
- **Accessible**: built to be used with the keyboard, a screen reader, zoom and reduced
  motion.

## Supported games

| Game | What the story is told from | Needs |
| --- | --- | --- |
| [Skyrim Special Edition](docs/games/skyrim-se.md) | dialogue, quests, places, deaths | the [Dialogue History](https://www.nexusmods.com/skyrimspecialedition/mods/114238) mod |
| [CONTROL Resonant](docs/games/control-resonant.md) | quests, choices, Resonants | |
| [Crimson Desert](docs/games/crimson-desert.md) | missions, quests, what Kliff learned | |
| [Star Wars Galactic Racer](docs/games/star-wars-galactic-racer.md) | conversations, acts, planets, runs | |
| [Mass Effect Legendary Edition](docs/games/mass-effect-legendary-edition.md) | main missions, choices, squad, romances | |
| [Kingdom Come: Deliverance II](docs/games/kingdom-come-2.md) | conversations, quests, Henry's journal, places | |
| [Mortal Shell II](docs/games/mortal-shell-2.md) | conversations, bosses, shells and their memories, places | |
| [Stellar Blade](docs/games/stellar-blade.md) | scenes and dialogue, quests, bosses, documents, places | |
| [The Long Dark](docs/games/the-long-dark.md) | journal of each day, places, injuries, missions | |
| [Starfield](docs/games/starfield.md) | conversations, quests, places, skills | |
| [Baldur's Gate 3](docs/games/baldurs-gate-3.md) | conversations, dice rolls, quests, companions, places | |
| [Elden Ring](docs/games/elden-ring.md) | bosses, Sites of Grace, regions, items | |

Each game's page says what its story tells and what is missing;
[Supported games](docs/games/README.md) compares them
([en français](docs/games/README.fr.md)). Yours is not listed? [Ask for it](../../issues/new/choose), or
[add it yourself](docs/adding-a-game.md).

![The app's home screen: one tile per game, with its image and its name](docs/images/hub.png)

*The playthrough in these screenshots is made up, its story included. The game images
belong to their publishers; the app shows the ones already on the player's PC and ships none.*

## Install

You need Windows 11 and something to write the stories:

| Writing service | Needs |
| --- | --- |
| Claude (the default) | [Claude Code](https://code.claude.com/docs/en/setup), signed in to your own account |
| A model on your PC | [LM Studio](https://lmstudio.ai) or [Ollama](https://ollama.com), and a graphics card up to it |
| An online service | an access key for OpenAI, Mistral, OpenRouter or a compatible server, usually paid for |

1. Download the installer from the [releases page](../../releases).
2. Run it; no administrator rights are needed. The installer is not signed, so Windows
   SmartScreen may warn you: choose "More info", then "Run anyway".
3. Enable your games in the app, pick a playthrough, and the first episodes are written.

To update, run the installer of the new version; the [user guide](docs/user-guide.md)
tells how your data is kept.

The [user guide](docs/user-guide.md) covers the rest.

## Privacy

- No account, no telemetry, no advertising, no update check.
- To write a story, the app sends the dialogue, progress and notes it needs to the writing
  service you chose, and to nothing else. With a model on your PC, nothing leaves it.
- Your chronicles, notes and save copies stay on your PC.
- Access keys are kept in Windows' credential store. The app never sees your Claude
  sign-in: it runs Claude Code, which keeps it.

As with anything written by an AI, a story can contain mistakes.

## For game publishers and developers

Game Chronicle is a free, non-commercial fan project. It contains no game files: it reads
the ones the player already has, on the player's own PC, and never changes them.

If you hold the rights to a supported game and would like its support removed, or have a
concern about it, please open a
[rights holder request](../../issues/new?template=rights-holder.yml).

Game Chronicle is not affiliated with or endorsed by any game publisher or developer,
Anthropic, or any other company named here. All trademarks belong to their owners.

## Contributing

Bug reports, game requests and pull requests are welcome: see
[CONTRIBUTING.md](CONTRIBUTING.md). What each version changes is in the
[changelog](CHANGELOG.md). Please report security problems
[privately](SECURITY.md).

## Licence

Game Chronicle is free software under the [GNU General Public License](LICENSE), version 3
or any later version. It comes with no warranty.

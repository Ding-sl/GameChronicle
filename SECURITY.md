# Security

Please report a vulnerability privately, through
[this form](../../security/advisories/new) (the repository's Security tab, "Report a
vulnerability"), and not in a public issue. Only the latest release gets fixes.

## What matters most

The app reads save files it does not control and passes what they say to a language
model. It must never:

- write to a game's folders;
- let the content of a save or a model's answer run anything, or reach the network;
- send data anywhere but to the writing service the user chose;
- show or log an access key.

## How it is kept that way

- **Network**: the app itself only reaches the writing server the user chose, at fixed
  paths and without following redirects; a server outside the PC needs their confirmation.
  No telemetry, update check or remote content.
- **The model has no tools**: Claude Code is started without tools, MCP servers or a saved
  session, with options set in Rust, out of the page's reach. What a model answers is shown
  as text, never as HTML.
- **The Rust commands are the trust boundary**: they take the narrowest inputs possible and
  never run a shell or an arbitrary program. The app writes only in its data folder and in
  the backup folders of its settings.
- **The page** may load nothing remote (content security policy), and Tauri's permissions
  stay at their minimum.
- **Access keys** are in Windows' credential store. The page can save or remove one, never
  read it, and it is sent only to the address it was entered for.

The commands are listed in [docs/architecture.md](docs/architecture.md).

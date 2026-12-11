## What and why

## Checks

- [ ] The base branch is `develop`
- [ ] `npm test` and `npm run typecheck` pass
- [ ] The title looks like `feat: what it adds` (`CONTRIBUTING.md`, Pull requests), and
      `CHANGELOG.md` says what players will notice, if anything
- [ ] `npm run privacy` reports nothing, and no save, game file or personal data is included
- [ ] If it adds a game: nothing outside its scope, the core's changes being in another
      pull request (`docs/adding-a-game.md`)
- [ ] After a UI change: `npm run contrast`, and keyboard and screen reader use still work
      (`docs/accessibility.md`)

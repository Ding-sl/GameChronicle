## What and why

## Checks

- [ ] `npm test` and `npm run typecheck` pass
- [ ] `npm run privacy` reports nothing, and no save, game file or personal data is included
- [ ] If it adds a game: nothing outside its scope, the core's changes being in another
      pull request (`docs/adding-a-game.md`)
- [ ] After a UI change: `npm run contrast`, and keyboard and screen reader use still work
      (`docs/accessibility.md`)

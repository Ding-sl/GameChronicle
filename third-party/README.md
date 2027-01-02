# Third-party notices

Licences of code and tables transcribed into this repository. Those of the dependencies are
gathered by `npm run licenses` (`scripts/licenses.mjs`) for each release.

| File | Project | Used in |
| --- | --- | --- |
| `cityhash.txt` | [CityHash](https://github.com/google/cityhash) | hashes of CONTROL Resonant: `src/core/games/control/hash.ts` |
| `er-save-editor.txt` | [ER-Save-Editor](https://github.com/ClayAmore/ER-Save-Editor), and [ER-save-Reader](https://github.com/laszloprekop/ER-save-Reader), which comes from it; MIT or Apache-2.0, used under MIT | layout of Elden Ring's saves, names of its items and of two bosses, with their numbers: `saveFile.ts` and `tables/` in `src/core/games/eldenring/` |
| `er-save-parser.txt` | [er-save-parser](https://github.com/zebbedaja/er-save-parser), MIT | layout of Elden Ring's saves, where the event flags are, names of its bosses, Sites of Grace and places, with their numbers: `saveFile.ts` and `tables/` in `src/core/games/eldenring/` |

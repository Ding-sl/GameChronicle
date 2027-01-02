# Accessibility

Accessibility is a priority of this app: every screen must be fully usable with the
keyboard alone, with a screen reader (NVDA, Narrator), at 200 % zoom, in Windows high
contrast mode and with reduced motion. Target: WCAG 2.2 level AA, AAA where cheap.

## Rules for every UI change

- **Native elements first.** Buttons are `<button>`, fields have a `<label>` (or
  `aria-label` when there is no visible text), groups of radios are a `<fieldset>` with a
  `<legend>`. No clickable `div`.
- **Every control has an accessible name** that makes sense out of context
  ("Ajouter une note à l'épisode 3", not five identical "Ajouter une note"). Icon-only
  buttons carry `aria-label` and `title`; the icon is `aria-hidden="true"`.
- **Headings form an outline**: one `h1` per screen, no skipped levels.
- **Focus is managed** when content appears or disappears:
  - opening a screen moves focus to its `h1` (`tabIndex={-1}`);
  - closing a settings screen returns focus to the button that opened it (gear button or
    "Paramètres du jeu"), or to the screen's `h1` when saving new paths rebuilt it;
  - when the button that had focus vanishes (update starting), focus goes to the Stop
    button, and back to the character heading at the end;
  - opening a note moves focus into its text area (only when the user asked);
  - when a task leaves the list that had focus (ticked off, deleted, linked to another
    episode), focus goes to the next task of that list, else to the field that adds one;
    closing a task form returns focus to the button that opened it;
  - when a thread is removed from "Statut", focus goes to the "Retirer" button of the next
    one, else to "Tâches retirées"; when one is put back, to the next "Remettre" button,
    else to the button that removes the thread put back;
  - opening the form that corrects an episode moves focus to its title; cancelling returns it
    to "Modifier", saving moves it to the Stop button as any update does. Escape does not
    close the form: a long text would be lost;
  - a task's "Épisode N" link opens that episode if it is collapsed and moves focus to
    its heading (`tabIndex={-1}`);
  - a quest of "Quêtes en cours" opens a native modal `<dialog>` (`aria-haspopup`,
    labelled by its heading, focus on that heading, background inert); Escape, "Fermer"
    or a click on the backdrop closes it and focus returns to the quest; an episode link
    in it closes it and moves focus to that episode, as a task link does;
  - every modal goes through `Modal.tsx` (native `<dialog>`, `showModal()`, a chosen
    element focused on open); a confirmation is an `alertdialog` described by its
    warning, with focus on the safe choice.
  - closing the diagnostics returns focus to the button that opened them;
  - removing a server's access key, whose button goes away, moves focus to the key field.
- **A link that leaves the app** ("À propos", the game request) is a button: the browser
  opens beside the app, which keeps its focus; a text says so beforehand.
- **A button that works in place keeps focus** while it runs: `aria-disabled`, never
  `disabled` ("Lancer le diagnostic", "Tester la connexion", "Nettoyer les copies", the import and
  export of a game's data, "Arrêter", the dialogs that delete or add a game). So does one that waits for an
  update, which may start by itself while the button has the focus: the menu, "Tous les jeux", the games of
  the sidebar, and, on an episode, "Modifier", "Ajouter une note" and "Remettre cette version".
  So do "Enregistrer" and "Annuler" in a game's settings while an import
  or a clean-up runs: a line above them gives the reason and describes both buttons. The dialogs that
  confirm an import or a clean-up do the same (`ConfirmActions.tsx`): an update may start while one is open,
  and the reason is a live region of the dialog, as the page behind is out of reach. While it has the
  focus, a button that waits is greyed by its colours and not by its opacity, which would take the focus
  ring below 3:1. Once an update has stopped, "Arrêter" goes away: the focus goes to the chronicle's title,
  or to "Fermer" in the bar of the app's own updates.
- **Reading order**: the sidebar (search, "Sommaire", "Quêtes en cours") comes right
  after the header in the DOM, before "Statut", so keyboard, screen reader and
  narrow-window order are the same; the search is a `role="search"` region, the contents
  a `nav` and the quests an `aside`, each labelled.
- **Tables** are native, with a `caption` and `scope` on the headings. Under a width set in `rem`
  the rows stack, each value beside its label, then below it when there is less room still, rather
  than scroll sideways; the column headings
  stay for screen readers, and the labels shown instead have an empty alternative.
- **Collapsible sections** (episodes, chapters, "À faire", "Parcours", "Sommaire", "Quêtes en cours", "Ce
  qui est raconté" on a game's page)
  follow the disclosure pattern: the heading
  stays in the outline and holds a `<button aria-expanded aria-controls>` carrying the
  title; the content is `hidden`, not unmounted, so a note or task being typed survives.
  Only the latest episode and the to-do list are open by default.
- **A control that changes state in place keeps focus**: "Ajouter aux tâches" on an open
  thread becomes `aria-disabled` ("dans tes tâches") rather than `disabled`, which would
  drop focus to the page.
- **Status messages are announced** through the always-mounted live region in
  `ChronicleScreen` (`role="status"`). Visible copies of the same text are
  `aria-hidden` to avoid double reading. Errors use `role="alert"`.
- **Contrast**: text 4.5:1, large text and UI boundaries (input, button borders, focus
  ring) 3:1, in every palette and theme. Colours live in the palette blocks of
  `src/styles.css` (`:root` and `:root[data-theme="light"]` for gold,
  `:root[data-palette="…"]` and its `[data-theme="light"]` variant for the others), never
  elsewhere; each block sets every colour variable. Run `npm run contrast` after any
  change, add new pairs to `scripts/contrast.mjs` and new palettes to its list.
- **Focus ring** always visible on keyboard focus (`:focus-visible`, 3 px, `--focus`).
- **Targets** 44 × 44 px for icon buttons at the normal text size (`2.75rem`), never
  under 24 × 24 px at the reduced sizes (`max(24px, 2.75rem)`).
- **Motion** only decorative, and removed under `prefers-reduced-motion`.
- **A wait that takes the place of a screen's content** uses `Loading` (`Loading.tsx`): the
  animated book is `aria-hidden`, its text stays visible and is the `role="status"`.
- **High contrast** (`forced-colors`): borders that carry meaning switch to system colours.
- **Zoom and text size**: font sizes, widths, margins, paddings and gaps in `rem` (only
  borders, outlines and the visually-hidden box stay in `px`), layout wraps, breakpoints are
  container queries in `rem`; Ctrl + / Ctrl − / Ctrl 0 enabled in the window
  (`zoomHotkeysEnabled`).
- **Language**: `<html lang>` follows the interface language (set by `App.tsx`). Text in
  another language carries its own `lang`: generated recaps (their stored writing
  language), their titles in links included (`EpisodeTitle.tsx`), and the options of the language pickers (each named in its own language).
  New strings go into every dictionary of `src/ui/i18n`; check that the longer languages
  (Russian, Portuguese) still wrap cleanly at 200 % zoom.
- **Symbols**: arrows and separators that a screen reader would read literally get an
  `aria-hidden` visual version plus a `sr-only` text version ("lieux : Rivebois, puis …").

## How to check

1. `npm run contrast`: must print no `FAIL`.
2. `npm run smoke -- a11y`: DOM audit of the chronicle, app settings and game settings
   screens (unnamed controls, unlabelled fields, heading outline, duplicate ids, exposed
   SVG, focus on open and close of each settings screen, collapsible sections, quest
   dialog, regenerate confirmation, bottom menu, icon tooltips, Ctrl+F). Expected output: empty problem lists,
   `expanded` with the contents, the to-do list and the latest episode (and its chapter) at `1`,
   the quests, "Parcours" and the other episodes at `0`,
   `journey` true but for `isOverflowing`, its `journeyAudit` empty and `journeyLink` on "episode-1",
   `toggle` and `questDialog` all true (its `audit` empty), `regenerateDialog` modal with
   role `alertdialog`, named, described, `focus` = "Annuler", `focusBack` = "Tout
   régénérer", `versionsDialog` modal with focus on its `H2`, empty `audit` and focus back
   on "Versions précédentes de l'épisode N" (or "no earlier version yet"),
   `episodeEditor` with focus on "Titre de l'épisode N", `filled` and `closed` true, empty
   `audit` and focus back on "Modifier l'épisode N",
   `focusAfterOpen` and
   `gameFocusAfterOpen` on the screen's `h1`,
   `focusAfterClose` = "nav-settings", `gameFocusAfterClose` on the "Paramètres du jeu
   …" icon of the chronicle header, `hub.nav` with `firstLandmark` = "NAV" and `current` =
   "Jeux", `hub.tabs` with one tab marked `*` and its count, `hub.arrowKey` on the next
   tab, empty `hub.withUnsupported`, `hub.tooltip` shown on focus and hidden by Escape
   with `overlay` above 0 (the icons fading in), `hero` and `ctrlF` true,
   `navCurrentOnHub` = "Jeux", `focusBackOnGrid` and `backToGrid` = "game-skyrim-se",
   `gamePage` with the focus on its `h1`, `current` = the game, `partie` = a name alone,
   `coverage` all true with its lists named, empty `gamePageAudit`, `sidebarKeys` all true.
3. Manual pass with the keyboard only: Tab through every screen, run an update, open and
   close both settings screens, write a note.
4. Manual pass with Narrator (Win + Ctrl + Entrée) or NVDA: headings list (H), live
   announcements during an update, field descriptions in the settings.
5. Windows high contrast theme and 200 % zoom.

The server fields, the confirmation before data leaves the PC and their focus are audited
by `npm run smoke -- services`.

The smoke audit catches structural mistakes only; steps 3 to 5 are what proves the app is
usable.

## Current state (2026-12-10)

Done:

- Settings reachable by name ("Paramètres" in the menu), focus management listed above, live region, alerts.
- Palette fixed to pass AA everywhere (danger button and error text were below 4.5:1,
  control borders below 3:1).
- Reduced motion, forced colours, zoom hotkeys, 44 px icon target.
- Settings: `fieldset`/`legend` for the languages and the model choice, labels plus
  `aria-describedby` help that also states the default path.
- Six interface languages; `lang` on the page, on generated texts and on language
  options. Checked by `npm run smoke -- language` (switches to English, audits, switches
  back).
- Episodes: `article` labelled by its heading, "Épisode N :" read with a pause,
  locations read as a sentence, note buttons named per episode.
- To-do list: native checkboxes with the task as label, every button named after its
  task or episode ("Supprimer la tâche : …", "Ajouter une tâche à l'épisode 3"), inline
  delete confirmation focused on open, changes announced in a second live region
  ("Tâche terminée : …"), Escape closes a task form. Checked by `npm run smoke -- todos`.
- Threads of "Statut": the buttons that remove one or put it back are named after it, and
  each change is announced. Checked by `npm run smoke -- threads`.
- Bottom menu: a `nav` first in
  the page, two buttons with an icon and a visible label; the current entry has
  `aria-current="page"`, the accent colour and a bar (not colour alone). The page keeps a
  bottom padding so the fixed bar never hides its end.
- Icon buttons (`IconButton.tsx`): the accessible name is on the button and starts with
  the visible label (WCAG 2.5.3); the tooltip shows on hover and keyboard focus, stays
  while hovered and Escape hides it (WCAG 1.4.13); no `title`. Icons are `aria-hidden`.
  44 px targets as before.
- Game images are decorative (`alt=""`, initials `aria-hidden`): the game's name is
  always written on its tile.
- Games hub tabs: a `tablist`
  named "Catégories de jeux", each tab with its count, `aria-selected`, `aria-controls`
  on the panel and a roving tab index (arrow keys, Home, End). The page `h1` is kept for
  screen readers only. A tile's action icons sit over its image and show on hover and as
  soon as keyboard focus enters the tile (`:focus-within`), so they are never reached
  invisible; under reduced motion they appear without transition, and the icons keep
  their own panel background for contrast. After an action, the change is
  announced and focus goes to the game now at the same place, else the last one, else
  the tab. `npm run smoke -- hub` walks the four screens and prints the focus after each
  action.
- Game view: a `nav` "Liste des jeux"
  with "Tous les jeux" (back to the grid, focus on the game that was open), a labelled
  filter (Ctrl+F when no chronicle is open, Escape clears, the number of games announced
  once typing pauses) and the games as buttons, the open one with `aria-current="page"`,
  a bar and bold; Up, Down, Home and End move between them. Opening a game puts the
  focus on its page's `h1`; choosing another game in the sidebar keeps the focus there.
  Under 48 rem the list folds behind a button with `aria-expanded`. The sort is a native
  `select` with a visible label.
- "Tout régénérer" asks in an alert dialog (`role="alertdialog"`, `Modal.tsx`): the
  warning is its description, focus starts on Annuler, Escape cancels, focus goes back to
  "Tout régénérer".
- Light and dark themes: Windows' choice by default, or forced in the settings
  ("Apparence"). Four colour palettes (Or, Givre, Forêt, Sang et cendre), chosen apart
  from the theme, each with a light and a dark version; all eight pass AA
  (`npm run contrast` checks each).
- Text size setting (50, 75, 100, 115, 130, 150 %): the root font size, so every `rem`
  follows and the two smaller steps shrink the whole layout like a zoom out;
  page widths and the two-column breakpoint are in `rem` (a container query on the game
  panel),
  so larger text puts the sidebar back above "Statut" instead of squeezing the text.
  Checked by `npm run smoke -- appearance` (light, frost, 150 % and dark, blood, 50 %).
- Search in the chronicle: a labelled `type="search"` field with its scope as
  description; results filter as you type (other episodes, "Statut" and "À faire"
  `hidden`, never unmounted), matches marked with `<mark>` in the primary button colours
  (`Mark`/`MarkText` in forced colours), the number of results announced once typing
  pauses. Escape or "Effacer" clears it and keeps the focus in the field.
- "Parcours": the table and the places say in words all there is to know (no chart); a link to an
  episode opens it and moves the focus to its heading, as the contents do. An unknown value is
  read as such, not as a dash.
- "Sommaire" and quest links clear the search, open their chapter or episode and move the
  focus to its heading. Search and contents are checked by `npm run smoke -- a11y`.
- App settings: a `nav` "Accès rapide" lists the sections as buttons; each one scrolls its
  section to the top of the window and moves the focus to it (the fieldset or region, so
  its name is read). Beside the sections from 50 rem of page width and kept in view, above
  them otherwise. Checked by `npm run smoke -- quickaccess` (wide and narrow window).
- App settings and game settings: Save and Cancel (`SettingsActions.tsx`) stay in view above
  the bottom menu, last in the reading order, and the page's scroll padding keeps a field
  reached with Tab clear of both bars (WCAG 2.4.11). Checked by
  `npm run smoke -- quickaccess` and `npm run smoke -- gamesettings`. In a game's settings, Save
  waits during an update, and Cancel too during an import or a clean-up: they stay focusable
  (`aria-disabled`), with the reason as their description. In the app's settings, Save waits during an
  update when the writing service was changed, and so does the button that agrees to send texts outside
  the PC.
- Search in the app settings: the same field as the chronicle's (label, scope as
  description, Ctrl+F, Escape, count announced once typing pauses). Settings and
  sections left out are `hidden`, never unmounted, so their values stay; the quick
  access lists only the sections shown, and goes away when nothing matches. The
  count is also shown, `aria-hidden`, above the sections. A save refused for a field to
  correct clears the search, so that the field the error names can be reached. Checked by
  `npm run smoke -- settingssearch`.
- Save copies, in a game's settings: the check and its result are announced (`role="status"`);
  the confirmation is an alert dialog described by what goes and what is lost, focus on
  "Annuler", then back to "Nettoyer les copies". Checked by `npm run smoke -- gamesettings`.
- Character list: each button is named by the character alone (`aria-labelledby`), the
  level, place and last session are its description.

- Diagnostics: focus on the `h1`, each section a
  labelled region with a list; every result says its status in words ("Tout va bien", "À
  surveiller", "Problème"), never by the icon or colour alone; progress and summary in a
  live region. Checked by `npm run smoke -- diagnostics`.

Not done yet (backlog):

- No manual pass with a real screen reader has been made; do it before calling the app
  accessible.
- Keyboard shortcuts for "Mettre à jour" and Stop (with a visible list), never single
  letter keys without modifiers (WCAG 2.1.4).

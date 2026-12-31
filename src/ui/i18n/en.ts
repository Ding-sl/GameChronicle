import type { Messages } from "./fr";
import { plural } from "./plural";

const count = (n: number, one: string, other: string) => plural("en", n, { one, other });
const files = (n: number) => count(n, `${n} file backed up`, `${n} files backed up`);
const pad = (m: number) => String(m).padStart(2, "0");

export const en: Messages = {
  app: {
    loading: "Loading…",
    navigation: "Navigation",
    games: "Games",
    settings: "Settings",
  },
  tray: {
    open: "Open",
    quit: "Quit",
  },
  quit: {
    title: "Quit Game Chronicle?",
    text: "A chronicle is being updated. Quitting stops it and puts the chronicle back as it was.",
    keep: "Keep updating",
    confirm: "Stop and quit",
    stopping: "Stopping the update before quitting…",
    afterImport: "Finishing the import before quitting…",
  },
  background: {
    about: (game, text) => `${game}: ${text}`,
    nothing: (game) => (game ? `${game}: no chronicle begun to update.` : "No enabled game has a save yet."),
    wait: (game) => `The chronicle of ${game} is being updated; it will show once that is done.`,
  },
  notices: {
    title: (game, party) => `${game} — ${party}`,
    started: "Updating the chronicle…",
    done: (written) => count(written, "1 episode written", `${written} episodes written`),
    statusDone: "“Status” rewritten",
    upToDate: "Chronicle already up to date",
    postponed: "The story will be written when you close the game",
    failed: (reason) => `The update failed: ${reason}`,
    testBody: "Game Chronicle's notifications show up fine.",
  },
  common: {
    save: "Save",
    cancel: "Cancel",
    close: "Close",
    readingSaves: "Reading saves…",
    duration: (h, m) => (h > 0 ? `${h} h ${pad(m)} min` : `${m} min`),
    elapsed: (m, s) => (m > 0 ? `${m} min ${pad(s)} s` : `${s} s`),
  },
  games: {
    title: "Your games",
    welcome: "Welcome! Turn on the games you play: the app will read their saves to tell your playthroughs.",
    enabled: (n) => `Enabled (${n})`,
    noneEnabled: "No game enabled yet.",
    available: (n) => `Available (${n})`,
    availableHelp:
      "Games the app can read. A disabled game disappears from here but keeps its chronicles, notes and tasks.",
    noneAvailable: "Every supported game is enabled.",
    enable: "Enable",
    enableAria: (game) => `Enable ${game}`,
    disable: "Disable",
    disableAria: (game) => `Disable ${game}`,
    enabledAnnounce: (game) => `${game} enabled.`,
    disabledAnnounce: (game) => `${game} disabled; its data is kept.`,
    isNew: "New",
    notFound: "Not found on this PC",
    scanning: "Looking for installed games…",
    unsupported: (n) => `Unsupported (${n})`,
    /** Before the scan has counted them. */
    unsupportedTab: "Unsupported",
    tabsLabel: "Game categories",
    unsupportedHelp: "Games installed on this PC that the app cannot read yet.",
    noneUnsupported: "No other game found on this PC.",
    delete: "Delete",
    deleteAria: (game) => `Delete ${game}`,
    settingsAria: (game) => `Game settings: ${game}`,
    deletedAnnounce: (game) => `${game} deleted; its data is in the recycle bin.`,
    hide: "Hide",
    hideAria: (game) => `Hide ${game}`,
    hiddenAnnounce: (game) => `${game} hidden.`,
    show: "Show again",
    showAria: (game) => `Show ${game} again`,
    shownAnnounce: (game) => `${game} shown again.`,
    restore: "Put back",
    restoreAria: (game) => `Put back ${game}`,
    restoredAnnounce: (game) => `${game} is back among the available games.`,
    removed: (n) => `Removed (${n})`,
    removedHelp:
      "Deleted games and hidden unsupported games. \"Put back\" makes a game available again, without its old data.",
    removedKind: "deleted",
    hiddenKind: "hidden",
    openFolder: "Open in File Explorer",
    openFolderAria: (game: string) => `Open in File Explorer: ${game}`,
    openFolderFailed: (game: string) => `The folder of ${game} could not be opened.`,
    sortLabel: "Sort",
    sorts: { name: "Name (A → Z)", "name-desc": "Name (Z → A)", recent: "Last played" },
    allGames: "All games",
    sidebarLabel: "Game list",
    filterLabel: "Filter games",
    filterCount: (n: number) => count(n, `${n} game`, `${n} games`),
    noMatch: "No game matches.",
    parties: "Playthroughs",
    coverage: {
      title: "What the story tells",
      told: "In the story",
      notInSaves: "Not in the saves",
      notRead: "Not read by the app yet",
      goodToKnow: "Good to know",
    },
    details: "Details",
    detailLauncher: "Launcher",
    detailFolder: "Folder",
    detailParties: "Playthroughs",
    detailEpisodes: "Episodes written",
    detailLastSession: "Last session",
    sources: {
      steam: "Steam",
      epic: "Epic Games",
      gog: "GOG",
      xbox: "Xbox",
      windows: "Recognized by Windows",
      installer: "None, the game's own installer",
      manual: "Added by hand",
    },
    addGame: "Add a game",
    addGameHint: "Pick its folder on this PC",
    addFolder: (folder) => `Folder: ${folder}`,
    addName: "Game name",
    addConfirm: "Add",
    addNameMissing: "Give the game a name.",
    addedAnnounce: (game) => `${game} added.`,
    addedSupported: (game) =>
      `${game} added: this folder holds a supported game, now among the enabled or available games.`,
    forget: "Remove from the list",
    forgetAria: (game) => `Remove ${game} from the list`,
    forgottenAnnounce: (game) => `${game} removed from the list; nothing was touched on the disk.`,
    request: "Ask for support",
    requestAria: (game) => `Ask for support of ${game}`,
  },
  requestGame: {
    title: (game) => `Ask for support of ${game}?`,
    text:
      "GitHub will open in your browser and receive the name of the game and of its store. You need an account there; nothing is posted until you submit the form, and your request is then visible to everyone.",
    searchFirst: "First check whether someone has already asked for this game.",
    search: "Look for an existing request",
    openForm: "Open the form",
  },
  deleteGame: {
    title: (game) => `Delete ${game}?`,
    computing: "Working out what will be deleted…",
    summary: (characters, notes, tasks) =>
      `Going to the recycle bin: ${count(characters, `${characters} playthrough chronicle`, `${characters} playthrough chronicles`)}, ${count(notes, `${notes} note`, `${notes} notes`)} and ${count(tasks, `${tasks} task`, `${tasks} tasks`)}, plus this game's import safety copies and caches.`,
    noData: "This game has no data in the app: it will only be removed from the hub.",
    afterwards:
      "The game will go to \"Removed\"; \"Put back\" makes it available again, without this data. Everything can be restored from the Windows recycle bin.",
    withBackups: (size) => `Also delete the save copies (${size})`,
    withBackupsHelp: "They are the only copies that would allow writing everything again if the game's saves are gone.",
    exportFirst: "Export first",
    confirm: "Delete",
    working: "Deleting…",
  },
  characters: {
    gameSettings: "Game settings",
    noSaves:
      "No saves found. If this game's saves are somewhere else, set their folder in the game settings.",
    levelAndPlace: (level, place) =>
      [level !== undefined && `Level ${level}`, place].filter(Boolean).join(" · "),
    lastPlayed: (date, saves) => `Last played ${date} · ${count(saves, `${saves} save`, `${saves} saves`)}`,
    isDefault: "default playthrough",
    showProvisional: (n) =>
      count(n, "Show the unnamed playthrough (test)", `Show the ${n} unnamed playthroughs (tests)`),
    hideProvisional: (n) =>
      count(n, "Hide the unnamed playthrough (test)", `Hide the ${n} unnamed playthroughs (tests)`),
  },
  chronicle: {
    progressBackup: "Backing up new saves…",
    progressEpisode: (n, total) => `Writing episode ${n} of ${total}…`,
    progressChapter: (n) => `Writing the summary of chapter ${n}…`,
    progressStatus: "Writing “Status”…",
    progressDone: (written, copied, elapsed) =>
      `${count(written, `${written} episode written`, `${written} episodes written`)} in ${elapsed} · ${files(copied)}`,
    progressStatusDone: (copied, elapsed) => `“Status” rewritten in ${elapsed} · ${files(copied)}`,
    progressCorrectionDone: (elapsed) => `Correction taken into account: “Status” rewritten in ${elapsed}`,
    correctionSaved: "Correction saved.",
    correctionStopped: "Stopped: your correction is kept. “Status” will be rewritten at the next update.",
    progressUpToDate: (copied) => `Chronicle up to date · ${files(copied)}`,
    progressPostponed: (copied) => `The story will be written when you close the game · ${files(copied)}`,
    stopping: "Stopping…",
    stoppingShort: "Stopping…",
    stop: "Stop",
    characterMeta: (level, place, date) =>
      [level !== undefined && `Level ${level}`, place, `last played ${date}`].filter(Boolean).join(" · "),
    confirm: "Confirm",
    update: "Update",
    regenerate: "Regenerate all",
    export: "Export",
    exportAria: "Export the chronicle as Markdown",
    exported: (path) => `Chronicle exported: ${path}`,
    toWrite: (n) => count(n, "1 episode left to write: “Update” writes it.", `${n} episodes left to write: “Update” writes them.`),
    gameRunning: (game) => `${game} is running: the chronicle will update when you close it.`,
    waitingOther: (game) => `This update waits for the one of ${game} to end.`,
    unreadable:
      "Part of what your saves tell could not be read. The episodes concerned stay as they are until it can be.",
    regenerateWarning: "Every episode will be rewritten. Your notes are never changed.",
    regenerateKept: (n) => count(n, `${n} episode you corrected will be kept as it is.`, `${n} episodes you corrected will be kept as they are.`),
    regenerateRemovedThreads: "The tasks you removed from “Status” will be forgotten and may come back.",
    regenerateTitle: "Regenerate everything?",
    regenerateCount: (n, service, canCost) => `${count(n, `${n} text`, `${n} texts`)} will be written with ${service}.${canCost ? " This service may charge for it." : ""}`,
    writingTitle: "Writing in progress",
    writingHelp: "The chronicle will appear when it is done. Stop halts everything and restores the previous episodes.",
    writingHelpCorrection: "Your correction is saved. Stop keeps it, and leaves the other texts as they were.",
    whereNow: "Status",
    notWritten: "Not written yet.",
    addThread: "Add to tasks",
    addThreadAria: (text) => `Add to tasks: ${text}`,
    threadAdded: "in your tasks",
    threadAddedAria: (text) => `Already in your tasks: ${text}`,
    removeThread: "Remove",
    removeThreadAria: (text) => `Remove from the status: ${text}`,
    threadRemoved: (text) => `Removed from the status: ${text}`,
    removedThreads: (n) => `Removed tasks (${n})`,
    restoreThread: "Put back",
    restoreThreadAria: (text) => `Put back in the status: ${text}`,
    threadRestored: (text) => `Back in the status: ${text}`,
    episodes: "Episodes",
    episodesOrder: "(newest first)",
    noSessions: "No play session found for this playthrough.",
    orphanNotes: "Notes without an episode",
    orphanNotesHelp: "These notes belonged to episodes that have since been split differently.",
    untitledInline: "not written yet",
    lastWritten: (date: string) => `Last written: ${date}`,
  },
  chapters: {
    number: (n) => `Chapter ${n}`,
    titled: (n, title) => `Chapter ${n}: ${title}`,
    range: (first, last) => (first === last ? `episode ${first}` : `episodes ${first} to ${last}`),
    current: "in progress",
    pending: "summary written at the next update",
  },
  exportFile: {
    title: (name, game) => `${name} — chronicle (${game})`,
    exportedOn: (date) => `Exported on ${date}`,
    note: "Your note:",
  },
  episode: {
    number: (n) => `Episode ${n}`,
    untitled: "Not written yet",
    outdated: "needs updating",
    writtenAt: (date: string) => `Written on ${date}`,
    correctedAt: (date) => `Corrected by you on ${date}`,
    writtenFromCorrectionAt: (date) => `Written on ${date} from your correction`,
    playtime: (duration) => `${duration} of play`,
    levels: (start, end) => (start === end ? `level ${end}` : `level ${start} → ${end}`),
    placesForScreenReader: (places) => `places: ${places.join(", then ")}`,
    noteLabel: (n) => `Your note on episode ${n} (used at the next update)`,
    tasks: "Tasks",
    newTask: (n) => `New task for episode ${n}`,
    add: "Add",
    addTaskSubmitAria: (n) => `Add the task to episode ${n}`,
    cancelTaskAria: (n) => `Cancel the new task for episode ${n}`,
    addNote: "Add a note",
    addNoteAria: (n) => `Add a note to episode ${n}`,
    addTask: "Add a task",
    addTaskAria: (n) => `Add a task to episode ${n}`,
    edit: "Edit",
    editAria: (n) => `Edit episode ${n}`,
    editTitle: (n) => `Title of episode ${n}`,
    editText: (n) => `Story of episode ${n}`,
    editHelp:
      "Your text replaces this one, which joins the earlier versions. “Status”, and the chapter's summary if there is one, are rewritten at once to match it.",
    editSaveAria: (n) => `Save episode ${n}`,
    editCancelAria: (n) => `Cancel editing episode ${n}`,
    corrected: (n) => `Episode ${n} corrected`,
  },
  quests: {
    title: "Active quests",
    titleCount: (n) => `Active quests (${n})`,
    none: "No active quest.",
    objectives: "Current objectives",
    noObjective: "No objective shown yet.",
    since: "In your journal since",
    lastChange: "Last progress",
  },
  search: {
    label: "Search the story",
    help: "Titles, texts, places, notes and chapter summaries; case and accents don't matter. Shortcut: Ctrl + F.",
    clear: "Clear",
    resultsTitle: "Search results",
    count: (n) => count(n, `${n} result`, `${n} results`),
    none: (query) => `No results for “${query}”.`,
  },
  toc: {
    title: "Contents",
    empty: "No episodes yet.",
  },
  versions: {
    open: (n) => `Earlier versions (${n})`,
    label: "Earlier versions",
    openAria: (episode, n) => `Earlier versions of episode ${episode} (${n})`,
    title: (episode) => `Earlier versions of episode ${episode}`,
    help:
      "The version you put back replaces the current text, which joins this list. It stays until the episode changes (new save, edited note) or until “Regenerate everything”. A text you corrected stays even after “Regenerate everything”; putting back a version from before your correction cancels it.",
    writtenAt: (date, model) => (model ? `Written on ${date} with ${model}` : `Written on ${date}`),
    correctedAt: (date) => `Corrected by you on ${date}`,
    restore: "Put this version back",
    restoreAria: (date) => `Put back the version written on ${date}`,
    restored: (episode) => `Earlier version put back for episode ${episode}`,
  },
  todos: {
    title: "To do",
    titleCount: (n) => `To do (${n})`,
    none: "No open tasks.",
    newTask: "New task",
    add: "Add",
    addAria: "Add the task",
    done: (n) => `Done (${n})`,
    linkedEpisode: "Linked episode",
    noEpisode: "No episode",
    episodeOption: (n, title) => `Episode ${n}: ${title}`,
    episodeMissing: "Episode not found",
    episodeLink: (n) => `Episode ${n}`,
    episodeLinkAria: (n) => `Go to episode ${n}`,
    episodeMissingInline: "episode not found",
    editLabel: "Edit the task",
    saveAria: "Save the task",
    cancelEditAria: "Cancel editing",
    deleteQuestion: "Delete this task?",
    delete: "Delete",
    confirmDeleteAria: (text) => `Confirm deleting the task: ${text}`,
    keep: "Keep",
    keepAria: (text) => `Keep the task: ${text}`,
    edit: "Edit",
    editAria: (text) => `Edit the task: ${text}`,
    deleteAria: (text) => `Delete the task: ${text}`,
    announceAdded: (text) => `Task added: ${text}`,
    announceDone: (text) => `Task done: ${text}`,
    announceReopened: (text) => `Task reopened: ${text}`,
    announceEdited: (text) => `Task edited: ${text}`,
    announceRemoved: (text) => `Task deleted: ${text}`,
  },
  settings: {
    title: "Settings",
    languages: "Languages",
    uiLanguage: "Interface language",
    writingLanguage: "Language of the recaps",
    writingLanguageHelp:
      "The language the episodes and “Status” are written in. A change does not rewrite existing episodes: use “Regenerate all” for that.",
    appearance: "Appearance",
    theme: "Theme",
    themes: { system: "Same as Windows", light: "Light", dark: "Dark" },
    palette: "Colours",
    palettes: { gold: "Gold", frost: "Frost", forest: "Forest", blood: "Blood and ash" },
    textSize: "Text size",
    textSizeHelp: "The whole layout follows the text size. Zoom (Ctrl + and Ctrl −) still works on top of it.",
    textSizes: { 50: "Smallest", 75: "Small", 100: "Normal", 115: "Large", 130: "Larger", 150: "Largest" },
    tileStyle: "Game thumbnails",
    tileStyleHelp:
      "Each game's picture in “Games”, taken from its launcher's cache; otherwise the game's icon or its initials.",
    tileStyles: { banner: "Wide banner", table: "Table" },
    iconSize: "Icon size",
    iconSizeHelp: "In the table and the game list, next to the name.",
    iconSizeValue: (px: number) => `${px} px`,
    model: "Claude model",
    modelHelp: "Used when Claude does the writing.",
    modelSonnet: "Balanced between quality and speed (recommended).",
    modelOpus: "Finer stories, slower and more expensive writing.",
    modelHaiku: "Very fast, but mixes up characters and facts more often.",
    modelOther: "Other",
    modelOtherHelp: "Alias or full id, e.g. claude-opus-5-5.",
    modelId: "Model id",
    modelRequired: "Enter a model.",
    quickAccess: "Quick access",
    window: "Window",
    closeToTray: "The close button hides the app in the notification area",
    closeToTrayHelp:
      "Instead of quitting, the close button tucks Game Chronicle away next to the clock; it keeps following your games when you close them. Clicking its icon brings the window back, and its menu can update or quit. On Windows 11, the icon may be under “Show hidden icons”, the arrow next to the clock.",
    notifications: "Windows notifications",
    notificationsHelp:
      "They show when Game Chronicle's window is out of sight: hidden, minimized or behind another window. Clicking one opens its chronicle.",
    noticeKinds: {
      started: "An update starting, with its progress",
      done: "Chronicle updated",
      failed: "An update failed",
    },
    noticeTest: "Send a test notification",
    noticeNotSent: "Windows did not accept the test notification.",
    noticeSent: "Notification sent. If it does not show up, check Windows' notification settings.",
    noticeStates: {
      disabledForApp: "Windows blocks Game Chronicle's notifications: turn them on in its notification settings.",
      disabledForUser: "Notifications are turned off in Windows for every app.",
      disabledByPolicy: "An administrator turned notifications off on this PC.",
      unavailable: "Windows only shows notifications for the installed app, started from its shortcut.",
    },
    windowsNotifications: "Windows notification settings",
    searchLabel: "Search the settings",
    searchHelp: "Words starting with what you type, in the titles, explanations and choices of the settings; case and accents don't matter. Shortcut: Ctrl + F.",
    searchNone: (query) => `No setting matches “${query}”.`,
  },
  service: {
    title: "Writing service",
    help:
      "What writes the episodes. A change does not rewrite existing episodes: use “Regenerate all” for that.",
    label: "Service",
    names: {
      claude: "Claude (with Claude Code)",
      lmstudio: "LM Studio (local model)",
      ollama: "Ollama (local model)",
      openai: "OpenAI (online)",
      mistral: "Mistral (online)",
      openrouter: "OpenRouter (online)",
      custom: "Other server",
    },
    url: "Server address",
    urlHelp: "The address of its OpenAI-style API, which often ends with /v1.",
    urlInvalid: "Enter a valid server address, such as http://localhost:1234/v1.",
    unencrypted: "Unencrypted connection: what is sent, the access key included, can be read along the way.",
    key: "Access key",
    keyHelp:
      "Kept in Windows' credential store and sent to this server only. A local server hardly ever asks for one.",
    keySaved: "A key is saved for this server.",
    keyNone: "No key saved for this server.",
    saveKey: "Save the key",
    removeKey: "Remove the key",
    keyFailed: "The key could not be saved.",
    model: "Model",
    findModels: "Find the models",
    findingModels: "Looking for models…",
    modelsFound: (n) => count(n, `${n} model found.`, `${n} models found.`),
    chooseModel: "Choose a model",
    otherModel: "Other…",
    context: "Context size, in tokens",
    contextHelp:
      "How much the model can read and write in one go. Enter the one set on the server: too large, and part of the story is lost without a warning; too small, and long sessions are summed up in several goes.",
    contextFromServer: "Value given by the server.",
    contextInvalid: (min) => `Enter a context size of at least ${min} tokens.`,
    confirmTitle: "Send your playthroughs to this service?",
    confirmText: (server) => `To write your stories, the dialogue, progress and notes of your playthroughs will be sent to ${server}.`,
    confirm: "Agree and save",
  },
  setup: {
    title: "Who will write your stories?",
    intro:
      "The stories are written by an artificial intelligence. Choose which one; you can change it in the settings.",
    claudeTitle: "Claude",
    claudeText:
      "The recommended choice, with a Claude subscription. Claude Code was not found on this PC: install it and sign in to your account. The dialogue of your playthroughs is sent to it.",
    claude: "Choose Claude",
    localTitle: "A model on this PC",
    localText:
      "Free, and nothing leaves your PC. It takes a program such as LM Studio or Ollama and a powerful enough graphics card. How good the stories are depends on the model.",
    local: "Choose a local model",
    onlineTitle: "An online service",
    onlineText:
      "OpenAI, Mistral, OpenRouter or another, with your own access key, often paid for. The dialogue of your playthroughs is sent to it.",
    online: "Choose an online service",
    later: "Later",
  },
  diagnostics: {
    title: "Diagnostics",
    intro:
      "Checks that the writing service answers, that the app's files can be read and that the latest playthrough of each enabled game is understood. Nothing is changed; only a short test message is sent to the writing service.",
    settingsHelp:
      "In doubt? Check that the writing service answers and that the app can read its files and your games.",
    open: "Open diagnostics",
    run: "Run diagnostics",
    runAgain: "Run diagnostics again",
    busy: "An update is in progress: wait for it to finish.",
    checking: (what) => `Checking: ${what}…`,
    done: (problems, warnings) =>
      problems + warnings === 0
        ? "Diagnostics finished: all is well."
        : `Diagnostics finished: ${count(problems, `${problems} problem`, `${problems} problems`)}, ${count(warnings, `${warnings} thing to watch`, `${warnings} things to watch`)}.`,
    copyReport: "Copy the report",
    reportHelp: "The report is a technical text in English, without the names of your playthroughs or of your home folder.",
    reportCopied: "Report copied.",
    copyCommand: "Copy the command",
    commandCopied: "Command copied: paste it into a terminal.",
    copyFailed: "Copying did not work.",
    testConnection: "Test the connection",
    testing: "Testing the connection…",
    chooseModel: "Choose the model",
    setUpService: "Set up the writing service",
    details: "Technical details",
    app: "App",
    statuses: { ok: "All is well", warning: "To watch", problem: "Problem" },
    checks: {
      claudeInstalled: (version) => `Claude Code is installed (version ${version}).`,
      claudeMissing: "Claude Code does not start: it is probably not installed on this PC.",
      claudeAnswers: (model, elapsed) =>
        `Claude answers with the model “${model}” (in ${elapsed}): the connection and the account work.`,
      claudeNoAnswer: (seconds) => `Claude did not answer within ${seconds} seconds: check your internet connection.`,
      claudeFailed: "Claude could not answer the test message.",
      claudeCauses: {
        signedOut: "Claude Code is not signed in to any account: run the command “claude auth login” in a terminal.",
        offline: "Claude cannot be reached: check your internet connection and your firewall.",
        unknownModel: (model) => `The model “${model}” does not exist, or your account has no access to it.`,
        limit: "Your Claude account has reached its usage limit: try again later.",
      },
      serverAnswers: (server, model, elapsed) => `${server} answers with the model “${model}” (in ${elapsed}).`,
      serverNoAnswer: (server, seconds) => `${server} did not answer within ${seconds} seconds. A local model can take a while to load: try again.`,
      appFiles: (n) =>
        `The settings can be read, and so can the chronicles, notes and tasks of ${count(n, `${n} playthrough`, `${n} playthroughs`)}.`,
      appFileUnreadable: (path) => `Unreadable file: ${path}`,
      folderFound: (label, path) => `${label}: ${path}`,
      folderMissing: (label, path) => `${label}: not found at ${path}`,
      folderNotDetected: (label) => `${label}: the automatic search found nothing.`,
      backupLatest: (date) => `Backups: the latest save already copied is from ${date}.`,
      backupNone: "Backups: none yet. The first one is made when you open a chronicle.",
      noPartie: "No saves found.",
      partieRead: (name, saves, episodes) =>
        `Latest playthrough read: ${name} (${count(saves, `${saves} save`, `${saves} saves`)}, ${count(episodes, `${episodes} episode`, `${episodes} episodes`)}).`,
      partieUnreadable: (error) => `The latest playthrough cannot be read: ${error}`,
      checkFailed: (error) => `This could not be checked: ${error}`,
      areas: {
        saves: "Some saves cannot be read: they are missing from the story.",
        dialogue: "Some dialogue cannot be read: it is missing from the story.",
        names: "Some character or place names could not be found.",
        quests: "Some quests cannot be read: they are missing from the story.",
        progress: "The game's progress is only partly readable: the story may leave some of it out.",
        texts: "Some of the game's texts cannot be read: the story will be less precise.",
        cache: "A temporary file is damaged: the app will rebuild it by itself.",
      },
    },
  },
  about: {
    title: "About",
    version: (version) => `Game Chronicle, version ${version}`,
    license: "Free software under the GNU GPL, version 3 or later, with no warranty.",
    linksHelp: "The project's pages open in your browser.",
    links: {
      repository: "The project on GitHub",
      releases: "New versions",
      bugReport: "Report a problem",
      contributing: "Contribute to the project",
      componentLicenses: "Component licences",
    },
    openFailed: "Windows could not open this page.",
  },
  gameSettings: {
    title: (game) => `${game} settings`,
    intro:
      "The folders the app reads and where it copies this game's saves. Only change them if your installation differs from the usual location.",
    leaveEmpty: (defaultValue) => `Leave empty to keep the default: ${defaultValue}`,
    updates: "Updates",
    autoUpdate: "Update the chronicle automatically",
    autoUpdateHelp:
      "The story is written when a chronicle opens and when the game closes. Otherwise it is written only when you press “Update”. The saves are backed up either way.",
  },
  transfer: {
    title: "Data backup",
    help:
      "Exports the chronicles, notes and tasks of every playthrough of this game to a file, to get them back after a reinstall without writing everything again. The game's saves are not part of it.",
    export: "Export data",
    import: "Import data",
    fileName: (game, date) => `${game} - Game Chronicle data ${date}`,
    exported: (path) => `Data exported: ${path}`,
    nothingToExport: "No data to export for this game.",
    emptyFile: "This file holds no playthrough.",
    importTitle: "Import data",
    addedList: (n) => count(n, "Playthrough added", `${n} playthroughs added`),
    existingList: (n) => count(n, "Playthrough already here", `${n} playthroughs already here`),
    modeLegend: "What to do with the playthroughs already here?",
    modes: { replace: "Replace", merge: "Merge", skip: "Skip" },
    modeHelp: {
      replace: "The file's data takes the place of the current data.",
      merge:
        "For each episode, the most recent text is kept and the other joins its earlier versions. Two different notes are both kept; tasks are combined.",
      skip: "They stay as they are; only new playthroughs are imported.",
    },
    safetyNote:
      "Before replacing or merging, the app saves a safety copy of the current data in its folder; it keeps the last 5.",
    confirm: "Import",
    imported: (n, safetyCopy) =>
      `${count(n, "1 playthrough imported", `${n} playthroughs imported`)}.${safetyCopy ? ` Safety copy: ${safetyCopy}` : ""}`,
    noteMarker: "— Imported note —",
  },
  error: (e) => {
    switch (e.code) {
      case "unreadableFile":
        return `Unreadable file: ${e.path} (${e.detail})`;
      case "noSaves":
        return `No saves for playthrough ${e.characterId}.`;
      case "emptyTodo":
        return "A task cannot be empty.";
      case "claudeLaunch":
        return `Could not start Claude Code: ${e.detail}`;
      case "claudeOutput":
        return `Claude Code did not answer properly (code ${e.exitCode}). ${e.detail}`;
      case "claudeError":
        return `Claude Code returned an error: ${e.detail}`;
      case "serviceNotSet":
        return "The writing service is not set up: enter its address and model in the settings.";
      case "serverUnreachable":
        return `${e.server} cannot be reached: check that the server is running and that its address is right.`;
      case "serverRefused":
        if (e.cause === "key") return `${e.server} refuses access: check your key in the settings.`;
        if (e.cause === "unknownModel") return `${e.server} does not know the model “${e.model}”.`;
        if (e.cause === "limit") return `Your ${e.server} account has reached its usage limit or run out of credit.`;
        return `${e.server} refused the request (code ${e.status}): ${e.detail}`;
      case "serverOutput":
        return `The model “${e.model}” (${e.server}) did not answer in the format asked for: try another model.`;
      case "contextTooSmall":
        return `This text is more than the model can read: raise the context size in ${e.server} and in the settings, or choose another model.`;
      case "updateCancelled":
        return "Update stopped; the previous chronicle has been restored.";
      case "invalidExport":
        return `This file is not a valid Game Chronicle export (${e.detail}).`;
      case "exportOtherGame":
        return `This file holds another game's data (${e.gameId}).`;
      case "newerExport":
        return `This file comes from a newer version of the app (format ${e.version}): update the app to import it.`;
    }
  },
};

import type { AppErrorInfo } from "../../core/errors";
import { plural } from "./plural";

const count = (n: number, one: string, other: string) => plural("fr", n, { one, other });
const files = (n: number) => count(n, `${n} fichier sauvegardé`, `${n} fichiers sauvegardés`);
const pad = (m: number) => String(m).padStart(2, "0");

/** Reference dictionary: every other language must provide the same entries. */
export const fr = {
  app: {
    loading: "Chargement…",
    navigation: "Navigation",
    games: "Jeux",
    settings: "Paramètres",
  },
  tray: {
    open: "Ouvrir",
    quit: "Quitter",
  },
  quit: {
    title: "Quitter Game Chronicle ?",
    text: "Une chronique est en cours de mise à jour. Quitter l'arrête et remet la chronique comme elle était.",
    keep: "Continuer la mise à jour",
    confirm: "Arrêter et quitter",
    stopping: "Arrêt de la mise à jour avant de quitter…",
    afterImport: "Fin de l'import avant de quitter…",
    afterCleanUp: "Fin du nettoyage des copies avant de quitter…",
  },
  background: {
    about: (game: string, text: string) => `${game} : ${text}`,
    nothing: (game: string | null) =>
      game ? `${game} : aucune chronique commencée à mettre à jour.` : "Aucun jeu activé n'a encore de sauvegarde.",
    wait: (game: string) => `La chronique de ${game} est en cours de mise à jour ; elle s'affichera à la fin.`,
  },
  notices: {
    title: (game: string, party: string) => `${game} — ${party}`,
    started: "Mise à jour de la chronique…",
    done: (written: number) => count(written, "1 épisode rédigé", `${written} épisodes rédigés`),
    statusDone: "« Statut » réécrit",
    upToDate: "Chronique déjà à jour",
    postponed: "Le récit s'écrira à la fermeture du jeu",
    failed: (reason: string) => `La mise à jour a échoué : ${reason}`,
    testBody: "Les notifications de Game Chronicle s'affichent bien.",
  },
  common: {
    save: "Enregistrer",
    cancel: "Annuler",
    close: "Fermer",
    readingSaves: "Lecture des sauvegardes…",
    duration: (h: number, m: number) => (h > 0 ? `${h} h ${pad(m)}` : `${m} min`),
    elapsed: (m: number, s: number) => (m > 0 ? `${m} min ${pad(s)} s` : `${s} s`),
  },
  games: {
    title: "Tes jeux",
    welcome:
      "Bienvenue ! Active les jeux auxquels tu joues : l'application lira leurs sauvegardes pour raconter tes parties.",
    enabled: (n: number) => `Activés (${n})`,
    noneEnabled: "Aucun jeu activé pour l'instant.",
    available: (n: number) => `Disponibles (${n})`,
    availableHelp:
      "Jeux que l'application sait lire. Un jeu désactivé disparaît d'ici, mais garde ses chroniques, ses notes et ses tâches.",
    noneAvailable: "Tous les jeux pris en charge sont activés.",
    enable: "Activer",
    enableAria: (game: string) => `Activer ${game}`,
    disable: "Désactiver",
    disableAria: (game: string) => `Désactiver ${game}`,
    enabledAnnounce: (game: string) => `${game} activé.`,
    disabledAnnounce: (game: string) => `${game} désactivé ; ses données sont gardées.`,
    isNew: "Nouveau",
    notFound: "Pas trouvé sur ce PC",
    scanning: "Recherche des jeux installés…",
    unsupported: (n: number) => `Non pris en charge (${n})`,
    /** Before the scan has counted them. */
    unsupportedTab: "Non pris en charge",
    tabsLabel: "Catégories de jeux",
    unsupportedHelp: "Jeux installés sur ce PC que l'application ne sait pas encore lire.",
    noneUnsupported: "Aucun autre jeu trouvé sur ce PC.",
    delete: "Supprimer",
    deleteAria: (game: string) => `Supprimer ${game}`,
    settingsAria: (game: string) => `Paramètres du jeu ${game}`,
    deletedAnnounce: (game: string) => `${game} supprimé ; ses données sont dans la corbeille.`,
    hide: "Masquer",
    hideAria: (game: string) => `Masquer ${game}`,
    hiddenAnnounce: (game: string) => `${game} masqué.`,
    show: "Réafficher",
    showAria: (game: string) => `Réafficher ${game}`,
    shownAnnounce: (game: string) => `${game} réaffiché.`,
    restore: "Remettre",
    restoreAria: (game: string) => `Remettre ${game}`,
    restoredAnnounce: (game: string) => `${game} remis dans les jeux disponibles.`,
    removed: (n: number) => `Retirés (${n})`,
    removedHelp:
      "Les jeux supprimés et les jeux non pris en charge masqués. « Remettre » rend un jeu de nouveau disponible, sans ses anciennes données.",
    removedKind: "supprimé",
    hiddenKind: "masqué",
    openFolder: "Ouvrir dans l'explorateur",
    openFolderAria: (game: string) => `Ouvrir dans l'explorateur le dossier de ${game}`,
    openFolderFailed: (game: string) => `Le dossier de ${game} n'a pas pu être ouvert.`,
    sortLabel: "Trier",
    sorts: { name: "Nom (A → Z)", "name-desc": "Nom (Z → A)", recent: "Dernière partie jouée" },
    allGames: "Tous les jeux",
    sidebarLabel: "Liste des jeux",
    filterLabel: "Filtrer les jeux",
    filterCount: (n: number) => count(n, `${n} jeu`, `${n} jeux`),
    noMatch: "Aucun jeu ne correspond.",
    parties: "Parties",
    coverage: {
      title: "Ce qui est raconté",
      told: "Dans le récit",
      notInSaves: "Absent des sauvegardes",
      notRead: "Pas encore lu par l'application",
      goodToKnow: "À savoir",
    },
    details: "Détails",
    detailLauncher: "Lanceur",
    detailFolder: "Dossier",
    detailParties: "Parties",
    detailEpisodes: "Épisodes écrits",
    detailLastSession: "Dernière session",
    sources: {
      steam: "Steam",
      epic: "Epic Games",
      gog: "GOG",
      xbox: "Xbox",
      windows: "Reconnu par Windows",
      installer: "Aucun, installateur propre au jeu",
      manual: "Ajouté à la main",
    },
    addGame: "Ajouter un jeu",
    addGameHint: "Choisir son dossier sur ce PC",
    addFolder: (folder: string) => `Dossier : ${folder}`,
    addName: "Nom du jeu",
    addConfirm: "Ajouter",
    addNameMissing: "Donne un nom au jeu.",
    addedAnnounce: (game: string) => `${game} ajouté.`,
    addedSupported: (game: string) =>
      `${game} ajouté : ce dossier contient un jeu pris en charge, à retrouver parmi les jeux activés ou disponibles.`,
    forget: "Retirer de la liste",
    forgetAria: (game: string) => `Retirer ${game} de la liste`,
    forgottenAnnounce: (game: string) => `${game} retiré de la liste ; rien n'a été touché sur le disque.`,
    request: "Demander la prise en charge",
    requestAria: (game: string) => `Demander la prise en charge de ${game}`,
  },
  requestGame: {
    title: (game: string) => `Demander la prise en charge de ${game} ?`,
    text:
      "GitHub va s'ouvrir dans ton navigateur et recevra le nom du jeu et de sa boutique. Il faut y avoir un compte ; rien n'est publié avant que tu ne valides le formulaire, et ta demande sera alors visible de tous.",
    searchFirst: "Regarde d'abord si quelqu'un a déjà demandé ce jeu.",
    search: "Chercher une demande existante",
    openForm: "Ouvrir le formulaire",
  },
  deleteGame: {
    title: (game: string) => `Supprimer ${game} ?`,
    computing: "Calcul de ce qui sera supprimé…",
    summary: (characters: number, notes: number, tasks: number) =>
      `Iront à la corbeille : ${count(characters, "la chronique d'une partie", `les chroniques de ${characters} parties`)}, ${count(notes, `${notes} note`, `${notes} notes`)} et ${count(tasks, `${tasks} tâche`, `${tasks} tâches`)}, ainsi que les copies de sécurité d'import et les caches de ce jeu.`,
    noData: "Ce jeu n'a aucune donnée dans l'application : il sera seulement retiré du hub.",
    afterwards:
      "Le jeu ira dans « Retirés » ; « Remettre » le rendra disponible, sans ces données. Tout reste récupérable depuis la corbeille de Windows.",
    withBackups: (size: string) => `Supprimer aussi les copies de sauvegardes (${size})`,
    withBackupsHelp:
      "Ce sont les seules copies qui permettraient de tout rédiger à nouveau si les sauvegardes du jeu ont disparu.",
    exportFirst: "Exporter d'abord",
    confirm: "Supprimer",
    working: "Suppression en cours…",
  },
  characters: {
    gameSettings: "Paramètres du jeu",
    noSaves:
      "Aucune sauvegarde trouvée. Si les sauvegardes de ce jeu sont ailleurs, indique leur dossier dans les paramètres du jeu.",
    levelAndPlace: (level: number | undefined, place: string | undefined) =>
      [level !== undefined && `Niveau ${level}`, place].filter(Boolean).join(" · "),
    lastPlayed: (date: string, saves: number) =>
      `Joué le ${date} · ${count(saves, `${saves} sauvegarde`, `${saves} sauvegardes`)}`,
    isDefault: "partie par défaut",
    showProvisional: (n: number) =>
      count(n, "Afficher la partie sans nom (essai)", `Afficher les ${n} parties sans nom (essais)`),
    hideProvisional: (n: number) =>
      count(n, "Masquer la partie sans nom (essai)", `Masquer les ${n} parties sans nom (essais)`),
  },
  chronicle: {
    progressBackup: "Copie de sécurité des nouvelles sauvegardes…",
    progressEpisode: (n: number, total: number) => `Rédaction de l'épisode ${n} sur ${total}…`,
    progressChapter: (n: number) => `Rédaction du résumé du chapitre ${n}…`,
    progressStatus: "Rédaction du « Statut »…",
    progressDone: (written: number, copied: number, elapsed: string) =>
      `${count(written, `${written} épisode rédigé`, `${written} épisodes rédigés`)} en ${elapsed} · ${files(copied)}`,
    progressStatusDone: (copied: number, elapsed: string) => `« Statut » réécrit en ${elapsed} · ${files(copied)}`,
    progressCorrectionDone: (elapsed: string) => `Correction prise en compte : « Statut » réécrit en ${elapsed}`,
    correctionSaved: "Correction enregistrée.",
    correctionStopped: "Arrêté : ta correction est gardée. Le « Statut » sera réécrit à la prochaine mise à jour.",
    progressUpToDate: (copied: number) => `Chronique à jour · ${files(copied)}`,
    progressPostponed: (copied: number) => `Le récit s'écrira à la fermeture du jeu · ${files(copied)}`,
    stopping: "Arrêt en cours…",
    stoppingShort: "Arrêt…",
    stop: "Stop",
    characterMeta: (level: number | undefined, place: string | undefined, date: string) =>
      [level !== undefined && `Niveau ${level}`, place, `joué le ${date}`].filter(Boolean).join(" · "),
    confirm: "Confirmer",
    update: "Mettre à jour",
    regenerate: "Tout régénérer",
    export: "Exporter",
    exportAria: "Exporter la chronique en Markdown",
    exported: (path: string) => `Chronique exportée : ${path}`,
    toWrite: (n: number) =>
      count(n, "1 épisode reste à écrire : « Mettre à jour » le rédige.", `${n} épisodes restent à écrire : « Mettre à jour » les rédige.`),
    gameRunning: (game: string) => `${game} est lancé : la chronique se mettra à jour quand tu le fermeras.`,
    waitingOther: (game: string) => `Cette mise à jour attend la fin de celle de ${game}.`,
    unreadable:
      "Une partie de ce que racontent tes sauvegardes n'a pas pu être lue. Les épisodes concernés restent tels quels jusqu'à ce que la lecture réussisse.",
    regenerateWarning: "Tous les épisodes seront réécrits. Tes notes ne sont jamais modifiées.",
    regenerateKept: (n: number) => count(n, `${n} épisode que tu as corrigé sera gardé tel quel.`, `${n} épisodes que tu as corrigés seront gardés tels quels.`),
    regenerateRemovedThreads: "Les tâches que tu as retirées de « Statut » seront oubliées et pourront y revenir.",
    regenerateTitle: "Tout régénérer ?",
    regenerateCount: (n: number, service: string, canCost: boolean) => `${count(n, `${n} texte sera rédigé`, `${n} textes seront rédigés`)} avec ${service}.${canCost ? " Ce service peut être payant." : ""}`,
    writingTitle: "Rédaction en cours",
    writingHelp: "La chronique s'affichera à la fin. Stop arrête tout et restaure les épisodes précédents.",
    writingHelpCorrection: "Ta correction est enregistrée. Stop la garde, et laisse les autres textes comme avant.",
    whereNow: "Statut",
    notWritten: "Pas encore rédigé.",
    addThread: "Ajouter aux tâches",
    addThreadAria: (text: string) => `Ajouter aux tâches : ${text}`,
    threadAdded: "dans tes tâches",
    threadAddedAria: (text: string) => `Déjà dans tes tâches : ${text}`,
    removeThread: "Retirer",
    removeThreadAria: (text: string) => `Retirer du statut : ${text}`,
    threadRemoved: (text: string) => `Retirée du statut : ${text}`,
    removedThreads: (n: number) => count(n, `Tâche retirée (${n})`, `Tâches retirées (${n})`),
    restoreThread: "Remettre",
    restoreThreadAria: (text: string) => `Remettre dans le statut : ${text}`,
    threadRestored: (text: string) => `Remise dans le statut : ${text}`,
    episodes: "Épisodes",
    episodesOrder: "(du plus récent au plus ancien)",
    noSessions: "Aucune session de jeu trouvée pour cette partie.",
    orphanNotes: "Notes sans épisode",
    orphanNotesHelp: "Ces notes appartenaient à des épisodes qui ont été redécoupés.",
    untitledInline: "à rédiger",
    lastWritten: (date: string) => `Dernière rédaction : ${date}`,
  },
  chapters: {
    number: (n: number) => `Chapitre ${n}`,
    titled: (n: number, title: string) => `Chapitre ${n} : ${title}`,
    range: (first: number, last: number) => (first === last ? `épisode ${first}` : `épisodes ${first} à ${last}`),
    current: "en cours",
    pending: "résumé rédigé à la prochaine mise à jour",
  },
  exportFile: {
    title: (name: string, game: string) => `${name} — chronique (${game})`,
    exportedOn: (date: string) => `Exportée le ${date}`,
    note: "Ta note :",
  },
  episode: {
    number: (n: number) => `Épisode ${n}`,
    untitled: "À rédiger",
    outdated: "à mettre à jour",
    writtenAt: (date: string) => `Rédigé le ${date}`,
    correctedAt: (date: string) => `Corrigé par toi le ${date}`,
    writtenFromCorrectionAt: (date: string) => `Rédigé le ${date} d'après ta correction`,
    playtime: (duration: string) => `${duration} de jeu`,
    levels: (start: number, end: number) => (start === end ? `niveau ${end}` : `niveau ${start} → ${end}`),
    placesForScreenReader: (places: string[]) => `lieux : ${places.join(", puis ")}`,
    noteLabel: (n: number) => `Ta note sur l'épisode ${n} (prise en compte à la prochaine mise à jour)`,
    tasks: "Tâches",
    newTask: (n: number) => `Nouvelle tâche liée à l'épisode ${n}`,
    add: "Ajouter",
    addTaskSubmitAria: (n: number) => `Ajouter la tâche à l'épisode ${n}`,
    cancelTaskAria: (n: number) => `Annuler la nouvelle tâche de l'épisode ${n}`,
    addNote: "Ajouter une note",
    addNoteAria: (n: number) => `Ajouter une note à l'épisode ${n}`,
    addTask: "Ajouter une tâche",
    addTaskAria: (n: number) => `Ajouter une tâche à l'épisode ${n}`,
    edit: "Modifier",
    editAria: (n: number) => `Modifier l'épisode ${n}`,
    editTitle: (n: number) => `Titre de l'épisode ${n}`,
    editText: (n: number) => `Récit de l'épisode ${n}`,
    editHelp:
      "Ton texte remplace celui-ci, qui rejoint les versions précédentes. Le « Statut », et le résumé du chapitre s'il existe, sont réécrits aussitôt pour en tenir compte.",
    editSaveAria: (n: number) => `Enregistrer l'épisode ${n}`,
    editCancelAria: (n: number) => `Annuler la modification de l'épisode ${n}`,
    corrected: (n: number) => `Épisode ${n} corrigé`,
  },
  journey: {
    title: "Parcours",
    period: "Période racontée",
    dates: (start: string, end: string) => `du ${start} au ${end}`,
    playtime: "Temps de jeu",
    byCounter: (duration: string) => `${duration}, d'après le compteur du jeu`,
    withoutUnknown: (n: number) => count(n, `(sans ${n} épisode dont la durée n'est pas connue)`, `(sans ${n} épisodes dont la durée n'est pas connue)`),
    level: "Niveau actuel",
    savePlaces: "Lieux des sauvegardes",
    caption: "Épisode par épisode, du plus ancien au plus récent",
    columns: { episode: "Épisode", date: "Date", duration: "Durée", level: "Niveau" },
    levelRange: (start: number, end: number) => `de ${start} à ${end}`,
    unknown: "non connu",
    placesTitle: "Lieux de tes sauvegardes",
    placesHelp: "Là où le jeu te situe à chaque sauvegarde, dans l'ordre où ces lieux apparaissent. Tu as pu en visiter d'autres.",
  },
  quests: {
    title: "Quêtes en cours",
    titleCount: (n: number) => `Quêtes en cours (${n})`,
    none: "Aucune quête en cours.",
    objectives: "Objectifs en cours",
    noObjective: "Aucun objectif affiché pour l'instant.",
    since: "Dans ton journal depuis",
    lastChange: "Dernière avancée",
  },
  search: {
    label: "Rechercher dans le récit",
    help: "Titres, textes, lieux, notes et résumés de chapitre, sans tenir compte des majuscules ni des accents. Raccourci : Ctrl + F.",
    clear: "Effacer",
    resultsTitle: "Résultats de la recherche",
    count: (n: number) => count(n, `${n} résultat`, `${n} résultats`),
    none: (query: string) => `Aucun résultat pour « ${query} ».`,
  },
  toc: {
    title: "Sommaire",
    empty: "Aucun épisode pour l'instant.",
  },
  versions: {
    open: (n: number) => `Versions précédentes (${n})`,
    label: "Versions précédentes",
    openAria: (episode: number, n: number) => `Versions précédentes de l'épisode ${episode} (${n})`,
    title: (episode: number) => `Versions précédentes de l'épisode ${episode}`,
    help:
      "La version remise en place remplace le texte actuel, qui rejoint cette liste. Elle est gardée jusqu'à ce que l'épisode change (nouvelle sauvegarde, note modifiée) ou jusqu'à « Tout régénérer ». Un texte que tu as corrigé, lui, reste même après « Tout régénérer » ; remettre une version d'avant ta correction annule celle-ci.",
    writtenAt: (date: string, model: string | undefined) => (model ? `Rédigée le ${date} avec ${model}` : `Rédigée le ${date}`),
    correctedAt: (date: string) => `Corrigée par toi le ${date}`,
    restore: "Remettre cette version",
    restoreAria: (date: string) => `Remettre la version rédigée le ${date}`,
    restored: (episode: number) => `Version précédente remise en place pour l'épisode ${episode}`,
  },
  todos: {
    title: "À faire",
    titleCount: (n: number) => `À faire (${n})`,
    none: "Aucune tâche en cours.",
    newTask: "Nouvelle tâche",
    add: "Ajouter",
    addAria: "Ajouter la tâche",
    done: (n: number) => `Terminées (${n})`,
    linkedEpisode: "Épisode lié",
    noEpisode: "Aucun épisode",
    episodeOption: (n: number, title: string) => `Épisode ${n} : ${title}`,
    episodeMissing: "Épisode introuvable",
    episodeLink: (n: number) => `Épisode ${n}`,
    episodeLinkAria: (n: number) => `Aller à l'épisode ${n}`,
    episodeMissingInline: "épisode introuvable",
    editLabel: "Modifier la tâche",
    saveAria: "Enregistrer la tâche",
    cancelEditAria: "Annuler la modification",
    deleteQuestion: "Supprimer cette tâche ?",
    delete: "Supprimer",
    confirmDeleteAria: (text: string) => `Confirmer la suppression de la tâche : ${text}`,
    keep: "Garder",
    keepAria: (text: string) => `Garder la tâche : ${text}`,
    edit: "Modifier",
    editAria: (text: string) => `Modifier la tâche : ${text}`,
    deleteAria: (text: string) => `Supprimer la tâche : ${text}`,
    announceAdded: (text: string) => `Tâche ajoutée : ${text}`,
    announceDone: (text: string) => `Tâche terminée : ${text}`,
    announceReopened: (text: string) => `Tâche rouverte : ${text}`,
    announceEdited: (text: string) => `Tâche modifiée : ${text}`,
    announceRemoved: (text: string) => `Tâche supprimée : ${text}`,
  },
  settings: {
    title: "Paramètres",
    languages: "Langues",
    uiLanguage: "Langue de l'interface",
    writingLanguage: "Langue des récits",
    writingLanguageHelp:
      "Langue dans laquelle les épisodes et « Statut » sont rédigés. Un changement ne réécrit pas les épisodes existants : utilise « Tout régénérer » pour cela.",
    appearance: "Apparence",
    theme: "Thème",
    themes: { system: "Comme Windows", light: "Clair", dark: "Sombre" },
    palette: "Couleurs",
    palettes: { gold: "Or", frost: "Givre", forest: "Forêt", blood: "Sang et cendre" },
    textSize: "Taille du texte",
    textSizeHelp: "Toute la mise en page suit la taille du texte. Le zoom (Ctrl + et Ctrl −) reste disponible en plus.",
    textSizes: { 50: "Minuscule", 75: "Petite", 100: "Normale", 115: "Grande", 130: "Très grande", 150: "Immense" },
    tileStyle: "Vignettes des jeux",
    tileStyleHelp:
      "L'image de chaque jeu dans « Jeux », prise dans le cache de son lanceur ; à défaut, l'icône du jeu ou ses initiales.",
    tileStyles: { banner: "Bandeau large", table: "Tableau" },
    iconSize: "Taille des icônes",
    iconSizeHelp: "Dans le tableau et la liste des jeux, à côté du nom.",
    iconSizeValue: (px: number) => `${px} px`,
    model: "Modèle de Claude",
    modelHelp: "Utilisé quand c'est Claude qui rédige.",
    modelSonnet: "Équilibré entre qualité et rapidité (recommandé).",
    modelOpus: "Récits plus fins, rédaction plus lente et plus coûteuse.",
    modelHaiku: "Très rapide, mais confond plus souvent personnages et faits.",
    modelOther: "Autre",
    modelOtherHelp: "Alias ou identifiant complet, par ex. claude-opus-5-5.",
    modelId: "Identifiant du modèle",
    modelRequired: "Indique un modèle.",
    quickAccess: "Accès rapide",
    window: "Fenêtre",
    closeToTray: "La croix cache l'application dans la zone de notification",
    closeToTrayHelp:
      "Au lieu de quitter, la croix range Game Chronicle près de l'horloge ; elle continue de suivre tes jeux quand tu les fermes. Un clic sur son icône rouvre la fenêtre, et son menu permet de mettre à jour ou de quitter. Sous Windows 11, l'icône peut se trouver dans « Afficher les icônes cachées », la flèche à côté de l'horloge.",
    notifications: "Notifications Windows",
    notificationsHelp:
      "Elles s'affichent quand la fenêtre de Game Chronicle n'est pas sous tes yeux : cachée, réduite ou derrière une autre fenêtre. Un clic sur l'une d'elles ouvre la chronique concernée.",
    noticeKinds: {
      started: "Début d'une mise à jour, avec sa progression",
      done: "Chronique mise à jour",
      failed: "Échec d'une mise à jour",
    },
    noticeTest: "Envoyer une notification d'essai",
    noticeNotSent: "Windows n'a pas accepté la notification d'essai.",
    noticeSent: "Notification envoyée. Si elle n'apparaît pas, vérifie les paramètres de notification de Windows.",
    noticeStates: {
      disabledForApp: "Windows bloque les notifications de Game Chronicle : active-les dans ses paramètres de notification.",
      disabledForUser: "Les notifications sont désactivées dans Windows pour toutes les applications.",
      disabledByPolicy: "Un administrateur a désactivé les notifications sur ce PC.",
      unavailable: "Windows n'affiche les notifications que pour l'application installée, lancée depuis son raccourci.",
    },
    windowsNotifications: "Paramètres de notification de Windows",
    searchLabel: "Rechercher dans les paramètres",
    searchHelp: "Les mots qui commencent par le texte tapé, dans les titres, explications et choix des réglages, sans tenir compte des majuscules ni des accents. Raccourci : Ctrl + F.",
    searchNone: (query: string) => `Aucun réglage ne correspond à « ${query} ».`,
  },
  service: {
    title: "Service d'écriture",
    help:
      "Ce qui rédige les épisodes. Un changement ne réécrit pas les épisodes existants : utilise « Tout régénérer » pour cela.",
    label: "Service",
    waitToChange: "Une mise à jour est en cours avec le service actuel : attends qu'elle se termine pour en changer.",
    names: {
      claude: "Claude (avec Claude Code)",
      lmstudio: "LM Studio (modèle local)",
      ollama: "Ollama (modèle local)",
      openai: "OpenAI (en ligne)",
      mistral: "Mistral (en ligne)",
      openrouter: "OpenRouter (en ligne)",
      custom: "Autre serveur",
    },
    url: "Adresse du serveur",
    urlHelp: "L'adresse de son API au format d'OpenAI, qui finit souvent par /v1.",
    urlInvalid: "Indique une adresse de serveur valable, par exemple http://localhost:1234/v1.",
    unencrypted: "Connexion non chiffrée : ce qui est envoyé, clé d'accès comprise, peut être lu en chemin.",
    key: "Clé d'accès",
    keyHelp:
      "Gardée dans le coffre de Windows et envoyée à ce serveur seulement. Un serveur local n'en demande presque jamais.",
    keySaved: "Une clé est enregistrée pour ce serveur.",
    keyNone: "Aucune clé enregistrée pour ce serveur.",
    saveKey: "Enregistrer la clé",
    removeKey: "Supprimer la clé",
    keyFailed: "La clé n'a pas pu être enregistrée.",
    model: "Modèle",
    findModels: "Chercher les modèles",
    findingModels: "Recherche des modèles…",
    modelsFound: (n: number) => count(n, `${n} modèle trouvé.`, `${n} modèles trouvés.`),
    chooseModel: "Choisis un modèle",
    otherModel: "Autre…",
    context: "Taille du contexte, en jetons",
    contextHelp:
      "Ce que le modèle peut lire et écrire en une fois. Indique celle qui est réglée sur le serveur : trop grande, une partie du récit se perd sans prévenir ; trop petite, les longues sessions sont résumées en plusieurs fois.",
    contextFromServer: "Valeur indiquée par le serveur.",
    contextInvalid: (min: number) => `Indique une taille de contexte d'au moins ${min} jetons.`,
    confirmTitle: "Envoyer tes parties à ce service ?",
    confirmText: (server: string) => `Pour écrire tes récits, les dialogues, la progression et les notes de tes parties seront envoyés à ${server}.`,
    confirm: "Accepter et enregistrer",
  },
  setup: {
    title: "Qui écrira tes récits ?",
    intro:
      "Les récits sont rédigés par une intelligence artificielle. Choisis laquelle ; tu pourras en changer dans les paramètres.",
    claudeTitle: "Claude",
    claudeText:
      "Le choix conseillé, avec un abonnement Claude. Claude Code n'a pas été trouvé sur ce PC : installe-le et connecte-le à ton compte. Les dialogues de tes parties lui sont envoyés.",
    claude: "Choisir Claude",
    localTitle: "Un modèle sur ce PC",
    localText:
      "Gratuit, et rien ne quitte ton PC. Il faut un logiciel comme LM Studio ou Ollama et une carte graphique assez puissante. La qualité des récits dépend du modèle.",
    local: "Choisir un modèle local",
    onlineTitle: "Un service en ligne",
    onlineText:
      "OpenAI, Mistral, OpenRouter ou un autre, avec ta propre clé d'accès, souvent payante. Les dialogues de tes parties lui sont envoyés.",
    online: "Choisir un service en ligne",
    later: "Plus tard",
  },
  diagnostics: {
    title: "Diagnostic",
    intro:
      "Vérifie que le service d'écriture répond, que les fichiers de l'application se lisent et que la dernière partie de chaque jeu activé est bien comprise. Rien n'est modifié ; seul un court message d'essai est envoyé au service d'écriture.",
    settingsHelp:
      "Un doute ? Vérifie que le service d'écriture répond et que l'application lit bien ses fichiers et tes jeux.",
    open: "Ouvrir le diagnostic",
    run: "Lancer le diagnostic",
    runAgain: "Relancer le diagnostic",
    busy: "Une mise à jour est en cours : attends qu'elle se termine.",
    checking: (what: string) => `Vérification en cours : ${what}…`,
    done: (problems: number, warnings: number) =>
      problems + warnings === 0
        ? "Diagnostic terminé : tout va bien."
        : `Diagnostic terminé : ${count(problems, `${problems} problème`, `${problems} problèmes`)}, ${count(warnings, `${warnings} point à surveiller`, `${warnings} points à surveiller`)}.`,
    copyReport: "Copier le rapport",
    reportHelp:
      "Le rapport est un texte technique en anglais, sans le nom de tes parties ni celui de ton dossier personnel.",
    reportCopied: "Rapport copié.",
    copyCommand: "Copier la commande",
    commandCopied: "Commande copiée : colle-la dans un terminal.",
    copyFailed: "La copie n'a pas fonctionné.",
    testConnection: "Tester la connexion",
    testing: "Test de la connexion…",
    chooseModel: "Choisir le modèle",
    setUpService: "Régler le service d'écriture",
    details: "Détails techniques",
    app: "Application",
    statuses: { ok: "Tout va bien", warning: "À surveiller", problem: "Problème" },
    checks: {
      claudeInstalled: (version: string) => `Claude Code est installé (version ${version}).`,
      claudeMissing: "Claude Code ne démarre pas : il n'est sans doute pas installé sur ce PC.",
      claudeAnswers: (model: string, elapsed: string) =>
        `Claude répond avec le modèle « ${model} » (en ${elapsed}) : la connexion et le compte fonctionnent.`,
      claudeNoAnswer: (seconds: number) =>
        `Claude n'a pas répondu en ${seconds} secondes : vérifie ta connexion à internet.`,
      claudeFailed: "Claude n'a pas pu répondre au message d'essai.",
      claudeCauses: {
        signedOut: "Claude Code n'est connecté à aucun compte : lance la commande « claude auth login » dans un terminal.",
        offline: "Claude est injoignable : vérifie ta connexion à internet et ton pare-feu.",
        unknownModel: (model: string) => `Le modèle « ${model} » n'existe pas, ou ton compte n'y a pas accès.`,
        limit: "La limite d'utilisation de ton compte Claude est atteinte : réessaie plus tard.",
      },
      serverAnswers: (server: string, model: string, elapsed: string) => `${server} répond avec le modèle « ${model} » (en ${elapsed}).`,
      serverNoAnswer: (server: string, seconds: number) => `${server} n'a pas répondu en ${seconds} secondes. Un modèle local peut être long à se charger : réessaie.`,
      appFiles: (n: number) =>
        `Les réglages se lisent bien, ainsi que ${count(n, "la chronique, les notes et les tâches", "les chroniques, les notes et les tâches")} de ${count(n, `${n} partie`, `${n} parties`)}.`,
      appFileUnreadable: (path: string) => `Fichier illisible : ${path}`,
      folderFound: (label: string, path: string) => `${label} : ${path}`,
      folderMissing: (label: string, path: string) => `${label} : introuvable à l'emplacement ${path}`,
      folderNotDetected: (label: string) => `${label} : la recherche automatique n'a rien trouvé.`,
      backupLatest: (date: string) =>
        `Copies de sécurité : la sauvegarde la plus récente déjà copiée date du ${date}.`,
      backupNone: "Copies de sécurité : aucune pour l'instant. La première se fait à l'ouverture d'une chronique.",
      noPartie: "Aucune sauvegarde trouvée.",
      partieRead: (name: string, saves: number, episodes: number) =>
        `Dernière partie lue : ${name} (${count(saves, `${saves} sauvegarde`, `${saves} sauvegardes`)}, ${count(episodes, `${episodes} épisode`, `${episodes} épisodes`)}).`,
      partieUnreadable: (error: string) => `La dernière partie ne se lit pas : ${error}`,
      checkFailed: (error: string) => `Vérification impossible : ${error}`,
      areas: {
        saves: "Des sauvegardes sont illisibles : elles manquent au récit.",
        dialogue: "Des dialogues sont illisibles : ils manquent au récit.",
        names: "Des noms n'ont pas été retrouvés : il peut manquer des personnages, des lieux, des quêtes ou des morts.",
        quests: "Des quêtes sont illisibles : elles manquent au récit.",
        progress: "La progression dans le jeu se lit mal : le récit peut en oublier une partie.",
        texts: "Des textes du jeu sont illisibles : le récit sera moins précis.",
        cache: "Un fichier temporaire est abîmé : l'application le reconstruira d'elle-même.",
      },
    },
  },
  about: {
    title: "À propos",
    version: (version: string) => `Game Chronicle, version ${version}`,
    license: "Logiciel libre, sous licence GNU GPL version 3 ou ultérieure, fourni sans aucune garantie.",
    linksHelp: "Les pages du projet s'ouvrent dans ton navigateur.",
    links: {
      repository: "Le projet sur GitHub",
      releases: "Nouvelles versions",
      bugReport: "Signaler un problème",
      contributing: "Contribuer au projet",
      componentLicenses: "Licences des composants",
    },
    openFailed: "Windows n'a pas pu ouvrir cette page.",
  },
  gameSettings: {
    title: (game: string) => `Paramètres de ${game}`,
    intro:
      "Les dossiers que l'application lit et où elle copie les sauvegardes de ce jeu. Ne les change que si ton installation diffère de l'emplacement habituel.",
    leaveEmpty: (defaultValue: string) => `Laisse vide pour garder la valeur par défaut : ${defaultValue}`,
    updates: "Mise à jour",
    autoUpdate: "Mettre à jour la chronique automatiquement",
    autoUpdateHelp:
      "Le récit s'écrit à l'ouverture d'une chronique et à la fermeture du jeu. Sinon, il ne s'écrit que lorsque tu appuies sur « Mettre à jour ». Les sauvegardes sont copiées dans les deux cas.",
    held: "Un import ou un nettoyage des copies est en cours : attends qu'il se termine.",
  },
  backups: {
    title: "Copies des sauvegardes",
    size: (size: string) => `Les copies des sauvegardes de ce jeu occupent ${size}.`,
    none: "Aucune copie pour l'instant : la première se fait à l'ouverture d'une chronique, ou à la fermeture du jeu.",
    help:
      "Le récit s'écrit à partir de ces copies. Le nettoyage cherche celles dont il n'a plus besoin, puis demande ton accord avant de les retirer.",
    clean: "Nettoyer les copies",
    checking: "Vérification des copies… Cela peut prendre une minute.",
    allNeeded: "Rien à retirer : le récit de ce jeu a besoin de toutes ses copies.",
    nothing: "Rien à retirer : le récit a besoin de ces copies, ou le jeu a encore les sauvegardes et elles seraient copiées de nouveau.",
    unchecked:
      "Rien n'est retiré : l'application n'a pas pu vérifier que le récit resterait le même. Il faut que le jeu soit installé et que toutes ses sauvegardes se lisent.",
    someUnchecked: "Les copies d'autres parties n'ont pas pu être vérifiées : elles restent en place.",
    confirmTitle: (game: string) => `Nettoyer les copies de ${game} ?`,
    summary: (n: number, size: string) =>
      `${count(n, `${n} fichier (${size}) dont le récit n'a pas besoin ira`, `${n} fichiers (${size}) dont le récit n'a pas besoin iront`)} à la corbeille. Les épisodes, les quêtes et les lieux restent les mêmes : l'application vient de le vérifier.`,
    lost: "Ces sauvegardes ne pourront plus être remises dans le jeu.",
    recycleBin: "La place ne sera libérée qu'une fois la corbeille de Windows vidée.",
    changed: "Les copies ont changé entre-temps et rien n'a été retiré : voici ce qui peut l'être maintenant.",
    confirm: "Mettre à la corbeille",
    working: "Nouvelle vérification, puis envoi à la corbeille…",
    done: (n: number, size: string) =>
      `${count(n, `${n} fichier (${size}) envoyé`, `${n} fichiers (${size}) envoyés`)} à la corbeille. Vide-la pour libérer la place.`,
  },
  transfer: {
    title: "Sauvegarde des données",
    help:
      "Exporte dans un fichier les chroniques, les notes et les tâches de toutes les parties de ce jeu, pour les retrouver après une réinstallation sans tout rédiger à nouveau. Les sauvegardes du jeu n'en font pas partie.",
    export: "Exporter les données",
    import: "Importer des données",
    fileName: (game: string, date: string) => `${game} - données Game Chronicle ${date}`,
    exported: (path: string) => `Données exportées : ${path}`,
    nothingToExport: "Aucune donnée à exporter pour ce jeu.",
    emptyFile: "Ce fichier ne contient aucune partie.",
    importTitle: "Importer des données",
    addedList: (n: number) => count(n, "Partie ajoutée", `${n} parties ajoutées`),
    existingList: (n: number) => count(n, "Partie déjà présente", `${n} parties déjà présentes`),
    modeLegend: "Que faire des parties déjà présentes ?",
    modes: { replace: "Remplacer", merge: "Fusionner", skip: "Ignorer" },
    modeHelp: {
      replace: "Les données du fichier prennent la place des données actuelles.",
      merge:
        "Pour chaque épisode, le texte le plus récent est gardé et l'autre rejoint ses versions précédentes. Deux notes différentes sont gardées toutes les deux ; les tâches sont réunies.",
      skip: "Elles restent telles quelles ; seules les nouvelles parties sont importées.",
    },
    safetyNote:
      "Avant de remplacer ou de fusionner, l'application enregistre une copie de sécurité des données actuelles dans son dossier ; elle garde les 5 dernières.",
    confirm: "Importer",
    imported: (n: number, safetyCopy: string | null) =>
      `${count(n, "1 partie importée", `${n} parties importées`)}.${safetyCopy ? ` Copie de sécurité : ${safetyCopy}` : ""}`,
    noteMarker: "— Note importée —",
  },
  error: (e: AppErrorInfo): string => {
    switch (e.code) {
      case "unreadableFile":
        return `Fichier illisible : ${e.path} (${e.detail})`;
      case "noSaves":
        return `Aucune sauvegarde pour la partie ${e.characterId}.`;
      case "emptyTodo":
        return "Une tâche ne peut pas être vide.";
      case "claudeLaunch":
        return `Impossible de lancer Claude Code : ${e.detail}`;
      case "claudeOutput":
        return `Claude Code n'a pas répondu correctement (code ${e.exitCode}). ${e.detail}`;
      case "claudeError":
        return `Claude Code a renvoyé une erreur : ${e.detail}`;
      case "serviceNotSet":
        return "Le service d'écriture n'est pas réglé : indique son adresse et son modèle dans les paramètres.";
      case "serverUnreachable":
        return `${e.server} est injoignable : vérifie que le serveur est lancé et que son adresse est juste.`;
      case "serverRefused":
        if (e.cause === "key") return `${e.server} refuse l'accès : vérifie ta clé dans les paramètres.`;
        if (e.cause === "unknownModel") return `${e.server} ne connaît pas le modèle « ${e.model} ».`;
        if (e.cause === "limit") return `La limite d'utilisation ou le crédit de ton compte ${e.server} est épuisé.`;
        return `${e.server} a refusé la demande (code ${e.status}) : ${e.detail}`;
      case "serverOutput":
        return `Le modèle « ${e.model} » (${e.server}) n'a pas répondu dans le format demandé : essaie un autre modèle.`;
      case "contextTooSmall":
        return `Ce texte dépasse ce que le modèle peut lire : augmente la taille du contexte dans ${e.server} et dans les paramètres, ou choisis un autre modèle.`;
      case "updateCancelled":
        return "Mise à jour arrêtée ; la chronique précédente a été restaurée.";
      case "invalidExport":
        return `Ce fichier n'est pas un export de Game Chronicle valide (${e.detail}).`;
      case "exportOtherGame":
        return `Ce fichier contient les données d'un autre jeu (${e.gameId}).`;
      case "newerExport":
        return `Ce fichier vient d'une version plus récente de l'application (format ${e.version}) : mets l'application à jour pour l'importer.`;
    }
  },
};

export type Messages = typeof fr;

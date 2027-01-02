import type { Messages } from "./fr";
import { plural } from "./plural";

const count = (n: number, one: string, other: string) => plural("es", n, { one, other });
const files = (n: number) => count(n, `${n} archivo copiado`, `${n} archivos copiados`);
const pad = (m: number) => String(m).padStart(2, "0");

export const es: Messages = {
  app: {
    loading: "Cargando…",
    navigation: "Navegación",
    games: "Juegos",
    settings: "Ajustes",
  },
  tray: {
    open: "Abrir",
    quit: "Salir",
  },
  quit: {
    title: "¿Salir de Game Chronicle?",
    text: "Se está actualizando una crónica. Salir la detiene y deja la crónica como estaba.",
    keep: "Seguir actualizando",
    confirm: "Detener y salir",
    stopping: "Deteniendo la actualización antes de salir…",
    afterImport: "Terminando la importación antes de salir…",
    afterCleanUp: "Terminando la limpieza de las copias antes de salir…",
  },
  background: {
    about: (game, text) => `${game}: ${text}`,
    nothing: (game) =>
      game ? `${game}: no hay ninguna crónica empezada que actualizar.` : "Ningún juego activado tiene partidas guardadas todavía.",
    wait: (game) => `La crónica de ${game} se está actualizando; se mostrará al terminar.`,
  },
  notices: {
    title: (game, party) => `${game} — ${party}`,
    started: "Actualizando la crónica…",
    done: (written) => count(written, "1 episodio escrito", `${written} episodios escritos`),
    statusDone: "«Estado» reescrito",
    upToDate: "La crónica ya está al día",
    postponed: "El relato se escribirá cuando cierres el juego",
    failed: (reason) => `La actualización falló: ${reason}`,
    testBody: "Las notificaciones de Game Chronicle se muestran bien.",
  },
  common: {
    save: "Guardar",
    cancel: "Cancelar",
    close: "Cerrar",
    readingSaves: "Leyendo las partidas guardadas…",
    duration: (h, m) => (h > 0 ? `${h} h ${pad(m)} min` : `${m} min`),
    elapsed: (m, s) => (m > 0 ? `${m} min ${pad(s)} s` : `${s} s`),
  },
  games: {
    title: "Tus juegos",
    welcome: "¡Bienvenido! Activa los juegos a los que juegas: la aplicación leerá sus partidas para contar tus aventuras.",
    enabled: (n) => `Activados (${n})`,
    noneEnabled: "Todavía no hay ningún juego activado.",
    available: (n) => `Disponibles (${n})`,
    availableHelp:
      "Juegos que la aplicación sabe leer. Un juego desactivado desaparece de aquí, pero conserva sus crónicas, notas y tareas.",
    noneAvailable: "Todos los juegos compatibles están activados.",
    enable: "Activar",
    enableAria: (game) => `Activar ${game}`,
    disable: "Desactivar",
    disableAria: (game) => `Desactivar ${game}`,
    enabledAnnounce: (game) => `${game} activado.`,
    disabledAnnounce: (game) => `${game} desactivado; sus datos se conservan.`,
    isNew: "Nuevo",
    notFound: "No encontrado en este PC",
    scanning: "Buscando juegos instalados…",
    unsupported: (n) => `No compatibles (${n})`,
    /** Before the scan has counted them. */
    unsupportedTab: "No compatibles",
    tabsLabel: "Categorías de juegos",
    unsupportedHelp: "Juegos instalados en este PC que la aplicación aún no sabe leer.",
    noneUnsupported: "No se encontró ningún otro juego en este PC.",
    delete: "Eliminar",
    deleteAria: (game) => `Eliminar ${game}`,
    settingsAria: (game) => `Ajustes del juego ${game}`,
    deletedAnnounce: (game) => `${game} eliminado; sus datos están en la papelera.`,
    hide: "Ocultar",
    hideAria: (game) => `Ocultar ${game}`,
    hiddenAnnounce: (game) => `${game} ocultado.`,
    show: "Volver a mostrar",
    showAria: (game) => `Volver a mostrar ${game}`,
    shownAnnounce: (game) => `${game} vuelve a mostrarse.`,
    restore: "Recuperar",
    restoreAria: (game) => `Recuperar ${game}`,
    restoredAnnounce: (game) => `${game} vuelve a estar entre los juegos disponibles.`,
    removed: (n) => `Retirados (${n})`,
    removedHelp:
      "Los juegos eliminados y los juegos no compatibles ocultos. «Recuperar» vuelve a hacer disponible un juego, sin sus datos anteriores.",
    removedKind: "eliminado",
    hiddenKind: "oculto",
    openFolder: "Abrir en el Explorador",
    openFolderAria: (game: string) => `Abrir en el Explorador la carpeta de ${game}`,
    openFolderFailed: (game: string) => `No se pudo abrir la carpeta de ${game}.`,
    sortLabel: "Ordenar",
    sorts: { name: "Nombre (A → Z)", "name-desc": "Nombre (Z → A)", recent: "Última partida jugada" },
    allGames: "Todos los juegos",
    sidebarLabel: "Lista de juegos",
    filterLabel: "Filtrar juegos",
    filterCount: (n: number) => count(n, `${n} juego`, `${n} juegos`),
    noMatch: "Ningún juego coincide.",
    parties: "Partidas",
    coverage: {
      title: "Lo que se cuenta",
      told: "En el relato",
      notInSaves: "Ausente de las partidas guardadas",
      notRead: "La aplicación aún no lo lee",
      goodToKnow: "Conviene saber",
    },
    details: "Detalles",
    detailLauncher: "Lanzador",
    detailFolder: "Carpeta",
    detailParties: "Partidas",
    detailEpisodes: "Episodios escritos",
    detailLastSession: "Última sesión",
    sources: {
      steam: "Steam",
      epic: "Epic Games",
      gog: "GOG",
      xbox: "Xbox",
      windows: "Reconocido por Windows",
      installer: "Ninguno, instalador propio del juego",
      manual: "Añadido a mano",
    },
    addGame: "Añadir un juego",
    addGameHint: "Elegir su carpeta en este PC",
    addFolder: (folder) => `Carpeta: ${folder}`,
    addName: "Nombre del juego",
    addConfirm: "Añadir",
    addNameMissing: "Dale un nombre al juego.",
    addedAnnounce: (game) => `${game} añadido.`,
    addedSupported: (game) =>
      `${game} añadido: esta carpeta contiene un juego compatible, que encontrarás entre los juegos activados o disponibles.`,
    forget: "Quitar de la lista",
    forgetAria: (game) => `Quitar ${game} de la lista`,
    forgottenAnnounce: (game) => `${game} quitado de la lista; no se ha tocado nada en el disco.`,
    request: "Pedir compatibilidad",
    requestAria: (game) => `Pedir compatibilidad con ${game}`,
  },
  requestGame: {
    title: (game) => `¿Pedir compatibilidad con ${game}?`,
    text:
      "GitHub se abrirá en tu navegador y recibirá el nombre del juego y el de su tienda. Necesitas una cuenta; no se publica nada hasta que envíes el formulario, y tu petición será entonces visible para todos.",
    searchFirst: "Mira primero si alguien ya ha pedido este juego.",
    search: "Buscar una petición existente",
    openForm: "Abrir el formulario",
  },
  deleteGame: {
    title: (game) => `¿Eliminar ${game}?`,
    computing: "Calculando lo que se eliminará…",
    summary: (characters, notes, tasks) =>
      `Irán a la papelera: ${count(characters, `${characters} crónica`, `${characters} crónicas`)} de partida, ${count(notes, `${notes} nota`, `${notes} notas`)} y ${count(tasks, `${tasks} tarea`, `${tasks} tareas`)}, además de las copias de seguridad de importación y las cachés de este juego.`,
    noData: "Este juego no tiene datos en la aplicación: solo se retirará del inicio.",
    afterwards:
      "El juego pasará a «Retirados»; «Recuperar» lo volverá a hacer disponible, sin estos datos. Todo se puede recuperar desde la papelera de Windows.",
    withBackups: (size) => `Eliminar también las copias de las partidas (${size})`,
    withBackupsHelp:
      "Son las únicas copias que permitirían volver a redactarlo todo si las partidas del juego han desaparecido.",
    exportFirst: "Exportar antes",
    confirm: "Eliminar",
    working: "Eliminando…",
  },
  characters: {
    gameSettings: "Ajustes del juego",
    noSaves:
      "No se encontró ninguna partida guardada. Si las partidas de este juego están en otro lugar, indica su carpeta en los ajustes del juego.",
    levelAndPlace: (level, place) =>
      [level !== undefined && `Nivel ${level}`, place].filter(Boolean).join(" · "),
    lastPlayed: (date, saves) =>
      `Jugado el ${date} · ${count(saves, `${saves} partida guardada`, `${saves} partidas guardadas`)}`,
    isDefault: "partida predeterminada",
    showProvisional: (n) =>
      count(n, "Mostrar la partida sin nombre (prueba)", `Mostrar las ${n} partidas sin nombre (pruebas)`),
    hideProvisional: (n) =>
      count(n, "Ocultar la partida sin nombre (prueba)", `Ocultar las ${n} partidas sin nombre (pruebas)`),
  },
  chronicle: {
    progressBackup: "Copiando las nuevas partidas guardadas…",
    progressEpisode: (n, total) => `Escribiendo el episodio ${n} de ${total}…`,
    progressChapter: (n) => `Redactando el resumen del capítulo ${n}…`,
    progressStatus: "Escribiendo «Estado»…",
    progressDone: (written, copied, elapsed) =>
      `${count(written, `${written} episodio escrito`, `${written} episodios escritos`)} en ${elapsed} · ${files(copied)}`,
    progressStatusDone: (copied, elapsed) => `«Estado» reescrito en ${elapsed} · ${files(copied)}`,
    progressCorrectionDone: (elapsed) => `Corrección tenida en cuenta: «Estado» reescrito en ${elapsed}`,
    correctionSaved: "Corrección guardada.",
    correctionStopped: "Detenido: tu corrección se conserva. «Estado» se reescribirá en la próxima actualización.",
    progressUpToDate: (copied) => `Crónica al día · ${files(copied)}`,
    progressPostponed: (copied) => `El relato se escribirá cuando cierres el juego · ${files(copied)}`,
    stopping: "Deteniendo…",
    stoppingShort: "Deteniendo…",
    stop: "Detener",
    characterMeta: (level, place, date) =>
      [level !== undefined && `Nivel ${level}`, place, `jugado el ${date}`].filter(Boolean).join(" · "),
    confirm: "Confirmar",
    update: "Actualizar",
    regenerate: "Regenerar todo",
    export: "Exportar",
    exportAria: "Exportar la crónica en Markdown",
    exported: (path) => `Crónica exportada: ${path}`,
    toWrite: (n) =>
      count(n, "Queda 1 episodio por escribir: «Actualizar» lo redacta.", `Quedan ${n} episodios por escribir: «Actualizar» los redacta.`),
    gameRunning: (game) => `${game} está abierto: la crónica se actualizará cuando lo cierres.`,
    waitingOther: (game) => `Esta actualización espera a que termine la de ${game}.`,
    unreadable:
      "No se ha podido leer una parte de lo que cuentan tus partidas guardadas. Los episodios afectados se quedan como están hasta que se pueda leer.",
    regenerateWarning: "Se reescribirán todos los episodios. Tus notas nunca se modifican.",
    regenerateKept: (n) => count(n, `${n} episodio que corregiste se conservará tal cual.`, `${n} episodios que corregiste se conservarán tal cual.`),
    regenerateRemovedThreads: "Las tareas que quitaste de «Estado» se olvidarán y podrán volver a aparecer.",
    regenerateTitle: "¿Regenerar todo?",
    regenerateCount: (n, service, canCost) => `${count(n, `Se escribirá ${n} texto`, `Se escribirán ${n} textos`)} con ${service}.${canCost ? " Este servicio puede ser de pago." : ""}`,
    writingTitle: "Escritura en curso",
    writingHelp: "La crónica aparecerá al terminar. «Detener» lo interrumpe todo y restaura los episodios anteriores.",
    writingHelpCorrection: "Tu corrección está guardada. «Detener» la conserva y deja los demás textos como estaban.",
    whereNow: "Estado",
    notWritten: "Aún no escrito.",
    addThread: "Añadir a tareas",
    addThreadAria: (text) => `Añadir a tareas: ${text}`,
    threadAdded: "en tus tareas",
    threadAddedAria: (text) => `Ya está en tus tareas: ${text}`,
    removeThread: "Quitar",
    removeThreadAria: (text) => `Quitar del estado: ${text}`,
    threadRemoved: (text) => `Quitada del estado: ${text}`,
    removedThreads: (n) => count(n, `Tarea quitada (${n})`, `Tareas quitadas (${n})`),
    restoreThread: "Devolver",
    restoreThreadAria: (text) => `Devolver al estado: ${text}`,
    threadRestored: (text) => `De vuelta en el estado: ${text}`,
    episodes: "Episodios",
    episodesOrder: "(del más reciente al más antiguo)",
    noSessions: "No se encontró ninguna sesión de juego para esta partida.",
    orphanNotes: "Notas sin episodio",
    orphanNotesHelp: "Estas notas pertenecían a episodios que se han vuelto a dividir.",
    untitledInline: "por escribir",
    lastWritten: (date: string) => `Última redacción: ${date}`,
  },
  chapters: {
    number: (n) => `Capítulo ${n}`,
    titled: (n, title) => `Capítulo ${n}: ${title}`,
    range: (first, last) => (first === last ? `episodio ${first}` : `episodios ${first} a ${last}`),
    current: "en curso",
    pending: "resumen redactado en la próxima actualización",
  },
  exportFile: {
    title: (name, game) => `${name} — crónica (${game})`,
    exportedOn: (date) => `Exportada el ${date}`,
    note: "Tu nota:",
  },
  episode: {
    number: (n) => `Episodio ${n}`,
    untitled: "Por escribir",
    outdated: "por actualizar",
    writtenAt: (date: string) => `Escrito el ${date}`,
    correctedAt: (date) => `Corregido por ti el ${date}`,
    writtenFromCorrectionAt: (date) => `Escrito el ${date} a partir de tu corrección`,
    playtime: (duration) => `${duration} de juego`,
    levels: (start, end) => (start === end ? `nivel ${end}` : `nivel ${start} → ${end}`),
    placesForScreenReader: (places) => `lugares: ${places.join(", luego ")}`,
    noteLabel: (n) => `Tu nota sobre el episodio ${n} (se tendrá en cuenta en la próxima actualización)`,
    tasks: "Tareas",
    newTask: (n) => `Nueva tarea del episodio ${n}`,
    add: "Añadir",
    addTaskSubmitAria: (n) => `Añadir la tarea al episodio ${n}`,
    cancelTaskAria: (n) => `Cancelar la nueva tarea del episodio ${n}`,
    addNote: "Añadir una nota",
    addNoteAria: (n) => `Añadir una nota al episodio ${n}`,
    addTask: "Añadir una tarea",
    addTaskAria: (n) => `Añadir una tarea al episodio ${n}`,
    edit: "Modificar",
    editAria: (n) => `Modificar el episodio ${n}`,
    editTitle: (n) => `Título del episodio ${n}`,
    editText: (n) => `Relato del episodio ${n}`,
    editHelp:
      "Tu texto sustituye a este, que pasa a las versiones anteriores. «Estado», y el resumen del capítulo si existe, se reescriben enseguida para tenerlo en cuenta.",
    editSaveAria: (n) => `Guardar el episodio ${n}`,
    editCancelAria: (n) => `Cancelar la modificación del episodio ${n}`,
    corrected: (n) => `Episodio ${n} corregido`,
  },
  journey: {
    title: "Recorrido",
    period: "Periodo narrado",
    dates: (start, end) => `del ${start} al ${end}`,
    playtime: "Tiempo de juego",
    byCounter: (duration) => `${duration}, según el contador del juego`,
    withoutUnknown: (n) => count(n, `(sin ${n} episodio cuya duración no se conoce)`, `(sin ${n} episodios cuya duración no se conoce)`),
    level: "Nivel actual",
    savePlaces: "Lugares de guardado",
    caption: "Episodio por episodio, del más antiguo al más reciente",
    columns: { episode: "Episodio", date: "Fecha", duration: "Duración", level: "Nivel" },
    levelRange: (start, end) => `de ${start} a ${end}`,
    unknown: "no se conoce",
    placesTitle: "Lugares de tus partidas guardadas",
    placesHelp: "Donde el juego te sitúa en cada partida guardada, en el orden en que aparecen estos lugares. Puede que hayas visitado otros.",
  },
  quests: {
    title: "Misiones en curso",
    titleCount: (n) => `Misiones en curso (${n})`,
    none: "Ninguna misión en curso.",
    objectives: "Objetivos actuales",
    noObjective: "Todavía no se muestra ningún objetivo.",
    since: "En tu diario desde",
    lastChange: "Último avance",
  },
  search: {
    label: "Buscar en el relato",
    help: "Títulos, textos, lugares, notas y resúmenes de capítulo, sin distinguir mayúsculas ni acentos. Atajo: Ctrl + F.",
    clear: "Borrar",
    resultsTitle: "Resultados de la búsqueda",
    count: (n) => count(n, `${n} resultado`, `${n} resultados`),
    none: (query) => `Ningún resultado para «${query}».`,
  },
  toc: {
    title: "Índice",
    empty: "Todavía no hay episodios.",
  },
  versions: {
    open: (n) => `Versiones anteriores (${n})`,
    label: "Versiones anteriores",
    openAria: (episode, n) => `Versiones anteriores del episodio ${episode} (${n})`,
    title: (episode) => `Versiones anteriores del episodio ${episode}`,
    help:
      "La versión restaurada sustituye al texto actual, que pasa a esta lista. Se conserva hasta que el episodio cambie (nueva partida guardada, nota modificada) o hasta «Regenerar todo». Un texto que corregiste se conserva incluso después de «Regenerar todo»; restaurar una versión anterior a tu corrección la anula.",
    writtenAt: (date, model) => (model ? `Escrita el ${date} con ${model}` : `Escrita el ${date}`),
    correctedAt: (date) => `Corregida por ti el ${date}`,
    restore: "Restaurar esta versión",
    restoreAria: (date) => `Restaurar la versión escrita el ${date}`,
    restored: (episode) => `Versión anterior restaurada en el episodio ${episode}`,
  },
  todos: {
    title: "Por hacer",
    titleCount: (n) => `Por hacer (${n})`,
    none: "No hay tareas pendientes.",
    newTask: "Nueva tarea",
    add: "Añadir",
    addAria: "Añadir la tarea",
    done: (n) => `Terminadas (${n})`,
    linkedEpisode: "Episodio vinculado",
    noEpisode: "Ningún episodio",
    episodeOption: (n, title) => `Episodio ${n}: ${title}`,
    episodeMissing: "Episodio no encontrado",
    episodeLink: (n) => `Episodio ${n}`,
    episodeLinkAria: (n) => `Ir al episodio ${n}`,
    episodeMissingInline: "episodio no encontrado",
    editLabel: "Editar la tarea",
    saveAria: "Guardar la tarea",
    cancelEditAria: "Cancelar la edición",
    deleteQuestion: "¿Eliminar esta tarea?",
    delete: "Eliminar",
    confirmDeleteAria: (text) => `Confirmar la eliminación de la tarea: ${text}`,
    keep: "Conservar",
    keepAria: (text) => `Conservar la tarea: ${text}`,
    edit: "Editar",
    editAria: (text) => `Editar la tarea: ${text}`,
    deleteAria: (text) => `Eliminar la tarea: ${text}`,
    announceAdded: (text) => `Tarea añadida: ${text}`,
    announceDone: (text) => `Tarea terminada: ${text}`,
    announceReopened: (text) => `Tarea reabierta: ${text}`,
    announceEdited: (text) => `Tarea modificada: ${text}`,
    announceRemoved: (text) => `Tarea eliminada: ${text}`,
  },
  settings: {
    title: "Ajustes",
    languages: "Idiomas",
    uiLanguage: "Idioma de la interfaz",
    writingLanguage: "Idioma de los relatos",
    writingLanguageHelp:
      "Idioma en el que se escriben los episodios y «Estado». Un cambio no reescribe los episodios existentes: usa «Regenerar todo» para eso.",
    appearance: "Apariencia",
    theme: "Tema",
    themes: { system: "Como Windows", light: "Claro", dark: "Oscuro" },
    palette: "Colores",
    palettes: { gold: "Oro", frost: "Escarcha", forest: "Bosque", blood: "Sangre y ceniza" },
    textSize: "Tamaño del texto",
    textSizeHelp: "Todo el diseño sigue el tamaño del texto. El zoom (Ctrl + y Ctrl −) sigue disponible además.",
    textSizes: { 50: "Muy pequeño", 75: "Pequeño", 100: "Normal", 115: "Grande", 130: "Muy grande", 150: "Enorme" },
    tileStyle: "Miniaturas de los juegos",
    tileStyleHelp:
      "La imagen de cada juego en «Juegos», tomada de la caché de su lanzador; si no la hay, el icono del juego o sus iniciales.",
    tileStyles: { banner: "Banda ancha", table: "Tabla" },
    iconSize: "Tamaño de los iconos",
    iconSizeHelp: "En la tabla y la lista de juegos, junto al nombre.",
    iconSizeValue: (px: number) => `${px} px`,
    model: "Modelo de Claude",
    modelHelp: "Se usa cuando escribe Claude.",
    modelSonnet: "Equilibrio entre calidad y rapidez (recomendado).",
    modelOpus: "Relatos más finos, escritura más lenta y más cara.",
    modelHaiku: "Muy rápido, pero confunde más a menudo personajes y hechos.",
    modelOther: "Otro",
    modelOtherHelp: "Alias o identificador completo, p. ej. claude-opus-5-5.",
    modelId: "Identificador del modelo",
    modelRequired: "Indica un modelo.",
    quickAccess: "Acceso rápido",
    window: "Ventana",
    closeToTray: "La X oculta la aplicación en el área de notificación",
    closeToTrayHelp:
      "En lugar de salir, la X guarda Game Chronicle junto al reloj; sigue pendiente de tus juegos cuando los cierras. Un clic en su icono vuelve a abrir la ventana, y su menú permite actualizar o salir. En Windows 11, el icono puede estar en «Mostrar iconos ocultos», la flecha junto al reloj.",
    notifications: "Notificaciones de Windows",
    notificationsHelp:
      "Aparecen cuando la ventana de Game Chronicle no está a la vista: oculta, minimizada o detrás de otra ventana. Un clic en una de ellas abre su crónica.",
    noticeKinds: {
      started: "Inicio de una actualización, con su progreso",
      done: "Crónica actualizada",
      failed: "Fallo de una actualización",
    },
    noticeTest: "Enviar una notificación de prueba",
    noticeNotSent: "Windows no aceptó la notificación de prueba.",
    noticeSent: "Notificación enviada. Si no aparece, revisa la configuración de notificaciones de Windows.",
    noticeStates: {
      disabledForApp: "Windows bloquea las notificaciones de Game Chronicle: actívalas en su configuración de notificaciones.",
      disabledForUser: "Las notificaciones están desactivadas en Windows para todas las aplicaciones.",
      disabledByPolicy: "Un administrador desactivó las notificaciones en este PC.",
      unavailable: "Windows solo muestra notificaciones de la aplicación instalada, abierta desde su acceso directo.",
    },
    windowsNotifications: "Configuración de notificaciones de Windows",
    searchLabel: "Buscar en los ajustes",
    searchHelp: "Palabras que empiezan por lo que escribes, en los títulos, explicaciones y opciones de los ajustes, sin distinguir mayúsculas ni acentos. Atajo: Ctrl + F.",
    searchNone: (query) => `Ningún ajuste coincide con «${query}».`,
  },
  service: {
    title: "Servicio de escritura",
    help:
      "Lo que escribe los episodios. Un cambio no reescribe los episodios existentes: usa «Regenerar todo» para eso.",
    label: "Servicio",
    waitToChange: "Hay una actualización en curso con el servicio actual: espera a que termine para cambiarlo.",
    names: {
      claude: "Claude (con Claude Code)",
      lmstudio: "LM Studio (modelo local)",
      ollama: "Ollama (modelo local)",
      openai: "OpenAI (en línea)",
      mistral: "Mistral (en línea)",
      openrouter: "OpenRouter (en línea)",
      custom: "Otro servidor",
    },
    url: "Dirección del servidor",
    urlHelp: "La dirección de su API con el formato de OpenAI, que suele terminar en /v1.",
    urlInvalid: "Indica una dirección de servidor válida, por ejemplo http://localhost:1234/v1.",
    unencrypted:
      "Conexión sin cifrar: lo que se envía, incluida la clave de acceso, puede leerse por el camino.",
    key: "Clave de acceso",
    keyHelp:
      "Se guarda en el almacén de credenciales de Windows y solo se envía a este servidor. Un servidor local casi nunca la pide.",
    keySaved: "Hay una clave guardada para este servidor.",
    keyNone: "No hay ninguna clave guardada para este servidor.",
    saveKey: "Guardar la clave",
    removeKey: "Eliminar la clave",
    keyFailed: "No se ha podido guardar la clave.",
    model: "Modelo",
    findModels: "Buscar los modelos",
    findingModels: "Buscando modelos…",
    modelsFound: (n) => count(n, `${n} modelo encontrado.`, `${n} modelos encontrados.`),
    chooseModel: "Elige un modelo",
    otherModel: "Otro…",
    context: "Tamaño del contexto, en tokens",
    contextHelp:
      "Lo que el modelo puede leer y escribir de una vez. Indica el que tiene el servidor: si es demasiado grande, se pierde parte del relato sin aviso; si es demasiado pequeño, las sesiones largas se resumen en varias veces.",
    contextFromServer: "Valor indicado por el servidor.",
    contextInvalid: (min) => `Indica un tamaño de contexto de al menos ${min} tokens.`,
    confirmTitle: "¿Enviar tus partidas a este servicio?",
    confirmText: (server) => `Para escribir tus relatos, los diálogos, el progreso y las notas de tus partidas se enviarán a ${server}.`,
    confirm: "Aceptar y guardar",
  },
  setup: {
    title: "¿Quién escribirá tus relatos?",
    intro:
      "Los relatos los escribe una inteligencia artificial. Elige cuál; podrás cambiarla en los ajustes.",
    claudeTitle: "Claude",
    claudeText:
      "La opción recomendada, con una suscripción a Claude. No se ha encontrado Claude Code en este PC: instálalo y conéctalo a tu cuenta. Se le envían los diálogos de tus partidas.",
    claude: "Elegir Claude",
    localTitle: "Un modelo en este PC",
    localText:
      "Gratis, y nada sale de tu PC. Hace falta un programa como LM Studio u Ollama y una tarjeta gráfica bastante potente. La calidad de los relatos depende del modelo.",
    local: "Elegir un modelo local",
    onlineTitle: "Un servicio en línea",
    onlineText:
      "OpenAI, Mistral, OpenRouter u otro, con tu propia clave de acceso, a menudo de pago. Se le envían los diálogos de tus partidas.",
    online: "Elegir un servicio en línea",
    later: "Más tarde",
  },
  diagnostics: {
    title: "Diagnóstico",
    intro:
      "Comprueba que el servicio de escritura responde, que los archivos de la aplicación se pueden leer y que la última partida de cada juego activado se entiende bien. No se modifica nada; solo se envía al servicio de escritura un breve mensaje de prueba.",
    settingsHelp:
      "¿Alguna duda? Comprueba que el servicio de escritura responde y que la aplicación lee bien sus archivos y tus juegos.",
    open: "Abrir el diagnóstico",
    run: "Iniciar el diagnóstico",
    runAgain: "Repetir el diagnóstico",
    busy: "Hay una actualización en curso: espera a que termine.",
    checking: (what) => `Comprobando: ${what}…`,
    done: (problems, warnings) =>
      problems + warnings === 0
        ? "Diagnóstico terminado: todo va bien."
        : `Diagnóstico terminado: ${count(problems, `${problems} problema`, `${problems} problemas`)}, ${count(warnings, `${warnings} punto que vigilar`, `${warnings} puntos que vigilar`)}.`,
    copyReport: "Copiar el informe",
    reportHelp:
      "El informe es un texto técnico en inglés, sin el nombre de tus partidas ni el de tu carpeta personal.",
    reportCopied: "Informe copiado.",
    copyCommand: "Copiar el comando",
    commandCopied: "Comando copiado: pégalo en un terminal.",
    copyFailed: "No se pudo copiar.",
    testConnection: "Probar la conexión",
    testing: "Probando la conexión…",
    chooseModel: "Elegir el modelo",
    setUpService: "Configurar el servicio de escritura",
    details: "Detalles técnicos",
    app: "Aplicación",
    statuses: { ok: "Todo va bien", warning: "Por vigilar", problem: "Problema" },
    checks: {
      claudeInstalled: (version) => `Claude Code está instalado (versión ${version}).`,
      claudeMissing: "Claude Code no se inicia: probablemente no está instalado en este PC.",
      claudeAnswers: (model, elapsed) =>
        `Claude responde con el modelo «${model}» (en ${elapsed}): la conexión y la cuenta funcionan.`,
      claudeNoAnswer: (seconds) => `Claude no respondió en ${seconds} segundos: comprueba tu conexión a internet.`,
      claudeFailed: "Claude no pudo responder al mensaje de prueba.",
      claudeCauses: {
        signedOut: "Claude Code no está conectado a ninguna cuenta: ejecuta el comando «claude auth login» en un terminal.",
        offline: "No se puede contactar con Claude: comprueba tu conexión a internet y tu cortafuegos.",
        unknownModel: (model) => `El modelo «${model}» no existe o tu cuenta no tiene acceso a él.`,
        limit: "Tu cuenta de Claude ha alcanzado su límite de uso: inténtalo más tarde.",
      },
      serverAnswers: (server, model, elapsed) => `${server} responde con el modelo «${model}» (en ${elapsed}).`,
      serverNoAnswer: (server, seconds) => `${server} no ha respondido en ${seconds} segundos. Un modelo local puede tardar en cargarse: vuelve a intentarlo.`,
      appFiles: (n) =>
        `Los ajustes se leen bien, igual que las crónicas, notas y tareas de ${count(n, `${n} partida`, `${n} partidas`)}.`,
      appFileUnreadable: (path) => `Archivo ilegible: ${path}`,
      folderFound: (label, path) => `${label}: ${path}`,
      folderMissing: (label, path) => `${label}: no se encuentra en ${path}`,
      folderNotDetected: (label) => `${label}: la búsqueda automática no encontró nada.`,
      backupLatest: (date) => `Copias de seguridad: la partida guardada más reciente ya copiada es del ${date}.`,
      backupNone: "Copias de seguridad: ninguna todavía. La primera se hace al abrir una crónica.",
      noPartie: "No se encontró ninguna partida guardada.",
      partieRead: (name, saves, episodes) =>
        `Última partida leída: ${name} (${count(saves, `${saves} guardado`, `${saves} guardados`)}, ${count(episodes, `${episodes} episodio`, `${episodes} episodios`)}).`,
      partieUnreadable: (error) => `No se puede leer la última partida: ${error}`,
      checkFailed: (error) => `No se pudo comprobar: ${error}`,
      areas: {
        saves: "Algunas partidas guardadas son ilegibles: faltan en el relato.",
        dialogue: "Algunos diálogos son ilegibles: faltan en el relato.",
        names: "No se encontraron algunos nombres: pueden faltar personajes, lugares, misiones o muertes.",
        quests: "Algunas misiones son ilegibles: faltan en el relato.",
        progress: "El progreso del juego solo se lee en parte: el relato puede olvidar algo.",
        texts: "Algunos textos del juego son ilegibles: el relato será menos preciso.",
        cache: "Un archivo temporal está dañado: la aplicación lo reconstruirá sola.",
      },
    },
  },
  about: {
    title: "Acerca de",
    version: (version) => `Game Chronicle, versión ${version}`,
    license: "Software libre, con licencia GNU GPL versión 3 o posterior, sin ninguna garantía.",
    linksHelp: "Las páginas del proyecto se abren en tu navegador.",
    links: {
      repository: "El proyecto en GitHub",
      releases: "Nuevas versiones",
      bugReport: "Informar de un problema",
      contributing: "Contribuir al proyecto",
      componentLicenses: "Licencias de los componentes",
    },
    openFailed: "Windows no ha podido abrir esta página.",
  },
  gameSettings: {
    title: (game) => `Ajustes de ${game}`,
    intro:
      "Las carpetas que lee la aplicación y donde copia las partidas guardadas de este juego. Cámbialas solo si tu instalación no está en la ubicación habitual.",
    leaveEmpty: (defaultValue) => `Déjalo vacío para usar el valor predeterminado: ${defaultValue}`,
    updates: "Actualización",
    autoUpdate: "Actualizar la crónica automáticamente",
    autoUpdateHelp:
      "El relato se escribe al abrir una crónica y al cerrar el juego. Si no, solo se escribe cuando pulsas «Actualizar». Las partidas guardadas se copian en ambos casos.",
    held: "Hay una importación o una limpieza de las copias en curso: espera a que termine.",
  },
  backups: {
    title: "Copias de las partidas guardadas",
    size: (size) => `Las copias de las partidas guardadas de este juego ocupan ${size}.`,
    none: "Ninguna copia por ahora: la primera se hace al abrir una crónica o al cerrar el juego.",
    help: "El relato se escribe a partir de estas copias. La limpieza busca las que ya no necesita y te pide tu acuerdo antes de retirarlas.",
    clean: "Limpiar las copias",
    checking: "Comprobando las copias… Puede tardar un minuto.",
    allNeeded: "Nada que retirar: el relato de este juego necesita todas sus copias.",
    nothing: "Nada que retirar: el relato necesita estas copias, o el juego aún conserva las partidas y se volverían a copiar.",
    unchecked:
      "No se retira nada: la aplicación no ha podido comprobar que el relato seguiría igual. El juego debe estar instalado y todas sus partidas guardadas deben poder leerse.",
    someUnchecked: "Las copias de otras partidas no se han podido comprobar: se quedan donde están.",
    confirmTitle: (game) => `¿Limpiar las copias de ${game}?`,
    summary: (n, size) =>
      `${count(n, `${n} archivo (${size}) que el relato no necesita irá`, `${n} archivos (${size}) que el relato no necesita irán`)} a la papelera. Los episodios, las misiones y los lugares siguen igual: la aplicación acaba de comprobarlo.`,
    lost: "Estas partidas guardadas ya no se podrán devolver al juego.",
    recycleBin: "El espacio solo se libera al vaciar la papelera de Windows.",
    changed: "Las copias han cambiado mientras tanto y no se ha retirado nada: esto es lo que se puede retirar ahora.",
    confirm: "Mover a la papelera",
    working: "Comprobando de nuevo y moviendo a la papelera…",
    done: (n, size) =>
      `${count(n, `${n} archivo (${size}) movido`, `${n} archivos (${size}) movidos`)} a la papelera. Vacíala para liberar el espacio.`,
  },
  transfer: {
    title: "Copia de los datos",
    help:
      "Exporta a un archivo las crónicas, notas y tareas de todas las partidas de este juego, para recuperarlas tras una reinstalación sin volver a redactarlo todo. Las partidas guardadas del juego no forman parte de él.",
    export: "Exportar los datos",
    import: "Importar datos",
    fileName: (game, date) => `${game} - datos de Game Chronicle ${date}`,
    exported: (path) => `Datos exportados: ${path}`,
    nothingToExport: "No hay datos que exportar para este juego.",
    emptyFile: "Este archivo no contiene ninguna partida.",
    importTitle: "Importar datos",
    addedList: (n) => count(n, "Partida añadida", `${n} partidas añadidas`),
    existingList: (n) => count(n, "Partida ya presente", `${n} partidas ya presentes`),
    modeLegend: "¿Qué hacer con las partidas ya presentes?",
    modes: { replace: "Reemplazar", merge: "Combinar", skip: "Omitir" },
    modeHelp: {
      replace: "Los datos del archivo ocupan el lugar de los datos actuales.",
      merge:
        "En cada episodio se conserva el texto más reciente y el otro pasa a sus versiones anteriores. Dos notas distintas se conservan ambas; las tareas se reúnen.",
      skip: "Se quedan como están; solo se importan las partidas nuevas.",
    },
    safetyNote:
      "Antes de reemplazar o combinar, la aplicación guarda una copia de seguridad de los datos actuales en su carpeta; conserva las 5 últimas.",
    confirm: "Importar",
    imported: (n, safetyCopy) =>
      `${count(n, "1 partida importada", `${n} partidas importadas`)}.${safetyCopy ? ` Copia de seguridad: ${safetyCopy}` : ""}`,
    noteMarker: "— Nota importada —",
  },
  error: (e) => {
    switch (e.code) {
      case "unreadableFile":
        return `Archivo ilegible: ${e.path} (${e.detail})`;
      case "noSaves":
        return `La partida ${e.characterId} no tiene partidas guardadas.`;
      case "emptyTodo":
        return "Una tarea no puede estar vacía.";
      case "claudeLaunch":
        return `No se pudo iniciar Claude Code: ${e.detail}`;
      case "claudeOutput":
        return `Claude Code no respondió correctamente (código ${e.exitCode}). ${e.detail}`;
      case "claudeError":
        return `Claude Code devolvió un error: ${e.detail}`;
      case "serviceNotSet":
        return "El servicio de escritura no está configurado: indica su dirección y su modelo en los ajustes.";
      case "serverUnreachable":
        return `No se puede acceder a ${e.server}: comprueba que el servidor está en marcha y que su dirección es correcta.`;
      case "serverRefused":
        if (e.cause === "key") return `${e.server} deniega el acceso: comprueba tu clave en los ajustes.`;
        if (e.cause === "unknownModel") return `${e.server} no conoce el modelo «${e.model}».`;
        if (e.cause === "limit") return `Tu cuenta de ${e.server} ha alcanzado su límite de uso o se ha quedado sin crédito.`;
        return `${e.server} ha rechazado la petición (código ${e.status}): ${e.detail}`;
      case "serverOutput":
        return `El modelo «${e.model}» (${e.server}) no ha respondido en el formato pedido: prueba con otro modelo.`;
      case "contextTooSmall":
        return `Este texto supera lo que el modelo puede leer: aumenta el tamaño del contexto en ${e.server} y en los ajustes, o elige otro modelo.`;
      case "updateCancelled":
        return "Actualización detenida; se restauró la crónica anterior.";
      case "invalidExport":
        return `Este archivo no es una exportación válida de Game Chronicle (${e.detail}).`;
      case "exportOtherGame":
        return `Este archivo contiene los datos de otro juego (${e.gameId}).`;
      case "newerExport":
        return `Este archivo viene de una versión más reciente de la aplicación (formato ${e.version}): actualiza la aplicación para importarlo.`;
    }
  },
};

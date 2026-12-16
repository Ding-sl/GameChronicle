import type { Messages } from "./fr";
import { plural } from "./plural";

/** Russian forms: one (1, 21…), few (2–4, 22–24…), many (5–20, 25…). */
const count = (n: number, one: string, few: string, many: string) =>
  plural("ru", n, { one, few, many, other: few });
const files = (n: number) => count(n, `скопирован ${n} файл`, `скопировано ${n} файла`, `скопировано ${n} файлов`);
const pad = (m: number) => String(m).padStart(2, "0");

export const ru: Messages = {
  app: {
    loading: "Загрузка…",
    navigation: "Навигация",
    games: "Игры",
    settings: "Настройки",
  },
  tray: {
    open: "Открыть",
    quit: "Выйти",
  },
  quit: {
    title: "Выйти из Game Chronicle?",
    text: "Сейчас обновляется хроника. Выход остановит обновление и вернёт хронику в прежний вид.",
    keep: "Продолжить обновление",
    confirm: "Остановить и выйти",
    stopping: "Обновление останавливается перед выходом…",
    afterImport: "Импорт завершается перед выходом…",
  },
  background: {
    about: (game, text) => `${game}: ${text}`,
    nothing: (game) => (game ? `${game}: нет начатой хроники для обновления.` : "Ни у одной включённой игры пока нет сохранений."),
    wait: (game) => `Хроника игры ${game} обновляется; она появится, когда обновление закончится.`,
  },
  notices: {
    title: (game, party) => `${game} — ${party}`,
    started: "Хроника обновляется…",
    done: (written) =>
      count(written, `Написан ${written} эпизод`, `Написано ${written} эпизода`, `Написано ${written} эпизодов`),
    statusDone: "«Статус» переписан",
    upToDate: "Хроника уже актуальна",
    postponed: "Рассказ будет написан, когда ты закроешь игру",
    failed: (reason) => `Обновление не удалось: ${reason}`,
    testBody: "Уведомления Game Chronicle отображаются нормально.",
  },
  common: {
    save: "Сохранить",
    cancel: "Отмена",
    close: "Закрыть",
    readingSaves: "Чтение сохранений…",
    duration: (h, m) => (h > 0 ? `${h} ч ${pad(m)} мин` : `${m} мин`),
    elapsed: (m, s) => (m > 0 ? `${m} мин ${pad(s)} с` : `${s} с`),
  },
  games: {
    title: "Ваши игры",
    welcome:
      "Добро пожаловать! Включите игры, в которые вы играете: приложение прочитает их сохранения и расскажет о ваших прохождениях.",
    enabled: (n) => `Включённые (${n})`,
    noneEnabled: "Пока не включено ни одной игры.",
    available: (n) => `Доступные (${n})`,
    availableHelp:
      "Игры, которые приложение умеет читать. Отключённая игра исчезает отсюда, но её хроники, заметки и задачи сохраняются.",
    noneAvailable: "Все поддерживаемые игры включены.",
    enable: "Включить",
    enableAria: (game) => `Включить ${game}`,
    disable: "Отключить",
    disableAria: (game) => `Отключить ${game}`,
    enabledAnnounce: (game) => `${game}: игра включена.`,
    disabledAnnounce: (game) => `${game}: игра отключена, данные сохранены.`,
    isNew: "Новая",
    notFound: "Не найдена на этом ПК",
    scanning: "Поиск установленных игр…",
    unsupported: (n) => `Неподдерживаемые (${n})`,
    /** Before the scan has counted them. */
    unsupportedTab: "Неподдерживаемые",
    tabsLabel: "Категории игр",
    unsupportedHelp: "Игры, установленные на этом ПК, которые приложение пока не умеет читать.",
    noneUnsupported: "Других игр на этом ПК не найдено.",
    delete: "Удалить",
    deleteAria: (game) => `Удалить ${game}`,
    settingsAria: (game) => `Настройки игры ${game}`,
    deletedAnnounce: (game) => `${game}: игра удалена, данные в корзине.`,
    hide: "Скрыть",
    hideAria: (game) => `Скрыть ${game}`,
    hiddenAnnounce: (game) => `${game}: скрыто.`,
    show: "Показать снова",
    showAria: (game) => `Снова показать ${game}`,
    shownAnnounce: (game) => `${game}: снова показано.`,
    restore: "Вернуть",
    restoreAria: (game) => `Вернуть ${game}`,
    restoredAnnounce: (game) => `${game}: игра снова среди доступных.`,
    removed: (n) => `Удалённые (${n})`,
    removedHelp:
      "Удалённые игры и скрытые неподдерживаемые игры. «Вернуть» снова делает игру доступной, без её прежних данных.",
    removedKind: "удалена",
    hiddenKind: "скрыта",
    openFolder: "Открыть в проводнике",
    openFolderAria: (game: string) => `Открыть в проводнике папку ${game}`,
    openFolderFailed: (game: string) => `Не удалось открыть папку ${game}.`,
    sortLabel: "Сортировка",
    sorts: { name: "Название (А → Я)", "name-desc": "Название (Я → А)", recent: "Последняя игра" },
    allGames: "Все игры",
    sidebarLabel: "Список игр",
    filterLabel: "Фильтр игр",
    filterCount: (n: number) => count(n, `${n} игра`, `${n} игры`, `${n} игр`),
    noMatch: "Ни одна игра не подходит.",
    parties: "Прохождения",
    details: "Подробности",
    detailLauncher: "Лаунчер",
    detailFolder: "Папка",
    detailParties: "Прохождения",
    detailEpisodes: "Написано эпизодов",
    detailLastSession: "Последний сеанс",
    sources: {
      steam: "Steam",
      epic: "Epic Games",
      gog: "GOG",
      xbox: "Xbox",
      windows: "Распознано Windows",
      installer: "Нет, собственный установщик игры",
      manual: "Добавлено вручную",
    },
    addGame: "Добавить игру",
    addGameHint: "Выбрать её папку на этом ПК",
    addFolder: (folder) => `Папка: ${folder}`,
    addName: "Название игры",
    addConfirm: "Добавить",
    addNameMissing: "Укажите название игры.",
    addedAnnounce: (game) => `${game}: добавлено.`,
    addedSupported: (game) =>
      `${game}: добавлено. В этой папке поддерживаемая игра, она среди включённых или доступных игр.`,
    forget: "Убрать из списка",
    forgetAria: (game) => `Убрать ${game} из списка`,
    forgottenAnnounce: (game) => `${game}: убрано из списка; на диске ничего не изменено.`,
    request: "Попросить поддержку",
    requestAria: (game) => `Попросить поддержку игры ${game}`,
  },
  requestGame: {
    title: (game) => `Попросить поддержку игры ${game}?`,
    text:
      "В браузере откроется GitHub: он получит название игры и магазина. Там нужна учётная запись; ничего не публикуется, пока ты не отправишь форму, а после этого запрос увидят все.",
    searchFirst: "Сначала проверь, не просил ли уже кто-нибудь об этой игре.",
    search: "Найти похожий запрос",
    openForm: "Открыть форму",
  },
  deleteGame: {
    title: (game) => `Удалить ${game}?`,
    computing: "Подсчёт того, что будет удалено…",
    summary: (characters, notes, tasks) =>
      `В корзину отправятся: хроники прохождений (${characters}), заметки (${notes}) и задачи (${tasks}), а также резервные копии импорта и кэши этой игры.`,
    noData: "У этой игры нет данных в приложении: она будет только убрана с главного экрана.",
    afterwards:
      "Игра попадёт в «Удалённые»; «Вернуть» снова сделает её доступной, но без этих данных. Всё можно восстановить из корзины Windows.",
    withBackups: (size) => `Удалить также копии сохранений (${size})`,
    withBackupsHelp:
      "Это единственные копии, по которым можно заново составить всё, если сохранения игры пропали.",
    exportFirst: "Сначала экспортировать",
    confirm: "Удалить",
    working: "Удаление…",
  },
  characters: {
    gameSettings: "Настройки игры",
    noSaves:
      "Сохранения не найдены. Если сохранения этой игры лежат в другом месте, укажи их папку в настройках игры.",
    levelAndPlace: (level, place) =>
      [level !== undefined && `Уровень ${level}`, place].filter(Boolean).join(" · "),
    lastPlayed: (date, saves) =>
      `Последняя игра: ${date} · ${count(saves, `${saves} сохранение`, `${saves} сохранения`, `${saves} сохранений`)}`,
    isDefault: "прохождение по умолчанию",
    showProvisional: (n) =>
      count(
        n,
        `Показать ${n} безымянное прохождение (пробное)`,
        `Показать ${n} безымянных прохождения (пробные)`,
        `Показать ${n} безымянных прохождений (пробные)`,
      ),
    hideProvisional: (n) =>
      count(
        n,
        `Скрыть ${n} безымянное прохождение (пробное)`,
        `Скрыть ${n} безымянных прохождения (пробные)`,
        `Скрыть ${n} безымянных прохождений (пробные)`,
      ),
  },
  chronicle: {
    progressBackup: "Резервное копирование новых сохранений…",
    progressEpisode: (n, total) => `Пишется эпизод ${n} из ${total}…`,
    progressChapter: (n) => `Пишется краткое содержание главы ${n}…`,
    progressStatus: "Пишется «Статус»…",
    progressDone: (written, copied, elapsed) =>
      `${count(written, `Написан ${written} эпизод`, `Написано ${written} эпизода`, `Написано ${written} эпизодов`)} за ${elapsed} · ${files(copied)}`,
    progressStatusDone: (copied, elapsed) => `«Статус» переписан за ${elapsed} · ${files(copied)}`,
    progressUpToDate: (copied) => `Хроника актуальна · ${files(copied)}`,
    progressPostponed: (copied) => `Рассказ будет написан, когда ты закроешь игру · ${files(copied)}`,
    stopping: "Остановка…",
    stoppingShort: "Остановка…",
    stop: "Стоп",
    characterMeta: (level, place, date) =>
      [level !== undefined && `Уровень ${level}`, place, `последняя игра: ${date}`].filter(Boolean).join(" · "),
    confirm: "Подтвердить",
    update: "Обновить",
    regenerate: "Переписать всё",
    export: "Экспорт",
    exportAria: "Экспортировать хронику в Markdown",
    exported: (path) => `Хроника экспортирована: ${path}`,
    toWrite: (n) =>
      count(
        n,
        `Осталось написать ${n} эпизод: «Обновить» его напишет.`,
        `Осталось написать ${n} эпизода: «Обновить» их напишет.`,
        `Осталось написать ${n} эпизодов: «Обновить» их напишет.`,
      ),
    gameRunning: (game) => `Игра ${game} запущена: хроника обновится, когда ты её закроешь.`,
    waitingOther: (game) => `Это обновление ждёт, пока закончится обновление ${game}.`,
    unreadable:
      "Часть того, что хранится в твоих сохранениях, не удалось прочитать. Затронутые эпизоды останутся без изменений, пока чтение не удастся.",
    regenerateWarning: "Все эпизоды будут переписаны. Твои заметки никогда не изменяются.",
    regenerateTitle: "Переписать всё?",
    regenerateCount: (n, service, canCost) => `Будет написано с помощью ${service}: ${count(n, `${n} текст`, `${n} текста`, `${n} текстов`)}.${canCost ? " Этот сервис может быть платным." : ""}`,
    writingTitle: "Идёт написание",
    writingHelp: "Хроника появится по завершении. «Стоп» прерывает всё и восстанавливает прежние эпизоды.",
    whereNow: "Статус",
    notWritten: "Ещё не написано.",
    addThread: "Добавить в задачи",
    addThreadAria: (text) => `Добавить в задачи: ${text}`,
    threadAdded: "в твоих задачах",
    threadAddedAria: (text) => `Уже в твоих задачах: ${text}`,
    episodes: "Эпизоды",
    episodesOrder: "(от новых к старым)",
    noSessions: "Для этого прохождения не найдено ни одной игровой сессии.",
    orphanNotes: "Заметки без эпизода",
    orphanNotesHelp: "Эти заметки относились к эпизодам, которые с тех пор были разбиты иначе.",
    untitledInline: "ещё не написан",
    lastWritten: (date: string) => `Последняя запись: ${date}`,
  },
  chapters: {
    number: (n) => `Глава ${n}`,
    titled: (n, title) => `Глава ${n}: ${title}`,
    range: (first, last) => (first === last ? `эпизод ${first}` : `эпизоды ${first}–${last}`),
    current: "текущая",
    pending: "краткое содержание появится при следующем обновлении",
  },
  exportFile: {
    title: (name, game) => `${name} — хроника (${game})`,
    exportedOn: (date) => `Экспортировано ${date}`,
    note: "Твоя заметка:",
  },
  episode: {
    number: (n) => `Эпизод ${n}`,
    untitled: "Ещё не написан",
    outdated: "нужно обновить",
    writtenAt: (date: string) => `Написано ${date}`,
    playtime: (duration) => `${duration} игры`,
    levels: (start, end) => (start === end ? `уровень ${end}` : `уровень ${start} → ${end}`),
    placesForScreenReader: (places) => `места: ${places.join(", затем ")}`,
    noteLabel: (n) => `Твоя заметка к эпизоду ${n} (учитывается при следующем обновлении)`,
    tasks: "Задачи",
    newTask: (n) => `Новая задача к эпизоду ${n}`,
    add: "Добавить",
    addTaskSubmitAria: (n) => `Добавить задачу к эпизоду ${n}`,
    cancelTaskAria: (n) => `Отменить новую задачу к эпизоду ${n}`,
    addNote: "Добавить заметку",
    addNoteAria: (n) => `Добавить заметку к эпизоду ${n}`,
    addTask: "Добавить задачу",
    addTaskAria: (n) => `Добавить задачу к эпизоду ${n}`,
  },
  quests: {
    title: "Текущие задания",
    titleCount: (n) => `Текущие задания (${n})`,
    none: "Нет текущих заданий.",
    objectives: "Текущие цели",
    noObjective: "Целей пока не показано.",
    since: "В журнале с",
    lastChange: "Последнее продвижение",
  },
  search: {
    label: "Поиск по хронике",
    help: "Названия, тексты, места, заметки и краткие содержания глав; регистр и диакритические знаки не важны. Сочетание клавиш: Ctrl + F.",
    clear: "Очистить",
    resultsTitle: "Результаты поиска",
    count: (n) => count(n, `${n} результат`, `${n} результата`, `${n} результатов`),
    none: (query) => `По запросу «${query}» ничего не найдено.`,
  },
  toc: {
    title: "Содержание",
    empty: "Эпизодов пока нет.",
  },
  versions: {
    open: (n) => `Прежние версии (${n})`,
    label: "Прежние версии",
    openAria: (episode, n) => `Прежние версии эпизода ${episode} (${n})`,
    title: (episode) => `Прежние версии эпизода ${episode}`,
    help:
      "Восстановленная версия заменяет текущий текст, который попадает в этот список. Она сохраняется, пока эпизод не изменится (новое сохранение, изменённая заметка) или до «Переписать всё».",
    writtenAt: (date, model) => (model ? `Написана ${date}, модель ${model}` : `Написана ${date}`),
    restore: "Вернуть эту версию",
    restoreAria: (date) => `Вернуть версию, написанную ${date}`,
    restored: (episode) => `Прежняя версия эпизода ${episode} восстановлена`,
  },
  todos: {
    title: "Сделать",
    titleCount: (n) => `Сделать (${n})`,
    none: "Открытых задач нет.",
    newTask: "Новая задача",
    add: "Добавить",
    addAria: "Добавить задачу",
    done: (n) => `Выполненные (${n})`,
    linkedEpisode: "Связанный эпизод",
    noEpisode: "Без эпизода",
    episodeOption: (n, title) => `Эпизод ${n}: ${title}`,
    episodeMissing: "Эпизод не найден",
    episodeLink: (n) => `Эпизод ${n}`,
    episodeLinkAria: (n) => `Перейти к эпизоду ${n}`,
    episodeMissingInline: "эпизод не найден",
    editLabel: "Изменить задачу",
    saveAria: "Сохранить задачу",
    cancelEditAria: "Отменить изменение",
    deleteQuestion: "Удалить эту задачу?",
    delete: "Удалить",
    confirmDeleteAria: (text) => `Подтвердить удаление задачи: ${text}`,
    keep: "Оставить",
    keepAria: (text) => `Оставить задачу: ${text}`,
    edit: "Изменить",
    editAria: (text) => `Изменить задачу: ${text}`,
    deleteAria: (text) => `Удалить задачу: ${text}`,
    announceAdded: (text) => `Задача добавлена: ${text}`,
    announceDone: (text) => `Задача выполнена: ${text}`,
    announceReopened: (text) => `Задача снова открыта: ${text}`,
    announceEdited: (text) => `Задача изменена: ${text}`,
    announceRemoved: (text) => `Задача удалена: ${text}`,
  },
  settings: {
    title: "Настройки",
    languages: "Языки",
    uiLanguage: "Язык интерфейса",
    writingLanguage: "Язык повествования",
    writingLanguageHelp:
      "Язык, на котором пишутся эпизоды и «Статус». Смена языка не переписывает готовые эпизоды: для этого используй «Переписать всё».",
    appearance: "Оформление",
    theme: "Тема",
    themes: { system: "Как в Windows", light: "Светлая", dark: "Тёмная" },
    palette: "Цвета",
    palettes: { gold: "Золото", frost: "Иней", forest: "Лес", blood: "Кровь и пепел" },
    textSize: "Размер текста",
    textSizeHelp: "Вся страница меняет размер вместе с текстом. Масштаб (Ctrl + и Ctrl −) по-прежнему работает поверх этого.",
    textSizes: { 50: "Очень мелкий", 75: "Мелкий", 100: "Обычный", 115: "Крупный", 130: "Очень крупный", 150: "Огромный" },
    tileStyle: "Миниатюры игр",
    tileStyleHelp:
      "Изображение каждой игры в разделе «Игры» из кэша её лаунчера; если его нет — значок игры или её инициалы.",
    tileStyles: { banner: "Широкий баннер", table: "Таблица" },
    iconSize: "Размер значков",
    iconSizeHelp: "В таблице и в списке игр, рядом с названием.",
    iconSizeValue: (px: number) => `${px} px`,
    model: "Модель Claude",
    modelHelp: "Используется, когда пишет Claude.",
    modelSonnet: "Баланс качества и скорости (рекомендуется).",
    modelOpus: "Более тонкие рассказы, но пишет медленнее и дороже.",
    modelHaiku: "Очень быстрая, но чаще путает персонажей и факты.",
    modelOther: "Другая",
    modelOtherHelp: "Псевдоним или полный идентификатор, например claude-opus-5-5.",
    modelId: "Идентификатор модели",
    modelRequired: "Укажи модель.",
    quickAccess: "Быстрый доступ",
    window: "Окно",
    closeToTray: "Крестик скрывает приложение в область уведомлений",
    closeToTrayHelp:
      "Вместо выхода крестик убирает Game Chronicle к часам; оно продолжает следить за играми, когда ты их закрываешь. Щелчок по значку снова открывает окно, а его меню позволяет обновить хронику или выйти. В Windows 11 значок может оказаться в «Показать скрытые значки» — стрелке рядом с часами.",
    notifications: "Уведомления Windows",
    notificationsHelp:
      "Они появляются, когда окна Game Chronicle не видно: оно скрыто, свёрнуто или находится за другим окном. Щелчок по уведомлению открывает его хронику.",
    noticeKinds: {
      started: "Начало обновления и его ход",
      done: "Хроника обновлена",
      failed: "Обновление не удалось",
    },
    noticeTest: "Отправить пробное уведомление",
    noticeNotSent: "Windows не приняла пробное уведомление.",
    noticeSent: "Уведомление отправлено. Если оно не появилось, проверь параметры уведомлений Windows.",
    noticeStates: {
      disabledForApp: "Windows блокирует уведомления Game Chronicle: включи их в параметрах уведомлений.",
      disabledForUser: "Уведомления отключены в Windows для всех приложений.",
      disabledByPolicy: "Администратор отключил уведомления на этом ПК.",
      unavailable: "Windows показывает уведомления только установленного приложения, запущенного с его ярлыка.",
    },
    windowsNotifications: "Параметры уведомлений Windows",
    searchLabel: "Поиск по настройкам",
    searchHelp: "Слова, начинающиеся с введённого, в названиях, пояснениях и вариантах настроек; регистр и диакритические знаки не важны. Сочетание клавиш: Ctrl + F.",
    searchNone: (query) => `По запросу «${query}» настроек не найдено.`,
  },
  service: {
    title: "Сервис, который пишет рассказы",
    help:
      "Он пишет эпизоды. Смена сервиса не переписывает готовые эпизоды: для этого используй «Переписать всё».",
    label: "Сервис",
    names: {
      claude: "Claude (через Claude Code)",
      lmstudio: "LM Studio (локальная модель)",
      ollama: "Ollama (локальная модель)",
      openai: "OpenAI (онлайн)",
      mistral: "Mistral (онлайн)",
      openrouter: "OpenRouter (онлайн)",
      custom: "Другой сервер",
    },
    url: "Адрес сервера",
    urlHelp: "Адрес его API в формате OpenAI, обычно заканчивается на /v1.",
    urlInvalid: "Укажи верный адрес сервера, например http://localhost:1234/v1.",
    unencrypted:
      "Соединение не зашифровано: всё, что отправляется, включая ключ доступа, можно прочитать по пути.",
    key: "Ключ доступа",
    keyHelp:
      "Хранится в диспетчере учётных данных Windows и отправляется только на этот сервер. Локальному серверу он почти никогда не нужен.",
    keySaved: "Для этого сервера сохранён ключ.",
    keyNone: "Для этого сервера ключ не сохранён.",
    saveKey: "Сохранить ключ",
    removeKey: "Удалить ключ",
    keyFailed: "Не удалось сохранить ключ.",
    model: "Модель",
    findModels: "Найти модели",
    findingModels: "Поиск моделей…",
    modelsFound: (n) => count(n, `Найдена ${n} модель.`, `Найдено ${n} модели.`, `Найдено ${n} моделей.`),
    chooseModel: "Выбери модель",
    otherModel: "Другая…",
    context: "Размер контекста в токенах",
    contextHelp:
      "Сколько модель может прочитать и написать за один раз. Укажи размер, заданный на сервере: если он слишком велик, часть рассказа пропадёт без предупреждения; если слишком мал, длинные сессии пересказываются в несколько приёмов.",
    contextFromServer: "Значение сообщил сервер.",
    contextInvalid: (min) => `Укажи размер контекста не меньше ${min} токенов.`,
    confirmTitle: "Отправлять твои прохождения этому сервису?",
    confirmText: (server) => `Чтобы писать рассказы, диалоги, прогресс и заметки твоих прохождений будут отправляться на ${server}.`,
    confirm: "Согласиться и сохранить",
  },
  setup: {
    title: "Кто будет писать твои рассказы?",
    intro: "Рассказы пишет искусственный интеллект. Выбери какой; его можно сменить в настройках.",
    claudeTitle: "Claude",
    claudeText:
      "Рекомендуется, нужна подписка Claude. Claude Code не найден на этом ПК: установи его и войди в свой аккаунт. Ему отправляются диалоги твоих прохождений.",
    claude: "Выбрать Claude",
    localTitle: "Модель на этом ПК",
    localText:
      "Бесплатно, и ничто не покидает твой ПК. Нужна программа вроде LM Studio или Ollama и достаточно мощная видеокарта. Качество рассказов зависит от модели.",
    local: "Выбрать локальную модель",
    onlineTitle: "Онлайн-сервис",
    onlineText:
      "OpenAI, Mistral, OpenRouter или другой, с твоим собственным ключом доступа, часто платным. Ему отправляются диалоги твоих прохождений.",
    online: "Выбрать онлайн-сервис",
    later: "Позже",
  },
  diagnostics: {
    title: "Диагностика",
    intro:
      "Проверяет, отвечает ли сервис, который пишет рассказы, читаются ли файлы приложения и правильно ли понято последнее прохождение каждой включённой игры. Ничего не изменяется; сервис получает только короткое пробное сообщение.",
    settingsHelp:
      "Что-то не так? Проверь, отвечает ли сервис, который пишет рассказы, и читает ли приложение свои файлы и твои игры.",
    open: "Открыть диагностику",
    run: "Начать диагностику",
    runAgain: "Повторить диагностику",
    busy: "Идёт обновление: дождись его окончания.",
    checking: (what) => `Идёт проверка: ${what}…`,
    done: (problems, warnings) =>
      problems + warnings === 0
        ? "Диагностика завершена: всё в порядке."
        : `Диагностика завершена: ${count(problems, `${problems} проблема`, `${problems} проблемы`, `${problems} проблем`)}, ${count(warnings, `${warnings} замечание`, `${warnings} замечания`, `${warnings} замечаний`)}.`,
    copyReport: "Скопировать отчёт",
    reportHelp: "Отчёт — технический текст на английском, без названий твоих прохождений и личной папки.",
    reportCopied: "Отчёт скопирован.",
    copyCommand: "Скопировать команду",
    commandCopied: "Команда скопирована: вставь её в терминал.",
    copyFailed: "Скопировать не удалось.",
    testConnection: "Проверить соединение",
    testing: "Проверка соединения…",
    chooseModel: "Выбрать модель",
    setUpService: "Настроить сервис",
    details: "Технические подробности",
    app: "Приложение",
    statuses: { ok: "Всё в порядке", warning: "Обрати внимание", problem: "Проблема" },
    checks: {
      claudeInstalled: (version) => `Claude Code установлен (версия ${version}).`,
      claudeMissing: "Claude Code не запускается: вероятно, он не установлен на этом компьютере.",
      claudeAnswers: (model, elapsed) =>
        `Claude отвечает с моделью «${model}» (за ${elapsed}): соединение и учётная запись работают.`,
      claudeNoAnswer: (seconds) =>
        `Claude не ответил за ${count(seconds, `${seconds} секунду`, `${seconds} секунды`, `${seconds} секунд`)}: проверь подключение к интернету.`,
      claudeFailed: "Claude не смог ответить на пробное сообщение.",
      claudeCauses: {
        signedOut: "Claude Code не подключён ни к одной учётной записи: выполни команду «claude auth login» в терминале.",
        offline: "Claude недоступен: проверь подключение к интернету и брандмауэр.",
        unknownModel: (model) => `Модель «${model}» не существует или недоступна твоей учётной записи.`,
        limit: "Достигнут предел использования твоей учётной записи Claude: попробуй позже.",
      },
      serverAnswers: (server, model, elapsed) => `${server} отвечает, модель «${model}» (за ${elapsed}).`,
      serverNoAnswer: (server, seconds) => `${server} не отвечает уже ${seconds} секунд. Локальная модель может долго загружаться: попробуй ещё раз.`,
      appFiles: (n) =>
        `Настройки читаются, как и хроники, заметки и задачи ${count(n, `${n} прохождения`, `${n} прохождений`, `${n} прохождений`)}.`,
      appFileUnreadable: (path) => `Файл не читается: ${path}`,
      folderFound: (label, path) => `${label}: ${path}`,
      folderMissing: (label, path) => `${label}: не найдено по адресу ${path}`,
      folderNotDetected: (label) => `${label}: автоматический поиск ничего не нашёл.`,
      backupLatest: (date) => `Резервные копии: самое новое скопированное сохранение — ${date}.`,
      backupNone: "Резервные копии: пока нет. Первая создаётся при открытии хроники.",
      noPartie: "Сохранения не найдены.",
      partieRead: (name, saves, episodes) =>
        `Прочитано последнее прохождение: ${name} (${count(saves, `${saves} сохранение`, `${saves} сохранения`, `${saves} сохранений`)}, ${count(episodes, `${episodes} эпизод`, `${episodes} эпизода`, `${episodes} эпизодов`)}).`,
      partieUnreadable: (error) => `Последнее прохождение не читается: ${error}`,
      checkFailed: (error) => `Проверить не удалось: ${error}`,
      areas: {
        saves: "Часть сохранений не читается: в рассказе их не будет.",
        dialogue: "Часть диалогов не читается: в рассказе их не будет.",
        names: "Не удалось найти имена некоторых персонажей или названия мест.",
        quests: "Часть заданий не читается: в рассказе их не будет.",
        progress: "Прогресс в игре читается не полностью: рассказ может что-то упустить.",
        texts: "Часть текстов игры не читается: рассказ будет менее точным.",
        cache: "Повреждён временный файл: приложение восстановит его само.",
      },
    },
  },
  about: {
    title: "О приложении",
    version: (version) => `Game Chronicle, версия ${version}`,
    license: "Свободная программа под лицензией GNU GPL версии 3 или более поздней, без каких-либо гарантий.",
    linksHelp: "Страницы проекта открываются в браузере.",
    links: {
      repository: "Проект на GitHub",
      releases: "Новые версии",
      bugReport: "Сообщить о проблеме",
      contributing: "Помочь проекту",
      componentLicenses: "Лицензии компонентов",
    },
    openFailed: "Windows не удалось открыть эту страницу.",
  },
  gameSettings: {
    title: (game) => `Настройки: ${game}`,
    intro:
      "Папки, которые читает приложение и куда оно копирует сохранения этой игры. Меняй их, только если игра установлена не в обычном месте.",
    leaveEmpty: (defaultValue) => `Оставь пустым, чтобы использовать значение по умолчанию: ${defaultValue}`,
    updates: "Обновление",
    autoUpdate: "Обновлять хронику автоматически",
    autoUpdateHelp:
      "Рассказ пишется при открытии хроники и при закрытии игры. Иначе он пишется, только когда ты нажимаешь «Обновить». Сохранения копируются в обоих случаях.",
  },
  transfer: {
    title: "Резервная копия данных",
    help:
      "Сохраняет в файл хроники, заметки и задачи всех прохождений этой игры, чтобы вернуть их после переустановки, не составляя всё заново. Сохранения самой игры в него не входят.",
    export: "Экспортировать данные",
    import: "Импортировать данные",
    fileName: (game, date) => `${game} - данные Game Chronicle ${date}`,
    exported: (path) => `Данные экспортированы: ${path}`,
    nothingToExport: "Для этой игры нет данных для экспорта.",
    emptyFile: "В этом файле нет ни одного прохождения.",
    importTitle: "Импорт данных",
    addedList: (n) =>
      count(n, `Будет добавлено ${n} прохождение`, `Будут добавлены ${n} прохождения`, `Будет добавлено ${n} прохождений`),
    existingList: (n) => count(n, `Уже есть ${n} прохождение`, `Уже есть ${n} прохождения`, `Уже есть ${n} прохождений`),
    modeLegend: "Что сделать с прохождениями, которые уже есть?",
    modes: { replace: "Заменить", merge: "Объединить", skip: "Пропустить" },
    modeHelp: {
      replace: "Данные из файла заменяют текущие.",
      merge:
        "Для каждого эпизода сохраняется самый новый текст, а другой уходит в его прежние версии. Две разные заметки сохраняются обе; задачи объединяются.",
      skip: "Они остаются как есть; импортируются только новые прохождения.",
    },
    safetyNote:
      "Перед заменой или объединением приложение сохраняет резервную копию текущих данных в своей папке; хранятся 5 последних.",
    confirm: "Импортировать",
    imported: (n, safetyCopy) =>
      `${count(n, `Импортировано ${n} прохождение`, `Импортировано ${n} прохождения`, `Импортировано ${n} прохождений`)}.${safetyCopy ? ` Резервная копия: ${safetyCopy}` : ""}`,
    noteMarker: "— Импортированная заметка —",
  },
  error: (e) => {
    switch (e.code) {
      case "unreadableFile":
        return `Не удаётся прочитать файл: ${e.path} (${e.detail})`;
      case "noSaves":
        return `Нет сохранений для прохождения ${e.characterId}.`;
      case "emptyTodo":
        return "Задача не может быть пустой.";
      case "claudeLaunch":
        return `Не удалось запустить Claude Code: ${e.detail}`;
      case "claudeOutput":
        return `Claude Code ответил некорректно (код ${e.exitCode}). ${e.detail}`;
      case "claudeError":
        return `Claude Code вернул ошибку: ${e.detail}`;
      case "serviceNotSet":
        return "Сервис, который пишет рассказы, не настроен: укажи его адрес и модель в настройках.";
      case "serverUnreachable":
        return `Нет связи с ${e.server}: проверь, запущен ли сервер и верен ли его адрес.`;
      case "serverRefused":
        if (e.cause === "key") return `${e.server} отказывает в доступе: проверь ключ в настройках.`;
        if (e.cause === "unknownModel") return `${e.server} не знает модель «${e.model}».`;
        if (e.cause === "limit") return `В твоём аккаунте ${e.server} исчерпан лимит использования или закончились средства.`;
        return `${e.server} отклоняет запрос (код ${e.status}): ${e.detail}`;
      case "serverOutput":
        return `Модель «${e.model}» (${e.server}) ответила не в том формате: попробуй другую модель.`;
      case "contextTooSmall":
        return `Модель не может прочитать такой длинный текст: увеличь размер контекста в ${e.server} и в настройках или выбери другую модель.`;
      case "updateCancelled":
        return "Обновление остановлено; прежняя хроника восстановлена.";
      case "invalidExport":
        return `Этот файл не является корректным экспортом Game Chronicle (${e.detail}).`;
      case "exportOtherGame":
        return `В этом файле данные другой игры (${e.gameId}).`;
      case "newerExport":
        return `Этот файл создан более новой версией приложения (формат ${e.version}): обновите приложение, чтобы импортировать его.`;
    }
  },
};

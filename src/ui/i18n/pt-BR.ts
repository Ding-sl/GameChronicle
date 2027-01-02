import type { Messages } from "./fr";
import { plural } from "./plural";

const count = (n: number, one: string, other: string) => plural("pt-BR", n, { one, other });
const files = (n: number) => count(n, `${n} arquivo copiado`, `${n} arquivos copiados`);
const pad = (m: number) => String(m).padStart(2, "0");

export const ptBR: Messages = {
  app: {
    loading: "Carregando…",
    navigation: "Navegação",
    games: "Jogos",
    settings: "Configurações",
  },
  tray: {
    open: "Abrir",
    quit: "Sair",
  },
  quit: {
    title: "Sair do Game Chronicle?",
    text: "Uma crônica está sendo atualizada. Sair interrompe a atualização e deixa a crônica como estava.",
    keep: "Continuar atualizando",
    confirm: "Interromper e sair",
    stopping: "Interrompendo a atualização antes de sair…",
    afterImport: "Concluindo a importação antes de sair…",
    afterCleanUp: "Concluindo a limpeza das cópias antes de sair…",
  },
  background: {
    about: (game, text) => `${game}: ${text}`,
    nothing: (game) =>
      game ? `${game}: nenhuma crônica iniciada para atualizar.` : "Nenhum jogo ativado tem jogos salvos ainda.",
    wait: (game) => `A crônica de ${game} está sendo atualizada; ela aparecerá ao terminar.`,
  },
  notices: {
    title: (game, party) => `${game} — ${party}`,
    started: "Atualizando a crônica…",
    done: (written) => count(written, "1 episódio escrito", `${written} episódios escritos`),
    statusDone: "“Status” reescrito",
    upToDate: "A crônica já está em dia",
    postponed: "O relato será escrito quando você fechar o jogo",
    failed: (reason) => `A atualização falhou: ${reason}`,
    testBody: "As notificações do Game Chronicle aparecem normalmente.",
  },
  common: {
    save: "Salvar",
    cancel: "Cancelar",
    close: "Fechar",
    readingSaves: "Lendo os jogos salvos…",
    duration: (h, m) => (h > 0 ? `${h} h ${pad(m)} min` : `${m} min`),
    elapsed: (m, s) => (m > 0 ? `${m} min ${pad(s)} s` : `${s} s`),
  },
  games: {
    title: "Seus jogos",
    welcome: "Boas-vindas! Ative os jogos que você joga: o aplicativo vai ler os jogos salvos para contar suas aventuras.",
    enabled: (n) => `Ativados (${n})`,
    noneEnabled: "Nenhum jogo ativado por enquanto.",
    available: (n) => `Disponíveis (${n})`,
    availableHelp:
      "Jogos que o aplicativo sabe ler. Um jogo desativado some daqui, mas mantém suas crônicas, notas e tarefas.",
    noneAvailable: "Todos os jogos compatíveis estão ativados.",
    enable: "Ativar",
    enableAria: (game) => `Ativar ${game}`,
    disable: "Desativar",
    disableAria: (game) => `Desativar ${game}`,
    enabledAnnounce: (game) => `${game} ativado.`,
    disabledAnnounce: (game) => `${game} desativado; seus dados foram mantidos.`,
    isNew: "Novo",
    notFound: "Não encontrado neste PC",
    scanning: "Procurando jogos instalados…",
    unsupported: (n) => `Não compatíveis (${n})`,
    /** Before the scan has counted them. */
    unsupportedTab: "Não compatíveis",
    tabsLabel: "Categorias de jogos",
    unsupportedHelp: "Jogos instalados neste PC que o aplicativo ainda não sabe ler.",
    noneUnsupported: "Nenhum outro jogo encontrado neste PC.",
    delete: "Excluir",
    deleteAria: (game) => `Excluir ${game}`,
    settingsAria: (game) => `Configurações do jogo ${game}`,
    deletedAnnounce: (game) => `${game} excluído; os dados estão na lixeira.`,
    hide: "Ocultar",
    hideAria: (game) => `Ocultar ${game}`,
    hiddenAnnounce: (game) => `${game} ocultado.`,
    show: "Mostrar de novo",
    showAria: (game) => `Mostrar ${game} de novo`,
    shownAnnounce: (game) => `${game} voltou a aparecer.`,
    restore: "Recolocar",
    restoreAria: (game) => `Recolocar ${game}`,
    restoredAnnounce: (game) => `${game} voltou para os jogos disponíveis.`,
    removed: (n) => `Removidos (${n})`,
    removedHelp:
      "Os jogos excluídos e os jogos não compatíveis ocultos. \"Recolocar\" torna um jogo disponível de novo, sem os dados antigos.",
    removedKind: "excluído",
    hiddenKind: "oculto",
    openFolder: "Abrir no Explorador",
    openFolderAria: (game: string) => `Abrir no Explorador a pasta de ${game}`,
    openFolderFailed: (game: string) => `Não foi possível abrir a pasta de ${game}.`,
    sortLabel: "Ordenar",
    sorts: { name: "Nome (A → Z)", "name-desc": "Nome (Z → A)", recent: "Última partida jogada" },
    allGames: "Todos os jogos",
    sidebarLabel: "Lista de jogos",
    filterLabel: "Filtrar jogos",
    filterCount: (n: number) => count(n, `${n} jogo`, `${n} jogos`),
    noMatch: "Nenhum jogo corresponde.",
    parties: "Partidas",
    coverage: {
      title: "O que é contado",
      told: "Na história",
      notInSaves: "Ausente dos jogos salvos",
      notRead: "Ainda não lido pelo aplicativo",
      goodToKnow: "Bom saber",
    },
    details: "Detalhes",
    detailLauncher: "Inicializador",
    detailFolder: "Pasta",
    detailParties: "Partidas",
    detailEpisodes: "Episódios escritos",
    detailLastSession: "Última sessão",
    sources: {
      steam: "Steam",
      epic: "Epic Games",
      gog: "GOG",
      xbox: "Xbox",
      windows: "Reconhecido pelo Windows",
      installer: "Nenhum, instalador próprio do jogo",
      manual: "Adicionado manualmente",
    },
    addGame: "Adicionar um jogo",
    addGameHint: "Escolher a pasta dele neste PC",
    addFolder: (folder) => `Pasta: ${folder}`,
    addName: "Nome do jogo",
    addConfirm: "Adicionar",
    addNameMissing: "Dê um nome ao jogo.",
    addedAnnounce: (game) => `${game} adicionado.`,
    addedSupported: (game) =>
      `${game} adicionado: esta pasta contém um jogo compatível, que você encontra entre os jogos ativados ou disponíveis.`,
    forget: "Tirar da lista",
    forgetAria: (game) => `Tirar ${game} da lista`,
    forgottenAnnounce: (game) => `${game} tirado da lista; nada foi alterado no disco.`,
    request: "Pedir suporte",
    requestAria: (game) => `Pedir suporte a ${game}`,
  },
  requestGame: {
    title: (game) => `Pedir suporte a ${game}?`,
    text:
      "O GitHub vai abrir no seu navegador e receberá o nome do jogo e o da loja. É preciso ter uma conta; nada é publicado até você enviar o formulário, e o pedido ficará então visível para todos.",
    searchFirst: "Veja primeiro se alguém já pediu este jogo.",
    search: "Procurar um pedido existente",
    openForm: "Abrir o formulário",
  },
  deleteGame: {
    title: (game) => `Excluir ${game}?`,
    computing: "Calculando o que será excluído…",
    summary: (characters, notes, tasks) =>
      `Vão para a lixeira: ${count(characters, `${characters} crônica`, `${characters} crônicas`)} de partida, ${count(notes, `${notes} nota`, `${notes} notas`)} e ${count(tasks, `${tasks} tarefa`, `${tasks} tarefas`)}, além das cópias de segurança de importação e dos caches deste jogo.`,
    noData: "Este jogo não tem dados no aplicativo: ele só será retirado da tela inicial.",
    afterwards:
      "O jogo irá para \"Removidos\"; \"Recolocar\" o torna disponível de novo, sem estes dados. Tudo pode ser recuperado na lixeira do Windows.",
    withBackups: (size) => `Excluir também as cópias dos jogos salvos (${size})`,
    withBackupsHelp:
      "São as únicas cópias que permitiriam escrever tudo de novo se os jogos salvos tiverem sumido.",
    exportFirst: "Exportar antes",
    confirm: "Excluir",
    working: "Excluindo…",
  },
  characters: {
    gameSettings: "Configurações do jogo",
    noSaves:
      "Nenhum jogo salvo encontrado. Se os jogos salvos deste jogo estiverem em outro lugar, indique a pasta deles nas configurações do jogo.",
    levelAndPlace: (level, place) =>
      [level !== undefined && `Nível ${level}`, place].filter(Boolean).join(" · "),
    lastPlayed: (date, saves) => `Jogado em ${date} · ${count(saves, `${saves} jogo salvo`, `${saves} jogos salvos`)}`,
    isDefault: "partida padrão",
    showProvisional: (n) =>
      count(n, "Mostrar a partida sem nome (teste)", `Mostrar as ${n} partidas sem nome (testes)`),
    hideProvisional: (n) =>
      count(n, "Ocultar a partida sem nome (teste)", `Ocultar as ${n} partidas sem nome (testes)`),
  },
  chronicle: {
    progressBackup: "Copiando os novos jogos salvos…",
    progressEpisode: (n, total) => `Escrevendo o episódio ${n} de ${total}…`,
    progressChapter: (n) => `Escrevendo o resumo do capítulo ${n}…`,
    progressStatus: "Escrevendo “Status”…",
    progressDone: (written, copied, elapsed) =>
      `${count(written, `${written} episódio escrito`, `${written} episódios escritos`)} em ${elapsed} · ${files(copied)}`,
    progressStatusDone: (copied, elapsed) => `“Status” reescrito em ${elapsed} · ${files(copied)}`,
    progressCorrectionDone: (elapsed) => `Correção considerada: “Status” reescrito em ${elapsed}`,
    correctionSaved: "Correção salva.",
    correctionStopped: "Interrompido: sua correção foi mantida. O “Status” será reescrito na próxima atualização.",
    progressUpToDate: (copied) => `Crônica em dia · ${files(copied)}`,
    progressPostponed: (copied) => `O relato será escrito quando você fechar o jogo · ${files(copied)}`,
    stopping: "Parando…",
    stoppingShort: "Parando…",
    stop: "Parar",
    characterMeta: (level, place, date) =>
      [level !== undefined && `Nível ${level}`, place, `jogado em ${date}`].filter(Boolean).join(" · "),
    confirm: "Confirmar",
    update: "Atualizar",
    regenerate: "Regenerar tudo",
    export: "Exportar",
    exportAria: "Exportar a crônica em Markdown",
    exported: (path) => `Crônica exportada: ${path}`,
    toWrite: (n) =>
      count(n, "Falta 1 episódio a escrever: “Atualizar” o redige.", `Faltam ${n} episódios a escrever: “Atualizar” os redige.`),
    gameRunning: (game) => `${game} está aberto: a crônica será atualizada quando você fechá-lo.`,
    waitingOther: (game) => `Esta atualização aguarda o fim da de ${game}.`,
    unreadable:
      "Não foi possível ler uma parte do que seus jogos salvos contam. Os episódios afetados ficam como estão até que a leitura funcione.",
    regenerateWarning: "Todos os episódios serão reescritos. Suas notas nunca são alteradas.",
    regenerateKept: (n) => count(n, `${n} episódio que você corrigiu será mantido como está.`, `${n} episódios que você corrigiu serão mantidos como estão.`),
    regenerateRemovedThreads: "As tarefas que você removeu de “Status” serão esquecidas e poderão voltar.",
    regenerateTitle: "Regenerar tudo?",
    regenerateCount: (n, service, canCost) => `${count(n, `${n} texto será escrito`, `${n} textos serão escritos`)} com ${service}.${canCost ? " Este serviço pode ser pago." : ""}`,
    writingTitle: "Escrita em andamento",
    writingHelp: "A crônica aparecerá no final. “Parar” interrompe tudo e restaura os episódios anteriores.",
    writingHelpCorrection: "Sua correção está salva. “Parar” a mantém e deixa os outros textos como estavam.",
    whereNow: "Status",
    notWritten: "Ainda não escrito.",
    addThread: "Adicionar às tarefas",
    addThreadAria: (text) => `Adicionar às tarefas: ${text}`,
    threadAdded: "nas suas tarefas",
    threadAddedAria: (text) => `Já está nas suas tarefas: ${text}`,
    removeThread: "Remover",
    removeThreadAria: (text) => `Remover do status: ${text}`,
    threadRemoved: (text) => `Removida do status: ${text}`,
    removedThreads: (n) => count(n, `Tarefa removida (${n})`, `Tarefas removidas (${n})`),
    restoreThread: "Recolocar",
    restoreThreadAria: (text) => `Recolocar no status: ${text}`,
    threadRestored: (text) => `De volta ao status: ${text}`,
    episodes: "Episódios",
    episodesOrder: "(do mais recente ao mais antigo)",
    noSessions: "Nenhuma sessão de jogo encontrada para esta partida.",
    orphanNotes: "Notas sem episódio",
    orphanNotesHelp: "Estas notas pertenciam a episódios que foram divididos de outra forma.",
    untitledInline: "a escrever",
    lastWritten: (date: string) => `Última redação: ${date}`,
  },
  chapters: {
    number: (n) => `Capítulo ${n}`,
    titled: (n, title) => `Capítulo ${n}: ${title}`,
    range: (first, last) => (first === last ? `episódio ${first}` : `episódios ${first} a ${last}`),
    current: "em andamento",
    pending: "resumo escrito na próxima atualização",
  },
  exportFile: {
    title: (name, game) => `${name} — crônica (${game})`,
    exportedOn: (date) => `Exportada em ${date}`,
    note: "Sua nota:",
  },
  episode: {
    number: (n) => `Episódio ${n}`,
    untitled: "A escrever",
    outdated: "a atualizar",
    writtenAt: (date: string) => `Escrito em ${date}`,
    correctedAt: (date) => `Corrigido por você em ${date}`,
    writtenFromCorrectionAt: (date) => `Escrito em ${date} a partir da sua correção`,
    playtime: (duration) => `${duration} de jogo`,
    levels: (start, end) => (start === end ? `nível ${end}` : `nível ${start} → ${end}`),
    placesForScreenReader: (places) => `lugares: ${places.join(", depois ")}`,
    noteLabel: (n) => `Sua nota sobre o episódio ${n} (considerada na próxima atualização)`,
    tasks: "Tarefas",
    newTask: (n) => `Nova tarefa do episódio ${n}`,
    add: "Adicionar",
    addTaskSubmitAria: (n) => `Adicionar a tarefa ao episódio ${n}`,
    cancelTaskAria: (n) => `Cancelar a nova tarefa do episódio ${n}`,
    addNote: "Adicionar uma nota",
    addNoteAria: (n) => `Adicionar uma nota ao episódio ${n}`,
    addTask: "Adicionar uma tarefa",
    addTaskAria: (n) => `Adicionar uma tarefa ao episódio ${n}`,
    edit: "Editar",
    editAria: (n) => `Editar o episódio ${n}`,
    editTitle: (n) => `Título do episódio ${n}`,
    editText: (n) => `História do episódio ${n}`,
    editHelp:
      "Seu texto substitui este, que passa para as versões anteriores. O “Status”, e o resumo do capítulo se houver, são reescritos em seguida para levá-lo em conta.",
    editSaveAria: (n) => `Salvar o episódio ${n}`,
    editCancelAria: (n) => `Cancelar a edição do episódio ${n}`,
    corrected: (n) => `Episódio ${n} corrigido`,
  },
  journey: {
    title: "Percurso",
    period: "Período narrado",
    dates: (start, end) => `de ${start} a ${end}`,
    playtime: "Tempo de jogo",
    byCounter: (duration) => `${duration}, segundo o contador do jogo`,
    withoutUnknown: (n) => count(n, `(sem ${n} episódio de duração desconhecida)`, `(sem ${n} episódios de duração desconhecida)`),
    level: "Nível atual",
    savePlaces: "Locais dos jogos salvos",
    caption: "Episódio por episódio, do mais antigo ao mais recente",
    columns: { episode: "Episódio", date: "Data", duration: "Duração", level: "Nível" },
    levelRange: (start, end) => `de ${start} a ${end}`,
    unknown: "não se sabe",
    placesTitle: "Locais dos seus jogos salvos",
    placesHelp: "Onde o jogo situa você em cada jogo salvo, na ordem em que esses locais aparecem. Você pode ter visitado outros.",
  },
  quests: {
    title: "Missões em andamento",
    titleCount: (n) => `Missões em andamento (${n})`,
    none: "Nenhuma missão em andamento.",
    objectives: "Objetivos atuais",
    noObjective: "Nenhum objetivo exibido ainda.",
    since: "No seu diário desde",
    lastChange: "Último avanço",
  },
  search: {
    label: "Pesquisar no relato",
    help: "Títulos, textos, lugares, notas e resumos de capítulo, sem diferenciar maiúsculas nem acentos. Atalho: Ctrl + F.",
    clear: "Limpar",
    resultsTitle: "Resultados da pesquisa",
    count: (n) => count(n, `${n} resultado`, `${n} resultados`),
    none: (query) => `Nenhum resultado para “${query}”.`,
  },
  toc: {
    title: "Sumário",
    empty: "Nenhum episódio ainda.",
  },
  versions: {
    open: (n) => `Versões anteriores (${n})`,
    label: "Versões anteriores",
    openAria: (episode, n) => `Versões anteriores do episódio ${episode} (${n})`,
    title: (episode) => `Versões anteriores do episódio ${episode}`,
    help:
      "A versão restaurada substitui o texto atual, que passa para esta lista. Ela é mantida até o episódio mudar (novo save, nota alterada) ou até “Regenerar tudo”. Um texto que você corrigiu é mantido mesmo depois de “Regenerar tudo”; restaurar uma versão anterior à sua correção a anula.",
    writtenAt: (date, model) => (model ? `Escrita em ${date} com ${model}` : `Escrita em ${date}`),
    correctedAt: (date) => `Corrigida por você em ${date}`,
    restore: "Restaurar esta versão",
    restoreAria: (date) => `Restaurar a versão escrita em ${date}`,
    restored: (episode) => `Versão anterior restaurada no episódio ${episode}`,
  },
  todos: {
    title: "A fazer",
    titleCount: (n) => `A fazer (${n})`,
    none: "Nenhuma tarefa em aberto.",
    newTask: "Nova tarefa",
    add: "Adicionar",
    addAria: "Adicionar a tarefa",
    done: (n) => `Concluídas (${n})`,
    linkedEpisode: "Episódio vinculado",
    noEpisode: "Nenhum episódio",
    episodeOption: (n, title) => `Episódio ${n}: ${title}`,
    episodeMissing: "Episódio não encontrado",
    episodeLink: (n) => `Episódio ${n}`,
    episodeLinkAria: (n) => `Ir para o episódio ${n}`,
    episodeMissingInline: "episódio não encontrado",
    editLabel: "Editar a tarefa",
    saveAria: "Salvar a tarefa",
    cancelEditAria: "Cancelar a edição",
    deleteQuestion: "Excluir esta tarefa?",
    delete: "Excluir",
    confirmDeleteAria: (text) => `Confirmar a exclusão da tarefa: ${text}`,
    keep: "Manter",
    keepAria: (text) => `Manter a tarefa: ${text}`,
    edit: "Editar",
    editAria: (text) => `Editar a tarefa: ${text}`,
    deleteAria: (text) => `Excluir a tarefa: ${text}`,
    announceAdded: (text) => `Tarefa adicionada: ${text}`,
    announceDone: (text) => `Tarefa concluída: ${text}`,
    announceReopened: (text) => `Tarefa reaberta: ${text}`,
    announceEdited: (text) => `Tarefa editada: ${text}`,
    announceRemoved: (text) => `Tarefa excluída: ${text}`,
  },
  settings: {
    title: "Configurações",
    languages: "Idiomas",
    uiLanguage: "Idioma da interface",
    writingLanguage: "Idioma dos relatos",
    writingLanguageHelp:
      "Idioma em que os episódios e “Status” são escritos. Uma mudança não reescreve os episódios existentes: use “Regenerar tudo” para isso.",
    appearance: "Aparência",
    theme: "Tema",
    themes: { system: "Igual ao Windows", light: "Claro", dark: "Escuro" },
    palette: "Cores",
    palettes: { gold: "Ouro", frost: "Geada", forest: "Floresta", blood: "Sangue e cinzas" },
    textSize: "Tamanho do texto",
    textSizeHelp: "Todo o layout acompanha o tamanho do texto. O zoom (Ctrl + e Ctrl −) continua disponível além disso.",
    textSizes: { 50: "Muito pequeno", 75: "Pequeno", 100: "Normal", 115: "Grande", 130: "Muito grande", 150: "Enorme" },
    tileStyle: "Miniaturas dos jogos",
    tileStyleHelp:
      "A imagem de cada jogo em “Jogos”, tirada do cache do inicializador; na falta dela, o ícone do jogo ou as iniciais.",
    tileStyles: { banner: "Faixa larga", table: "Tabela" },
    iconSize: "Tamanho dos ícones",
    iconSizeHelp: "Na tabela e na lista de jogos, ao lado do nome.",
    iconSizeValue: (px: number) => `${px} px`,
    model: "Modelo do Claude",
    modelHelp: "Usado quando é o Claude que escreve.",
    modelSonnet: "Equilíbrio entre qualidade e rapidez (recomendado).",
    modelOpus: "Relatos mais refinados, escrita mais lenta e mais cara.",
    modelHaiku: "Muito rápido, mas confunde personagens e fatos com mais frequência.",
    modelOther: "Outro",
    modelOtherHelp: "Alias ou identificador completo, por ex. claude-opus-5-5.",
    modelId: "Identificador do modelo",
    modelRequired: "Informe um modelo.",
    quickAccess: "Acesso rápido",
    window: "Janela",
    closeToTray: "O X esconde o app na área de notificação",
    closeToTrayHelp:
      "Em vez de sair, o X guarda o Game Chronicle ao lado do relógio; ele continua acompanhando seus jogos quando você os fecha. Um clique no ícone reabre a janela, e o menu dele permite atualizar ou sair. No Windows 11, o ícone pode ficar em “Mostrar ícones ocultos”, a seta ao lado do relógio.",
    notifications: "Notificações do Windows",
    notificationsHelp:
      "Elas aparecem quando a janela do Game Chronicle não está à vista: oculta, minimizada ou atrás de outra janela. Um clique em uma delas abre a crônica correspondente.",
    noticeKinds: {
      started: "Início de uma atualização, com o progresso",
      done: "Crônica atualizada",
      failed: "Falha de uma atualização",
    },
    noticeTest: "Enviar uma notificação de teste",
    noticeNotSent: "O Windows não aceitou a notificação de teste.",
    noticeSent: "Notificação enviada. Se ela não aparecer, confira as configurações de notificação do Windows.",
    noticeStates: {
      disabledForApp: "O Windows bloqueia as notificações do Game Chronicle: ative-as nas configurações de notificação dele.",
      disabledForUser: "As notificações estão desativadas no Windows para todos os apps.",
      disabledByPolicy: "Um administrador desativou as notificações neste PC.",
      unavailable: "O Windows só mostra notificações do app instalado, aberto pelo atalho dele.",
    },
    windowsNotifications: "Configurações de notificação do Windows",
    searchLabel: "Pesquisar nas configurações",
    searchHelp: "Palavras que começam com o que você digita, nos títulos, explicações e opções das configurações, sem diferenciar maiúsculas nem acentos. Atalho: Ctrl + F.",
    searchNone: (query) => `Nenhuma configuração corresponde a “${query}”.`,
  },
  service: {
    title: "Serviço de escrita",
    help:
      "O que escreve os episódios. Uma mudança não reescreve os episódios existentes: use “Regenerar tudo” para isso.",
    label: "Serviço",
    waitToChange: "Há uma atualização em andamento com o serviço atual: espere ela terminar para mudá-lo.",
    names: {
      claude: "Claude (com o Claude Code)",
      lmstudio: "LM Studio (modelo local)",
      ollama: "Ollama (modelo local)",
      openai: "OpenAI (on-line)",
      mistral: "Mistral (on-line)",
      openrouter: "OpenRouter (on-line)",
      custom: "Outro servidor",
    },
    url: "Endereço do servidor",
    urlHelp: "O endereço da API no formato da OpenAI, que costuma terminar em /v1.",
    urlInvalid: "Informe um endereço de servidor válido, por exemplo http://localhost:1234/v1.",
    unencrypted:
      "Conexão não criptografada: o que é enviado, incluindo a chave de acesso, pode ser lido no caminho.",
    key: "Chave de acesso",
    keyHelp:
      "Guardada no cofre de credenciais do Windows e enviada somente a este servidor. Um servidor local quase nunca pede uma.",
    keySaved: "Há uma chave salva para este servidor.",
    keyNone: "Nenhuma chave salva para este servidor.",
    saveKey: "Salvar a chave",
    removeKey: "Remover a chave",
    keyFailed: "Não foi possível salvar a chave.",
    model: "Modelo",
    findModels: "Procurar os modelos",
    findingModels: "Procurando modelos…",
    modelsFound: (n) => count(n, `${n} modelo encontrado.`, `${n} modelos encontrados.`),
    chooseModel: "Escolha um modelo",
    otherModel: "Outro…",
    context: "Tamanho do contexto, em tokens",
    contextHelp:
      "Quanto o modelo consegue ler e escrever de uma vez. Informe o que está definido no servidor: grande demais, parte do relato se perde sem aviso; pequeno demais, as sessões longas são resumidas em várias etapas.",
    contextFromServer: "Valor informado pelo servidor.",
    contextInvalid: (min) => `Informe um tamanho de contexto de pelo menos ${min} tokens.`,
    confirmTitle: "Enviar suas partidas a este serviço?",
    confirmText: (server) => `Para escrever seus relatos, os diálogos, o progresso e as notas das suas partidas serão enviados a ${server}.`,
    confirm: "Aceitar e salvar",
  },
  setup: {
    title: "Quem vai escrever seus relatos?",
    intro:
      "Os relatos são escritos por uma inteligência artificial. Escolha qual; você pode trocar nas configurações.",
    claudeTitle: "Claude",
    claudeText:
      "A escolha recomendada, com uma assinatura do Claude. O Claude Code não foi encontrado neste PC: instale-o e conecte-o à sua conta. Os diálogos das suas partidas são enviados a ele.",
    claude: "Escolher o Claude",
    localTitle: "Um modelo neste PC",
    localText:
      "Gratuito, e nada sai do seu PC. É preciso um programa como o LM Studio ou o Ollama e uma placa de vídeo potente o bastante. A qualidade dos relatos depende do modelo.",
    local: "Escolher um modelo local",
    onlineTitle: "Um serviço on-line",
    onlineText:
      "OpenAI, Mistral, OpenRouter ou outro, com a sua própria chave de acesso, muitas vezes paga. Os diálogos das suas partidas são enviados a ele.",
    online: "Escolher um serviço on-line",
    later: "Mais tarde",
  },
  diagnostics: {
    title: "Diagnóstico",
    intro:
      "Verifica se o serviço de escrita responde, se os arquivos do aplicativo podem ser lidos e se a última partida de cada jogo ativado é bem compreendida. Nada é alterado; apenas uma breve mensagem de teste é enviada ao serviço de escrita.",
    settingsHelp:
      "Alguma dúvida? Verifique se o serviço de escrita responde e se o aplicativo lê bem seus arquivos e seus jogos.",
    open: "Abrir o diagnóstico",
    run: "Iniciar o diagnóstico",
    runAgain: "Repetir o diagnóstico",
    busy: "Há uma atualização em andamento: espere ela terminar.",
    checking: (what) => `Verificando: ${what}…`,
    done: (problems, warnings) =>
      problems + warnings === 0
        ? "Diagnóstico concluído: está tudo bem."
        : `Diagnóstico concluído: ${count(problems, `${problems} problema`, `${problems} problemas`)}, ${count(warnings, `${warnings} ponto de atenção`, `${warnings} pontos de atenção`)}.`,
    copyReport: "Copiar o relatório",
    reportHelp:
      "O relatório é um texto técnico em inglês, sem o nome das suas partidas nem o da sua pasta pessoal.",
    reportCopied: "Relatório copiado.",
    copyCommand: "Copiar o comando",
    commandCopied: "Comando copiado: cole-o em um terminal.",
    copyFailed: "Não foi possível copiar.",
    testConnection: "Testar a conexão",
    testing: "Testando a conexão…",
    chooseModel: "Escolher o modelo",
    setUpService: "Configurar o serviço de escrita",
    details: "Detalhes técnicos",
    app: "Aplicativo",
    statuses: { ok: "Tudo bem", warning: "Atenção", problem: "Problema" },
    checks: {
      claudeInstalled: (version) => `O Claude Code está instalado (versão ${version}).`,
      claudeMissing: "O Claude Code não inicia: provavelmente não está instalado neste PC.",
      claudeAnswers: (model, elapsed) =>
        `O Claude responde com o modelo “${model}” (em ${elapsed}): a conexão e a conta funcionam.`,
      claudeNoAnswer: (seconds) => `O Claude não respondeu em ${seconds} segundos: verifique sua conexão com a internet.`,
      claudeFailed: "O Claude não conseguiu responder à mensagem de teste.",
      claudeCauses: {
        signedOut: "O Claude Code não está conectado a nenhuma conta: execute o comando “claude auth login” em um terminal.",
        offline: "Não foi possível acessar o Claude: verifique sua conexão com a internet e seu firewall.",
        unknownModel: (model) => `O modelo “${model}” não existe ou sua conta não tem acesso a ele.`,
        limit: "Sua conta do Claude atingiu o limite de uso: tente novamente mais tarde.",
      },
      serverAnswers: (server, model, elapsed) => `${server} responde com o modelo “${model}” (em ${elapsed}).`,
      serverNoAnswer: (server, seconds) => `${server} não respondeu em ${seconds} segundos. Um modelo local pode demorar para carregar: tente de novo.`,
      appFiles: (n) =>
        `As configurações são lidas sem problemas, assim como as crônicas, notas e tarefas de ${count(n, `${n} partida`, `${n} partidas`)}.`,
      appFileUnreadable: (path) => `Arquivo ilegível: ${path}`,
      folderFound: (label, path) => `${label}: ${path}`,
      folderMissing: (label, path) => `${label}: não encontrada em ${path}`,
      folderNotDetected: (label) => `${label}: a detecção automática não encontrou nada.`,
      backupLatest: (date) => `Cópias de segurança: o jogo salvo mais recente já copiado é de ${date}.`,
      backupNone: "Cópias de segurança: nenhuma por enquanto. A primeira é feita ao abrir uma crônica.",
      noPartie: "Nenhum jogo salvo encontrado.",
      partieRead: (name, saves, episodes) =>
        `Última partida lida: ${name} (${count(saves, `${saves} jogo salvo`, `${saves} jogos salvos`)}, ${count(episodes, `${episodes} episódio`, `${episodes} episódios`)}).`,
      partieUnreadable: (error) => `Não é possível ler a última partida: ${error}`,
      checkFailed: (error) => `Não foi possível verificar: ${error}`,
      areas: {
        saves: "Alguns jogos salvos estão ilegíveis: eles faltam no relato.",
        dialogue: "Alguns diálogos estão ilegíveis: eles faltam no relato.",
        names: "Alguns nomes não foram encontrados: podem faltar personagens, lugares, missões ou mortes.",
        quests: "Algumas missões estão ilegíveis: elas faltam no relato.",
        progress: "O progresso no jogo só é lido em parte: o relato pode esquecer alguma coisa.",
        texts: "Alguns textos do jogo estão ilegíveis: o relato será menos preciso.",
        cache: "Um arquivo temporário está danificado: o aplicativo vai reconstruí-lo sozinho.",
      },
    },
  },
  about: {
    title: "Sobre",
    version: (version) => `Game Chronicle, versão ${version}`,
    license: "Software livre, sob a licença GNU GPL versão 3 ou posterior, sem nenhuma garantia.",
    linksHelp: "As páginas do projeto abrem no seu navegador.",
    links: {
      repository: "O projeto no GitHub",
      releases: "Novas versões",
      bugReport: "Relatar um problema",
      contributing: "Contribuir com o projeto",
      componentLicenses: "Licenças dos componentes",
    },
    openFailed: "O Windows não conseguiu abrir esta página.",
  },
  gameSettings: {
    title: (game) => `Configurações de ${game}`,
    intro:
      "As pastas que o aplicativo lê e onde copia os jogos salvos deste jogo. Só as altere se a sua instalação não estiver no local habitual.",
    leaveEmpty: (defaultValue) => `Deixe vazio para usar o valor padrão: ${defaultValue}`,
    updates: "Atualização",
    autoUpdate: "Atualizar a crônica automaticamente",
    autoUpdateHelp:
      "O relato é escrito ao abrir uma crônica e ao fechar o jogo. Caso contrário, só é escrito quando você clica em “Atualizar”. Os jogos salvos são copiados nos dois casos.",
    held: "Há uma importação ou uma limpeza das cópias em andamento: espere que termine.",
  },
  backups: {
    title: "Cópias dos jogos salvos",
    size: (size) => `As cópias dos jogos salvos deste jogo ocupam ${size}.`,
    none: "Nenhuma cópia por enquanto: a primeira é feita ao abrir uma crônica ou ao fechar o jogo.",
    help: "O relato é escrito a partir destas cópias. A limpeza procura aquelas de que ele não precisa mais e pede sua confirmação antes de removê-las.",
    clean: "Limpar as cópias",
    checking: "Verificando as cópias… Isso pode levar um minuto.",
    allNeeded: "Nada a remover: o relato deste jogo precisa de todas as suas cópias.",
    nothing: "Nada a remover: o relato precisa destas cópias, ou o jogo ainda tem os jogos salvos e eles seriam copiados de novo.",
    unchecked:
      "Nada é removido: o aplicativo não conseguiu verificar se o relato continuaria igual. O jogo precisa estar instalado e todos os seus jogos salvos precisam ser legíveis.",
    someUnchecked: "As cópias de outras partidas não puderam ser verificadas: elas ficam onde estão.",
    confirmTitle: (game) => `Limpar as cópias de ${game}?`,
    summary: (n, size) =>
      `${count(n, `${n} arquivo (${size}) de que o relato não precisa irá`, `${n} arquivos (${size}) de que o relato não precisa irão`)} para a lixeira. Os episódios, as missões e os lugares continuam iguais: o aplicativo acabou de verificar.`,
    lost: "Estes jogos salvos não poderão mais ser devolvidos ao jogo.",
    recycleBin: "O espaço só é liberado depois que a lixeira do Windows for esvaziada.",
    changed: "As cópias mudaram nesse meio-tempo e nada foi removido: isto é o que pode ser removido agora.",
    confirm: "Mover para a lixeira",
    working: "Verificando de novo e movendo para a lixeira…",
    done: (n, size) =>
      `${count(n, `${n} arquivo (${size}) movido`, `${n} arquivos (${size}) movidos`)} para a lixeira. Esvazie-a para liberar o espaço.`,
  },
  transfer: {
    title: "Backup dos dados",
    help:
      "Exporta para um arquivo as crônicas, notas e tarefas de todas as partidas deste jogo, para recuperá-las depois de reinstalar sem escrever tudo de novo. Os jogos salvos não fazem parte dele.",
    export: "Exportar os dados",
    import: "Importar dados",
    fileName: (game, date) => `${game} - dados do Game Chronicle ${date}`,
    exported: (path) => `Dados exportados: ${path}`,
    nothingToExport: "Nenhum dado para exportar deste jogo.",
    emptyFile: "Este arquivo não contém nenhuma partida.",
    importTitle: "Importar dados",
    addedList: (n) => count(n, "Partida adicionada", `${n} partidas adicionadas`),
    existingList: (n) => count(n, "Partida já presente", `${n} partidas já presentes`),
    modeLegend: "O que fazer com as partidas já presentes?",
    modes: { replace: "Substituir", merge: "Mesclar", skip: "Ignorar" },
    modeHelp: {
      replace: "Os dados do arquivo tomam o lugar dos dados atuais.",
      merge:
        "Em cada episódio, o texto mais recente é mantido e o outro vai para as versões anteriores. Duas notas diferentes são mantidas; as tarefas são reunidas.",
      skip: "Ficam como estão; só as partidas novas são importadas.",
    },
    safetyNote:
      "Antes de substituir ou mesclar, o aplicativo salva uma cópia de segurança dos dados atuais na pasta dele; mantém as 5 últimas.",
    confirm: "Importar",
    imported: (n, safetyCopy) =>
      `${count(n, "1 partida importada", `${n} partidas importadas`)}.${safetyCopy ? ` Cópia de segurança: ${safetyCopy}` : ""}`,
    noteMarker: "— Nota importada —",
  },
  error: (e) => {
    switch (e.code) {
      case "unreadableFile":
        return `Arquivo ilegível: ${e.path} (${e.detail})`;
      case "noSaves":
        return `Nenhum jogo salvo da partida ${e.characterId}.`;
      case "emptyTodo":
        return "Uma tarefa não pode ficar vazia.";
      case "claudeLaunch":
        return `Não foi possível iniciar o Claude Code: ${e.detail}`;
      case "claudeOutput":
        return `O Claude Code não respondeu corretamente (código ${e.exitCode}). ${e.detail}`;
      case "claudeError":
        return `O Claude Code retornou um erro: ${e.detail}`;
      case "serviceNotSet":
        return "O serviço de escrita não está configurado: informe seu endereço e seu modelo nas configurações.";
      case "serverUnreachable":
        return `Não foi possível acessar ${e.server}: verifique se o servidor está em execução e se o endereço está certo.`;
      case "serverRefused":
        if (e.cause === "key") return `${e.server} recusa o acesso: verifique sua chave nas configurações.`;
        if (e.cause === "unknownModel") return `${e.server} não conhece o modelo “${e.model}”.`;
        if (e.cause === "limit") return `Sua conta ${e.server} atingiu o limite de uso ou está sem crédito.`;
        return `${e.server} recusou o pedido (código ${e.status}): ${e.detail}`;
      case "serverOutput":
        return `O modelo “${e.model}” (${e.server}) não respondeu no formato pedido: tente outro modelo.`;
      case "contextTooSmall":
        return `Este texto é maior do que o modelo consegue ler: aumente o tamanho do contexto em ${e.server} e nas configurações, ou escolha outro modelo.`;
      case "updateCancelled":
        return "Atualização interrompida; a crônica anterior foi restaurada.";
      case "invalidExport":
        return `Este arquivo não é uma exportação válida do Game Chronicle (${e.detail}).`;
      case "exportOtherGame":
        return `Este arquivo contém os dados de outro jogo (${e.gameId}).`;
      case "newerExport":
        return `Este arquivo vem de uma versão mais recente do aplicativo (formato ${e.version}): atualize o aplicativo para importá-lo.`;
    }
  },
};

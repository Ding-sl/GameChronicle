import { LEVEL_NOT_SOUGHT, STEAM_VERSION_TRIED, type Coverage } from "../../coverage";

export const STELLAR_BLADE_COVERAGE: Coverage = {
  topics: { dialogue: "yes", quests: "yes", places: "partly", deaths: "partly", level: "no", playtime: "partly" },
  told: [
    {
      fr: "Les scènes jouées, avec les répliques du jeu et les réponses choisies : cinématiques, conversations, quêtes, discussions au camp",
      en: "The scenes played, with the game's own lines and the answers chosen: cutscenes, conversations, quests, talks at the camps",
      "zh-CN": "已播放的场景，使用游戏原本的台词和所选的回答：过场动画、对话、任务、营地谈话",
      ru: "Сыгранные сцены с репликами из игры и выбранными ответами: ролики, разговоры, задания, беседы в лагерях",
      es: "Las escenas jugadas, con las frases del juego y las respuestas elegidas: cinemáticas, conversaciones, misiones, charlas en los campamentos",
      "pt-BR": "As cenas jogadas, com as falas do jogo e as respostas escolhidas: cinemáticas, conversas, missões, papos nos acampamentos",
    },
    {
      fr: "Les quêtes, avec les résumés du jeu, dans le récit et dans le panneau « Quêtes en cours »",
      en: "The quests, with the game's own summaries, in the story and in the panel of quests under way",
      "zh-CN": "任务，附游戏自带的摘要，出现在故事和进行中任务面板里",
      ru: "Задания с описаниями из игры, в рассказе и на панели текущих заданий",
      es: "Las misiones, con los resúmenes del juego, en el relato y en el panel de misiones en curso",
      "pt-BR": "As missões, com os resumos do jogo, na história e no painel de missões em andamento",
    },
    {
      fr: "Les boss vaincus, les documents trouvés, les lieux et les camps découverts, la fin choisie",
      en: "The bosses defeated, the documents found, the places and camps discovered, the ending chosen",
      "zh-CN": "击败的首领、找到的文件、发现的地点和营地、选择的结局",
      ru: "Побеждённые боссы, найденные документы, открытые места и лагеря, выбранная концовка",
      es: "Los jefes derrotados, los documentos encontrados, los lugares y campamentos descubiertos, el final elegido",
      "pt-BR": "Os chefes derrotados, os documentos encontrados, os lugares e acampamentos descobertos, o final escolhido",
    },
  ],
  notInSaves: [
    {
      fr: "Le temps de jeu de chaque session d'avant la première copie et de la première session d'une « Nouvelle partie + », et le moment où les camps ont été trouvés avant cette copie",
      en: "The playtime of each session before the first copy and of the first session of a New Game+, and when the camps were found before that copy",
      "zh-CN": "首次备份之前每次游玩以及“新游戏+”第一次游玩的时长，以及首次备份之前发现营地的时间",
      ru: "Время каждой игровой сессии до первой копии и первой сессии «Новой игры +», а также когда были найдены лагеря до этой копии",
      es: "El tiempo de juego de cada sesión anterior a la primera copia y de la primera sesión de una «Partida nueva +», y cuándo se encontraron los campamentos antes de esa copia",
      "pt-BR": "O tempo de jogo de cada sessão anterior à primeira cópia e da primeira sessão de um “Novo Jogo +”, e quando os acampamentos foram encontrados antes dessa cópia",
    },
    {
      fr: "Les morts d'EVE : aucun compte n'en a été trouvé",
      en: "EVE's deaths: no count of them was found",
      "zh-CN": "伊芙的死亡次数：未找到相关记录",
      ru: "Смерти Евы: их счёт не найден",
      es: "Las muertes de EVE: no se ha encontrado ningún recuento",
      "pt-BR": "As mortes de EVE: nenhuma contagem foi encontrada",
    },
  ],
  notRead: [
    {
      fr: "Les tenues et l'équipement",
      en: "The outfits and the equipment",
      "zh-CN": "服装和装备",
      ru: "Костюмы и снаряжение",
      es: "Los atuendos y el equipamiento",
      "pt-BR": "Os trajes e o equipamento",
    },
    {
      fr: "Les phrases des marchands et des passants, et celles lancées au passage",
      en: "What shopkeepers and passers-by say, and lines called out in passing",
      "zh-CN": "商人和路人的话，以及路过时的喊话",
      ru: "Фразы торговцев и прохожих и реплики, брошенные мимоходом",
      es: "Las frases de comerciantes y transeúntes, y las dichas al pasar",
      "pt-BR": "As frases de comerciantes e transeuntes e as ditas de passagem",
    },
    LEVEL_NOT_SOUGHT,
  ],
  goodToKnow: [
    {
      fr: "Ce qui a été joué avant la première copie de l'application est aussi raconté, un épisode par session, d'après la date des quêtes ; une session sans quête terminée est racontée avec la suivante",
      en: "What was played before the app's first copy is told too, one episode per session, from the dates of the quests; a session without a completed quest is told with the next one",
      "zh-CN": "应用首次备份之前的内容也会讲述，根据任务日期每次游玩一集；没有完成任务的那次游玩与下一次合并讲述",
      ru: "Сыгранное до первой копии приложения тоже рассказано, по эпизоду на сессию, по датам заданий; сессия без завершённого задания рассказана вместе со следующей",
      es: "Lo jugado antes de la primera copia de la aplicación también se cuenta, un episodio por sesión, según la fecha de las misiones; una sesión sin misión terminada se cuenta con la siguiente",
      "pt-BR": "O que foi jogado antes da primeira cópia do aplicativo também é contado, um episódio por sessão, pelas datas das missões; uma sessão sem missão concluída é contada com a seguinte",
    },
    {
      fr: "Chaque « Nouvelle partie + » est une partie à part, racontée sans les scènes déjà vues",
      en: "Each New Game+ is a playthrough of its own, told without the scenes already seen",
      "zh-CN": "每次“新游戏+”都是单独的进度，讲述时不包括已看过的场景",
      ru: "Каждая «Новая игра +» — отдельное прохождение, рассказанное без уже виденных сцен",
      es: "Cada «Partida nueva +» es una partida aparte, contada sin las escenas ya vistas",
      "pt-BR": "Cada “Novo Jogo +” é uma partida à parte, contada sem as cenas já vistas",
    },
    STEAM_VERSION_TRIED,
  ],
};

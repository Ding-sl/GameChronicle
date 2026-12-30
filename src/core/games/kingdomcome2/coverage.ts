import type { Coverage } from "../../coverage";

export const KINGDOM_COME_2_COVERAGE: Coverage = {
  topics: { dialogue: "yes", quests: "yes", places: "yes", deaths: "no", level: "no", playtime: "yes" },
  told: [
    {
      fr: "Les conversations, avec les répliques du jeu ; les phrases lancées au passage, les salutations, le commerce et les combats sont laissés de côté",
      en: "The conversations, with the game's own lines; lines called out in passing, greetings, trade and fights are left out",
      "zh-CN": "对话，使用游戏原本的台词；不包括路过时的喊话、问候、交易和战斗",
      ru: "Разговоры с репликами из игры; фразы, брошенные мимоходом, приветствия, торговля и бои не учитываются",
      es: "Las conversaciones, con las frases del juego; se dejan de lado las frases dichas al pasar, los saludos, el comercio y los combates",
      "pt-BR": "As conversas, com as falas do jogo; ficam de fora as frases ditas de passagem, os cumprimentos, o comércio e os combates",
    },
    {
      fr: "Les quêtes et le journal d'Henry, dans le récit et dans le panneau « Quêtes en cours »",
      en: "The quests and Henry's journal, in the story and in the panel of quests under way",
      "zh-CN": "任务和亨利的日志，出现在故事和进行中任务面板里",
      ru: "Задания и журнал Индржиха, в рассказе и на панели текущих заданий",
      es: "Las misiones y el diario de Henry, en el relato y en el panel de misiones en curso",
      "pt-BR": "As missões e o diário de Henry, na história e no painel de missões em andamento",
    },
  ],
  notInSaves: [],
  notRead: [
    {
      fr: "Les morts : l'application ne les a pas encore cherchées dans les sauvegardes",
      en: "The deaths: the app does not look for them in the saves yet",
      "zh-CN": "死亡信息：应用尚未在存档中查找",
      ru: "Смерти: приложение пока не ищет их в сохранениях",
      es: "Las muertes: la aplicación aún no las busca en las partidas guardadas",
      "pt-BR": "As mortes: o aplicativo ainda não as procura nos jogos salvos",
    },
    {
      fr: "Le nom de certains personnages, racontés comme des inconnus",
      en: "The name of some characters, told as strangers",
      "zh-CN": "部分人物的名字，在故事中以陌生人的身份出现",
      ru: "Имена некоторых персонажей, в рассказе они остаются незнакомцами",
      es: "El nombre de algunos personajes, que se cuentan como desconocidos",
      "pt-BR": "O nome de alguns personagens, contados como desconhecidos",
    },
  ],
  goodToKnow: [
    {
      fr: "Une partie par dossier créé par le jeu (« playline0 », « playline1 »…)",
      en: "One playthrough per folder the game makes (“playline0”, “playline1”…)",
      "zh-CN": "游戏创建的每个文件夹（“playline0”、“playline1”……）对应一个进度",
      ru: "Одно прохождение на каждую папку, созданную игрой («playline0», «playline1»…)",
      es: "Una partida por carpeta creada por el juego («playline0», «playline1»…)",
      "pt-BR": "Uma partida por pasta criada pelo jogo (“playline0”, “playline1”…)",
    },
    {
      fr: "Le jeu efface ses plus anciennes sauvegardes automatiques : ce qui précède la plus ancienne qui reste tient dans le premier épisode",
      en: "The game erases its oldest automatic saves: what comes before the oldest one left is told in the first episode",
      "zh-CN": "游戏会删除最早的自动存档：现存最早存档之前的内容都在第一集中讲述",
      ru: "Игра удаляет самые старые автосохранения: всё, что было до самого раннего из оставшихся, рассказано в первом эпизоде",
      es: "El juego borra sus partidas automáticas más antiguas: lo anterior a la más antigua que queda se cuenta en el primer episodio",
      "pt-BR": "O jogo apaga seus salvamentos automáticos mais antigos: o que vem antes do mais antigo que resta é contado no primeiro episódio",
    },
    {
      fr: "Seule la version Steam a été essayée ; les sauvegardes de l'application Xbox ne sont pas cherchées",
      en: "Only the Steam version was tried; the saves of the Xbox app are not looked for",
      "zh-CN": "仅测试过 Steam 版本；不会查找 Xbox 应用的存档",
      ru: "Проверена только версия из Steam; сохранения приложения Xbox не ищутся",
      es: "Solo se ha probado la versión de Steam; no se buscan las partidas de la aplicación Xbox",
      "pt-BR": "Somente a versão da Steam foi testada; os jogos salvos do aplicativo Xbox não são procurados",
    },
  ],
};

import { DEATHS_NOT_SOUGHT, NO_DIALOGUE, NO_LEVEL, SINGLE_PROLOGUE, STEAM_VERSION_TRIED, type Coverage } from "../../coverage";

export const CRIMSON_COVERAGE: Coverage = {
  topics: { dialogue: "no", quests: "yes", places: "partly", deaths: "no", level: "no", playtime: "no" },
  told: [
    {
      fr: "Les missions et les quêtes terminées, avec les résumés écrits par le jeu",
      en: "The missions and quests completed, with the summaries written by the game",
      "zh-CN": "已完成的使命和任务，附有游戏自带的摘要",
      ru: "Завершённые миссии и задания с описаниями из самой игры",
      es: "Las misiones y los encargos terminados, con los resúmenes escritos por el juego",
      "pt-BR": "As missões e tarefas concluídas, com os resumos escritos pelo jogo",
    },
    {
      fr: "Ce que Kliff a appris : personnes, lieux, créatures, objets et compétences",
      en: "What Kliff learned: people, places, creatures, objects and skills",
      "zh-CN": "克里夫了解到的内容：人物、地点、生物、物品和技能",
      ru: "Что узнал Клифф: люди, места, существа, предметы и умения",
      es: "Lo que Kliff ha aprendido: personas, lugares, criaturas, objetos y habilidades",
      "pt-BR": "O que Kliff aprendeu: pessoas, lugares, criaturas, objetos e habilidades",
    },
  ],
  notInSaves: [
    NO_DIALOGUE,
    NO_LEVEL,
    {
      fr: "Le temps de jeu",
      en: "The playtime",
      "zh-CN": "游戏时间",
      ru: "Время игры",
      es: "El tiempo de juego",
      "pt-BR": "O tempo de jogo",
    },
    {
      fr: "La mission en cours : rien ne la distingue des missions disponibles",
      en: "The mission under way: nothing sets it apart from the available ones",
      "zh-CN": "进行中的使命：无法与可接取的使命区分",
      ru: "Текущая миссия: её ничто не отличает от доступных",
      es: "La misión en curso: nada la distingue de las disponibles",
      "pt-BR": "A missão em andamento: nada a distingue das disponíveis",
    },
  ],
  notRead: [
    {
      fr: "Le lieu où se passe chaque épisode : seuls les lieux que Kliff découvre sont racontés",
      en: "The place where each episode happens: only the places Kliff discovers are told",
      "zh-CN": "每一集发生的地点：只讲述克里夫发现的地点",
      ru: "Место действия каждого эпизода: рассказываются только места, открытые Клиффом",
      es: "El lugar donde ocurre cada episodio: solo se cuentan los lugares que Kliff descubre",
      "pt-BR": "O lugar onde cada episódio acontece: só são contados os lugares que Kliff descobre",
    },
    DEATHS_NOT_SOUGHT,
  ],
  goodToKnow: [
    {
      fr: "Une seule partie, celle de Kliff, pour tous les emplacements de sauvegarde",
      en: "One playthrough, Kliff's, for every save slot",
      "zh-CN": "所有存档位合为一个进度，即克里夫的经历",
      ru: "Одно прохождение, за Клиффа, на все ячейки сохранения",
      es: "Una sola partida, la de Kliff, para todos los espacios de guardado",
      "pt-BR": "Uma única partida, a de Kliff, para todos os espaços de salvamento",
    },
    SINGLE_PROLOGUE,
    {
      fr: "Les mises à jour du jeu changent parfois le format des sauvegardes : les épisodes attendent alors une nouvelle version de l'application",
      en: "The game's updates sometimes change the format of the saves: the episodes then wait for a new version of the app",
      "zh-CN": "游戏更新有时会改变存档格式：此时剧集会等待应用的新版本",
      ru: "Обновления игры иногда меняют формат сохранений: тогда эпизоды ждут новой версии приложения",
      es: "Las actualizaciones del juego cambian a veces el formato de las partidas guardadas: los episodios esperan entonces una nueva versión de la aplicación",
      "pt-BR": "As atualizações do jogo às vezes mudam o formato dos jogos salvos: os episódios esperam então uma nova versão do aplicativo",
    },
    STEAM_VERSION_TRIED,
  ],
};

import { NO_DIALOGUE, NO_LEVEL, STEAM_VERSION_TRIED, type Coverage } from "../../coverage";

export const CONTROL_COVERAGE: Coverage = {
  topics: { dialogue: "no", quests: "yes", places: "yes", deaths: "partly", level: "no", playtime: "yes" },
  told: [
    {
      fr: "Les quêtes commencées et terminées, avec les résumés écrits par le jeu",
      en: "The quests started and completed, with the summaries written by the game",
      "zh-CN": "已开始和已完成的任务，附有游戏自带的摘要",
      ru: "Начатые и завершённые задания с описаниями из самой игры",
      es: "Las misiones empezadas y terminadas, con los resúmenes escritos por el juego",
      "pt-BR": "As missões iniciadas e concluídas, com os resumos escritos pelo jogo",
    },
    {
      fr: "Les choix faits et leurs conséquences enregistrées",
      en: "The choices made and their recorded outcomes",
      "zh-CN": "做出的选择及其被记录的结果",
      ru: "Сделанные выборы и их записанные последствия",
      es: "Las decisiones tomadas y sus consecuencias registradas",
      "pt-BR": "As escolhas feitas e suas consequências registradas",
    },
    {
      fr: "Les Résonants vaincus",
      en: "The Resonants defeated",
      "zh-CN": "击败的共振体",
      ru: "Побеждённые Резонанты",
      es: "Los Resonantes derrotados",
      "pt-BR": "Os Ressonantes derrotados",
    },
  ],
  notInSaves: [
    NO_DIALOGUE,
    NO_LEVEL,
    {
      fr: "L'ordre des événements entre deux sauvegardes",
      en: "The order of events between two saves",
      "zh-CN": "两个存档之间事件的先后顺序",
      ru: "Порядок событий между двумя сохранениями",
      es: "El orden de los acontecimientos entre dos partidas guardadas",
      "pt-BR": "A ordem dos acontecimentos entre dois jogos salvos",
    },
  ],
  notRead: [
    {
      fr: "La fin de quelques quêtes : l'application n'a pas trouvé ce qui l'indique, et les laisse comme commencées",
      en: "The end of a few quests: the app has not found what tells it, and leaves them as started",
      "zh-CN": "少数任务的结局：应用尚未找到相应的标记，因此只视为已开始",
      ru: "Завершение нескольких заданий: приложение не нашло, что на него указывает, и считает их начатыми",
      es: "El final de algunas misiones: la aplicación no ha encontrado qué lo indica y las deja como empezadas",
      "pt-BR": "O fim de algumas missões: o aplicativo não encontrou o que o indica e as deixa como iniciadas",
    },
  ],
  goodToKnow: [
    {
      fr: "Les choix ne sont connus que sous leur nom interne : le récit peut rester vague à leur sujet",
      en: "The choices are only known under their internal name: the story may stay vague about them",
      "zh-CN": "选择只有内部名称可供识别：故事对它们的描述可能较为含糊",
      ru: "Выборы известны только под внутренними названиями: рассказ может говорить о них расплывчато",
      es: "Las decisiones solo se conocen por su nombre interno: el relato puede ser impreciso al respecto",
      "pt-BR": "As escolhas só são conhecidas pelo nome interno: a história pode ser vaga sobre elas",
    },
    {
      fr: "Une partie par emplacement de sauvegarde",
      en: "One playthrough per save slot",
      "zh-CN": "每个存档位对应一个进度",
      ru: "Одно прохождение на ячейку сохранения",
      es: "Una partida por espacio de guardado",
      "pt-BR": "Uma partida por espaço de salvamento",
    },
    STEAM_VERSION_TRIED,
  ],
};

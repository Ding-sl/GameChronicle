import { DEATHS_NOT_SOUGHT, LEVEL_NOT_SOUGHT, SINGLE_PROLOGUE, type Coverage } from "../../coverage";

export const GALACTIC_RACER_COVERAGE: Coverage = {
  topics: { dialogue: "yes", quests: "partly", places: "partly", deaths: "no", level: "no", playtime: "no" },
  told: [
    {
      fr: "Les conversations, avec les répliques du jeu",
      en: "The conversations, with the game's own lines",
      "zh-CN": "对话，使用游戏原本的台词",
      ru: "Разговоры с репликами из игры",
      es: "Las conversaciones, con las frases del juego",
      "pt-BR": "As conversas, com as falas do jogo",
    },
    {
      fr: "Les actes, les planètes où tu as couru, les faveurs et les rencontres",
      en: "The acts, the planets you raced on, the favours and the encounters",
      "zh-CN": "各幕剧情、参加过比赛的星球、人情与遭遇",
      ru: "Акты, планеты, на которых ты участвовал в гонках, услуги и встречи",
      es: "Los actos, los planetas en los que corriste, los favores y los encuentros",
      "pt-BR": "Os atos, os planetas em que você correu, os favores e os encontros",
    },
    {
      fr: "Le nombre de tournées terminées et ratées",
      en: "The number of runs finished and failed",
      "zh-CN": "完成与失败的巡回次数",
      ru: "Количество завершённых и проваленных заездов",
      es: "El número de recorridos terminados y fallidos",
      "pt-BR": "O número de percursos concluídos e fracassados",
    },
  ],
  notInSaves: [
    {
      fr: "Le temps de jeu, les dates et le lieu où se passe chaque épisode",
      en: "The playtime, the dates and the place where each episode happens",
      "zh-CN": "游戏时间、日期以及每一集发生的地点",
      ru: "Время игры, даты и место действия каждого эпизода",
      es: "El tiempo de juego, las fechas y el lugar donde ocurre cada episodio",
      "pt-BR": "O tempo de jogo, as datas e o lugar onde cada episódio acontece",
    },
    {
      fr: "Les répliques facultatives réellement entendues : une conversation est donnée en entier",
      en: "Which optional lines were heard: a conversation is given whole",
      "zh-CN": "实际听到了哪些可选台词：对话会完整提供",
      ru: "Какие необязательные реплики прозвучали: разговор передаётся целиком",
      es: "Qué frases opcionales se oyeron: la conversación se da entera",
      "pt-BR": "Quais falas opcionais foram ouvidas: a conversa é dada por inteiro",
    },
    {
      fr: "L'ordre des événements, sauf celui des conversations",
      en: "The order of events, except that of the conversations",
      "zh-CN": "事件的先后顺序，对话的顺序除外",
      ru: "Порядок событий, кроме порядка разговоров",
      es: "El orden de los acontecimientos, salvo el de las conversaciones",
      "pt-BR": "A ordem dos acontecimentos, exceto a das conversas",
    },
  ],
  notRead: [
    {
      fr: "Les souvenirs de course (les missions de podracing)",
      en: "The racing memories (the podracing missions)",
      "zh-CN": "竞速回忆（飞梭赛车任务）",
      ru: "Гоночные воспоминания (миссии с гонками на подах)",
      es: "Los recuerdos de carreras (las misiones de vainas)",
      "pt-BR": "As memórias de corrida (as missões de podracing)",
    },
    DEATHS_NOT_SOUGHT,
    LEVEL_NOT_SOUGHT,
  ],
  goodToKnow: [
    {
      fr: "Une seule partie, celle de Shade",
      en: "One playthrough, Shade's",
      "zh-CN": "只有一个进度，即 Shade 的经历",
      ru: "Одно прохождение, за Шейда",
      es: "Una sola partida, la de Shade",
      "pt-BR": "Uma única partida, a de Shade",
    },
    SINGLE_PROLOGUE,
    {
      fr: "Le jeu n'est pas traduit en russe : un récit écrit en russe part des textes anglais",
      en: "The game has no Russian translation: a story written in Russian starts from the English texts",
      "zh-CN": "游戏没有俄语翻译：用俄语写作的故事以英语文本为依据",
      ru: "Игра не переведена на русский: рассказ на русском опирается на английские тексты",
      es: "El juego no está traducido al ruso: un relato escrito en ruso parte de los textos en inglés",
      "pt-BR": "O jogo não tem tradução em russo: uma história escrita em russo parte dos textos em inglês",
    },
  ],
};

import { NO_DIALOGUE, type Coverage } from "../../coverage";

export const MASS_EFFECT_COVERAGE: Coverage = {
  topics: { dialogue: "no", quests: "partly", places: "partly", deaths: "partly", level: "yes", playtime: "yes" },
  told: [
    {
      fr: "Les missions principales et les grandes histoires de l'équipage, avec les textes des jeux, dans le récit et dans le panneau « Quêtes en cours »",
      en: "The main missions and the squad's own large stories, with the games' texts, in the story and in the panel of quests under way",
      "zh-CN": "主线任务和队友的重要故事，使用游戏文本，出现在故事和进行中任务面板里",
      ru: "Основные миссии и большие истории отряда с текстами из игр, в рассказе и на панели текущих заданий",
      es: "Las misiones principales y las grandes historias de la tripulación, con los textos de los juegos, en el relato y en el panel de misiones en curso",
      "pt-BR": "As missões principais e as grandes histórias da tripulação, com os textos dos jogos, na história e no painel de missões em andamento",
    },
    {
      fr: "Les choix importants, l'équipage recruté, loyal ou mort, et les romances",
      en: "The major choices, the squad recruited, loyal or dead, and the romances",
      "zh-CN": "重大抉择、队友的招募、忠诚与死亡，以及恋情",
      ru: "Важные решения, набранный, верный или погибший отряд и романы",
      es: "Las decisiones importantes, la tripulación reclutada, leal o muerta, y los romances",
      "pt-BR": "As escolhas importantes, a tripulação recrutada, leal ou morta, e os romances",
    },
    {
      fr: "La tendance de Shepard, Conciliant ou Pragmatique",
      en: "Whether Shepard leans towards Paragon or Renegade",
      "zh-CN": "薛帕德偏向楷模还是叛逆",
      ru: "Склонность Шепарда к пути героя или отступника",
      es: "La tendencia de Shepard, Virtud o Rebeldía",
      "pt-BR": "A tendência de Shepard, Paragon ou Renegade",
    },
  ],
  notInSaves: [
    NO_DIALOGUE,
    {
      fr: "La fin d'une romance : les sauvegardes ne la disent pas de façon sûre",
      en: "The end of a romance: the saves do not tell it reliably",
      "zh-CN": "恋情的结束：存档没有可靠的记录",
      ru: "Конец романа: сохранения не говорят о нём достоверно",
      es: "El final de un romance: las partidas guardadas no lo indican de forma fiable",
      "pt-BR": "O fim de um romance: os jogos salvos não o indicam de forma confiável",
    },
    {
      fr: "L'issue des missions de Mass Effect 3, dont les textes sont courts : ses épisodes reposent surtout sur les choix",
      en: "The outcome of Mass Effect 3's missions, whose texts are short: its episodes rest mostly on the choices",
      "zh-CN": "《质量效应3》任务的结果，其文本很短：相关剧集主要依据抉择",
      ru: "Исход миссий Mass Effect 3, тексты которых коротки: её эпизоды опираются в основном на решения",
      es: "El desenlace de las misiones de Mass Effect 3, cuyos textos son breves: sus episodios se basan sobre todo en las decisiones",
      "pt-BR": "O desfecho das missões de Mass Effect 3, cujos textos são curtos: seus episódios se baseiam sobretudo nas escolhas",
    },
  ],
  notRead: [
    {
      fr: "Les missions secondaires, les missions N7 et les ressources de guerre",
      en: "The assignments, the N7 missions and the war assets",
      "zh-CN": "支线任务、N7 任务和战争资源",
      ru: "Поручения, миссии N7 и военные ресурсы",
      es: "Los encargos, las misiones N7 y los recursos de guerra",
      "pt-BR": "As tarefas, as missões N7 e os recursos de guerra",
    },
    {
      fr: "Le nom de certains lieux, comme les mondes inexplorés",
      en: "The name of some places, such as the uncharted worlds",
      "zh-CN": "部分地点的名称，例如未勘探的星球",
      ru: "Названия некоторых мест, например неизученных миров",
      es: "El nombre de algunos lugares, como los mundos inexplorados",
      "pt-BR": "O nome de alguns lugares, como os mundos inexplorados",
    },
  ],
  goodToKnow: [
    {
      fr: "Une partie par Shepard, suivie d'un jeu à l'autre",
      en: "One playthrough per Shepard, followed from one game to the next",
      "zh-CN": "每位薛帕德对应一个进度，贯穿各部作品",
      ru: "Одно прохождение на каждого Шепарда, от одной части к другой",
      es: "Una partida por cada Shepard, seguida de un juego a otro",
      "pt-BR": "Uma partida por Shepard, acompanhada de um título ao outro",
    },
    {
      fr: "Un mod peut ajouter des quêtes ou des textes que l'application ne reconnaît pas",
      en: "A mod may add quests or texts the app does not recognize",
      "zh-CN": "模组可能会添加应用无法识别的任务或文本",
      ru: "Мод может добавить задания или тексты, которые приложение не распознает",
      es: "Un mod puede añadir misiones o textos que la aplicación no reconoce",
      "pt-BR": "Um mod pode acrescentar missões ou textos que o aplicativo não reconhece",
    },
  ],
};

import type { Coverage } from "../../coverage";

export const SKYRIM_COVERAGE: Coverage = {
  topics: { dialogue: "yes", quests: "yes", places: "yes", deaths: "partly", level: "yes", playtime: "yes" },
  told: [
    {
      fr: "Les dialogues entendus, avec le nom des personnages",
      en: "The dialogue heard, with the names of the characters",
      "zh-CN": "听到的对话，以及人物的名字",
      ru: "Услышанные диалоги с именами персонажей",
      es: "Los diálogos escuchados, con el nombre de los personajes",
      "pt-BR": "Os diálogos ouvidos, com o nome dos personagens",
    },
    {
      fr: "Les quêtes et leurs objectifs, dans le récit et dans le panneau « Quêtes en cours »",
      en: "The quests and their objectives, in the story and in the panel of quests under way",
      "zh-CN": "任务及其目标，出现在故事和进行中任务面板里",
      ru: "Задания и их цели, в рассказе и на панели текущих заданий",
      es: "Las misiones y sus objetivos, en el relato y en el panel de misiones en curso",
      "pt-BR": "As missões e seus objetivos, na história e no painel de missões em andamento",
    },
    {
      fr: "La mort des personnages à qui tu as parlé, et celle des adversaires que tu as tués quand ils ont un nom à eux",
      en: "The death of characters you talked to, and of the opponents you killed when they have a name of their own",
      "zh-CN": "与你交谈过的人物之死，以及你击杀的有专属名字的对手",
      ru: "Смерть персонажей, с которыми ты говорил, и убитых тобой противников с собственным именем",
      es: "La muerte de los personajes con los que hablaste y la de los adversarios que mataste cuando tienen nombre propio",
      "pt-BR": "A morte dos personagens com quem você falou e a dos adversários que você matou quando têm nome próprio",
    },
  ],
  notInSaves: [
    {
      fr: "Ce qui se passe pendant une exploration sans dialogue : il n'en reste que l'avancée des quêtes, les lieux, le temps de jeu et les victimes qui ont un nom",
      en: "What happens while exploring without dialogue: only the progress of the quests, the places, the playtime and the named victims remain",
      "zh-CN": "没有对话的探索过程：只留下任务进展、地点、游戏时间和有名字的被击杀者",
      ru: "Что происходит при исследовании без диалогов: остаются только ход заданий, места, время игры и жертвы с именем",
      es: "Lo que ocurre durante una exploración sin diálogos: solo quedan el avance de las misiones, los lugares, el tiempo de juego y las víctimas con nombre",
      "pt-BR": "O que acontece em uma exploração sem diálogos: restam apenas o avanço das missões, os lugares, o tempo de jogo e as vítimas com nome",
    },
  ],
  notRead: [
    {
      fr: "Les adversaires ordinaires que tu as tués : ils n'ont pas de nom à eux, et le récit les laisse de côté",
      en: "The ordinary opponents you killed: they have no name of their own, and the story leaves them out",
      "zh-CN": "你击杀的普通敌人：他们没有专属名字，故事不会讲述",
      ru: "Убитые тобой обычные противники: у них нет собственного имени, и рассказ их пропускает",
      es: "Los adversarios corrientes que mataste: no tienen nombre propio y el relato los deja de lado",
      "pt-BR": "Os adversários comuns que você matou: não têm nome próprio, e a história os deixa de fora",
    },
    {
      fr: "Les textes du journal de quêtes : seuls le nom des quêtes et leurs objectifs sont lus",
      en: "The texts of the quest journal: only the names of the quests and their objectives are read",
      "zh-CN": "任务日志的正文：只读取任务名称和目标",
      ru: "Тексты журнала заданий: читаются только названия заданий и их цели",
      es: "Los textos del diario de misiones: solo se leen el nombre de las misiones y sus objetivos",
      "pt-BR": "Os textos do diário de missões: só são lidos o nome das missões e seus objetivos",
    },
  ],
  goodToKnow: [
    {
      fr: "Le mod « Dialogue History » est nécessaire : sans lui, le jeu n'enregistre aucun dialogue",
      en: "The “Dialogue History” mod is needed: without it, the game records no dialogue",
      "zh-CN": "需要安装“Dialogue History”模组：没有它，游戏不会记录任何对话",
      ru: "Нужен мод «Dialogue History»: без него игра не записывает диалоги",
      es: "Se necesita el mod «Dialogue History»: sin él, el juego no registra ningún diálogo",
      "pt-BR": "O mod “Dialogue History” é necessário: sem ele, o jogo não registra nenhum diálogo",
    },
    {
      fr: "Une partie par personnage",
      en: "One playthrough per character",
      "zh-CN": "每个角色对应一个进度",
      ru: "Одно прохождение на персонажа",
      es: "Una partida por personaje",
      "pt-BR": "Uma partida por personagem",
    },
    {
      fr: "Si le jeu efface la dernière sauvegarde d'une session avant que l'application ne l'ait copiée, les quêtes et les morts de cette session manquent",
      en: "When the game erases the last save of a session before the app has copied it, the quests and deaths of that session are missing",
      "zh-CN": "如果游戏在应用备份之前删除了某次游玩的最后一个存档，该次游玩的任务和死亡信息会缺失",
      ru: "Если игра удалит последнее сохранение сеанса до того, как приложение его скопирует, задания и смерти этого сеанса не попадут в рассказ",
      es: "Si el juego borra la última partida guardada de una sesión antes de que la aplicación la copie, faltan las misiones y las muertes de esa sesión",
      "pt-BR": "Se o jogo apagar o último jogo salvo de uma sessão antes que o aplicativo o copie, faltam as missões e as mortes dessa sessão",
    },
  ],
};

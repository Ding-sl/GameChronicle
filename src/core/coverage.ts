/**
 * What the story of a game is told from, and what it leaves out, for the player to read: on
 * the game's page in the app, and in docs/games/, written from here by `npm run game-pages`.
 */
import type { Localized } from "./language";

/** What games are compared on, in docs/games/README.md. */
export const COVERAGE_TOPICS = ["dialogue", "quests", "places", "deaths", "level", "playtime"] as const;
export type CoverageTopic = (typeof COVERAGE_TOPICS)[number];
export type CoverageState = "yes" | "partly" | "no";

/** Short sentences without a final period, one per item. */
export interface Coverage {
  /** For each "no" and "partly", the lists below say what is missing. */
  topics: Record<CoverageTopic, CoverageState>;
  told: Localized[];
  /** What the game does not record, or not found in what it records: the app can do nothing about it. */
  notInSaves: Localized[];
  /** What is there, or may be, and the app does not read. */
  notRead: Localized[];
  /** What it needs, the versions tried, what makes a playthrough. */
  goodToKnow: Localized[];
}

/** For games that overwrite their save. */
export const SINGLE_PROLOGUE: Localized = {
  fr: "Tout ce qui a été joué avant la première copie de l'application tient en un seul épisode, le prologue : le jeu ne garde pas l'historique de ses sauvegardes",
  en: "Everything played before the app's first copy is told as one episode, the prologue: the game keeps no history of its saves",
  "zh-CN": "应用首次备份之前的全部内容合为一集，即序章：游戏不保留存档的历史",
  ru: "Всё, что сыграно до первой копии приложения, рассказано одним эпизодом, прологом: игра не хранит историю своих сохранений",
  es: "Todo lo jugado antes de la primera copia de la aplicación se cuenta en un solo episodio, el prólogo: el juego no conserva el historial de sus partidas guardadas",
  "pt-BR": "Tudo o que foi jogado antes da primeira cópia do aplicativo é contado em um único episódio, o prólogo: o jogo não guarda o histórico de seus jogos salvos",
};

export const STEAM_VERSION_TRIED: Localized = {
  fr: "Seule la version Steam a été essayée",
  en: "Only the Steam version was tried",
  "zh-CN": "仅测试过 Steam 版本",
  ru: "Проверена только версия из Steam",
  es: "Solo se ha probado la versión de Steam",
  "pt-BR": "Somente a versão da Steam foi testada",
};

export const NO_DIALOGUE: Localized = {
  fr: "Les dialogues : aucune réplique n'est citée",
  en: "The dialogue: no line is quoted",
  "zh-CN": "对话：不会引用任何台词",
  ru: "Диалоги: ни одна реплика не цитируется",
  es: "Los diálogos: no se cita ninguna frase",
  "pt-BR": "Os diálogos: nenhuma fala é citada",
};

export const NO_LEVEL: Localized = {
  fr: "Le niveau du personnage : les sauvegardes n'en donnent aucun",
  en: "The character's level: the saves give none",
  "zh-CN": "人物等级：存档中没有记录",
  ru: "Уровень персонажа: в сохранениях его нет",
  es: "El nivel del personaje: las partidas guardadas no dan ninguno",
  "pt-BR": "O nível do personagem: os jogos salvos não dão nenhum",
};

export const LEVEL_NOT_SOUGHT: Localized = {
  fr: "Le niveau du personnage : l'application ne le cherche pas encore dans les sauvegardes",
  en: "The character's level: the app does not look for it in the saves yet",
  "zh-CN": "人物等级：应用尚未在存档中查找",
  ru: "Уровень персонажа: приложение пока не ищет его в сохранениях",
  es: "El nivel del personaje: la aplicación aún no lo busca en las partidas guardadas",
  "pt-BR": "O nível do personagem: o aplicativo ainda não o procura nos jogos salvos",
};

export const DEATHS_NOT_SOUGHT: Localized = {
  fr: "Les morts : l'application ne les cherche pas encore dans les sauvegardes",
  en: "The deaths: the app does not look for them in the saves yet",
  "zh-CN": "死亡信息：应用尚未在存档中查找",
  ru: "Смерти: приложение пока не ищет их в сохранениях",
  es: "Las muertes: la aplicación aún no las busca en las partidas guardadas",
  "pt-BR": "As mortes: o aplicativo ainda não as procura nos jogos salvos",
};

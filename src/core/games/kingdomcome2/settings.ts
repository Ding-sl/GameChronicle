import { joinPath, type Io } from "../../io";
import type { Localized } from "../../language";
import type { SettingField } from "../../types";

/** Names the game in the config and in the data folder: it can never change. */
export const KINGDOM_COME_2_ID = "kingdom-come-2";

export interface KingdomCome2Settings {
  /** Folder of the playthroughs (`playline0`, `playline1`…). */
  saveDir: string;
  /** The game's install folder (archives, for the texts); empty means found through Steam. */
  gameDir: string;
  /** Where the saves are copied. */
  backupRoot: string;
}

export function defaultSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): KingdomCome2Settings {
  return {
    saveDir: joinPath(homeDir, "Saved Games", "kingdomcome2", "saves"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", KINGDOM_COME_2_ID),
  };
}

const FOUND_THROUGH_STEAM: Localized = {
  fr: "détection automatique par Steam",
  en: "found automatically through Steam",
  "zh-CN": "通过 Steam 自动检测",
  ru: "определяется автоматически через Steam",
  es: "detección automática a través de Steam",
  "pt-BR": "detecção automática pela Steam",
};

export function settingFields(defaults: KingdomCome2Settings): SettingField[] {
  return [
    {
      key: "saveDir",
      label: {
        fr: "Dossier des sauvegardes",
        en: "Save folder",
        "zh-CN": "存档文件夹",
        ru: "Папка сохранений",
        es: "Carpeta de partidas guardadas",
        "pt-BR": "Pasta dos jogos salvos",
      },
      help: {
        fr: "Contient un dossier par partie : playline0, playline1…",
        en: "Holds one folder per playthrough: playline0, playline1…",
        "zh-CN": "每个周目对应一个文件夹：playline0、playline1 等。",
        ru: "Содержит по папке на каждое прохождение: playline0, playline1…",
        es: "Contiene una carpeta por partida: playline0, playline1…",
        "pt-BR": "Contém uma pasta por jogo: playline0, playline1…",
      },
      defaultValue: defaults.saveDir,
    },
    {
      key: "gameDir",
      label: {
        fr: "Dossier d'installation du jeu",
        en: "Game install folder",
        "zh-CN": "游戏安装文件夹",
        ru: "Папка установки игры",
        es: "Carpeta de instalación del juego",
        "pt-BR": "Pasta de instalação do jogo",
      },
      help: {
        fr: "Contient Data et Localization ; ses archives donnent les dialogues, le journal et les noms.",
        en: "Holds Data and Localization; its archives give the dialogue, the journal and the names.",
        "zh-CN": "包含 Data 和 Localization，其中的资源包提供对话、日志和名称。",
        ru: "Содержит Data и Localization; из его архивов берутся диалоги, журнал и имена.",
        es: "Contiene Data y Localization; sus archivos dan los diálogos, el diario y los nombres.",
        "pt-BR": "Contém Data e Localization; seus arquivos dão os diálogos, o diário e os nomes.",
      },
      defaultValue: defaults.gameDir,
      defaultDescription: FOUND_THROUGH_STEAM,
    },
    {
      key: "backupRoot",
      label: {
        fr: "Dossier des copies de sécurité",
        en: "Backup folder",
        "zh-CN": "备份文件夹",
        ru: "Папка резервных копий",
        es: "Carpeta de copias de seguridad",
        "pt-BR": "Pasta de cópias de segurança",
      },
      help: {
        fr: "Un sous-dossier par partie y garde chaque sauvegarde, avant que le jeu ne l'efface.",
        en: "Each playthrough gets a subfolder there that keeps every save before the game deletes it.",
        "zh-CN": "每个周目在此有一个子文件夹，在游戏删除之前保存每个存档。",
        ru: "Для каждого прохождения здесь создаётся подпапка, где хранится каждое сохранение, пока игра его не удалила.",
        es: "Cada partida tiene allí una subcarpeta que guarda cada partida guardada antes de que el juego la borre.",
        "pt-BR": "Cada jogo tem ali uma subpasta que guarda cada jogo salvo antes que o jogo o apague.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

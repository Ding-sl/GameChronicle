import { joinPath, type Io } from "../../io";
import type { Localized } from "../../language";
import type { SettingField } from "../../types";

/** Names the game in the config and in the data folder: it can never change. */
export const STARFIELD_ID = "starfield";

export interface StarfieldSettings {
  /** Documents\My Games\Starfield\Saves */
  saveDir: string;
  /** The game's install folder (plugins and texts); empty means found through Steam. */
  gameDir: string;
  /** Where the saves are copied. */
  backupRoot: string;
}

export function defaultSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): StarfieldSettings {
  return {
    saveDir: joinPath(homeDir, "Documents", "My Games", "Starfield", "Saves"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", STARFIELD_ID),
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

export function settingFields(defaults: StarfieldSettings): SettingField[] {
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
        fr: "Contient les fichiers .sfs de tous les personnages.",
        en: "Holds the .sfs files of every character.",
        "zh-CN": "包含所有角色的 .sfs 文件。",
        ru: "Содержит файлы .sfs всех персонажей.",
        es: "Contiene los archivos .sfs de todos los personajes.",
        "pt-BR": "Contém os arquivos .sfs de todos os personagens.",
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
        fr: "Contient Starfield.exe et Data ; les fichiers du jeu donnent les dialogues, le journal et les noms.",
        en: "Holds Starfield.exe and Data; the game's files give the dialogue, the journal and the names.",
        "zh-CN": "包含 Starfield.exe 和 Data，游戏文件提供对话、日志和名称。",
        ru: "Содержит Starfield.exe и Data; из файлов игры берутся диалоги, журнал и имена.",
        es: "Contiene Starfield.exe y Data; los archivos del juego dan los diálogos, el diario y los nombres.",
        "pt-BR": "Contém Starfield.exe e Data; os arquivos do jogo dão os diálogos, o diário e os nomes.",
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
        fr: "Un sous-dossier par personnage y garde chaque sauvegarde, avant que le jeu ne l'efface.",
        en: "Each character gets a subfolder there that keeps every save before the game deletes it.",
        "zh-CN": "每个角色在此有一个子文件夹，在游戏删除之前保存每个存档。",
        ru: "Для каждого персонажа здесь создаётся подпапка, где хранится каждое сохранение, пока игра его не удалила.",
        es: "Cada personaje tiene allí una subcarpeta que guarda cada partida guardada antes de que el juego la borre.",
        "pt-BR": "Cada personagem tem ali uma subpasta que guarda cada jogo salvo antes que o jogo o apague.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

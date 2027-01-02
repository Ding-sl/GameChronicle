import { joinPath, type Io } from "../../io";
import type { Localized } from "../../language";
import type { SettingField } from "../../types";

/** Names the game in the config and in the data folder: it can never change. */
export const BALDURS_GATE_3_ID = "baldurs-gate-3";

export interface BaldursGate3Settings {
  /** Folder of the game's profiles, or any folder below it that holds the saves, or Steam's cloud folder of the game. */
  saveDir: string;
  /** The game's install folder (archives, for the texts); empty means found through Steam. */
  gameDir: string;
  /** Where the saves are copied. */
  backupRoot: string;
}

export function defaultSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): BaldursGate3Settings {
  return {
    saveDir: joinPath(homeDir, "AppData", "Local", "Larian Studios", "Baldur's Gate 3", "PlayerProfiles"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", BALDURS_GATE_3_ID),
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

export function settingFields(defaults: BaldursGate3Settings): SettingField[] {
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
        fr: "Le dossier PlayerProfiles du jeu. Le dossier de Steam Cloud convient aussi : userdata\\<compte>\\1086940\\remote.",
        en: "The game's PlayerProfiles folder. Steam Cloud's folder works too: userdata\\<account>\\1086940\\remote.",
        "zh-CN": "游戏的 PlayerProfiles 文件夹。也可以使用 Steam 云文件夹：userdata\\<账号>\\1086940\\remote。",
        ru: "Папка игры PlayerProfiles. Подходит и папка Steam Cloud: userdata\\<учётная запись>\\1086940\\remote.",
        es: "La carpeta PlayerProfiles del juego. También sirve la de Steam Cloud: userdata\\<cuenta>\\1086940\\remote.",
        "pt-BR": "A pasta PlayerProfiles do jogo. A pasta da Steam Cloud também serve: userdata\\<conta>\\1086940\\remote.",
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
        fr: "Contient Data ; ses archives donnent les dialogues, le journal et les noms.",
        en: "Holds Data; its archives give the dialogue, the journal and the names.",
        "zh-CN": "包含 Data，其中的资源包提供对话、日志和名称。",
        ru: "Содержит Data; из его архивов берутся диалоги, журнал и имена.",
        es: "Contiene Data; sus archivos dan los diálogos, el diario y los nombres.",
        "pt-BR": "Contém Data; seus arquivos dão os diálogos, o diário e os nomes.",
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
        fr: "Un sous-dossier par partie y garde les sauvegardes dont le récit a besoin, avant que le jeu ne les efface.",
        en: "Each playthrough gets a subfolder there that keeps the saves the story needs, before the game deletes them.",
        "zh-CN": "每个周目在此有一个子文件夹，在游戏删除之前保存故事所需的存档。",
        ru: "Для каждого прохождения здесь создаётся подпапка с сохранениями, нужными для рассказа, пока игра их не удалила.",
        es: "Cada partida tiene allí una subcarpeta que guarda las partidas guardadas que el relato necesita, antes de que el juego las borre.",
        "pt-BR": "Cada jogo tem ali uma subpasta que guarda os jogos salvos de que a história precisa, antes que o jogo os apague.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

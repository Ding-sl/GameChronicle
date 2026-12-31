/** Stellar Blade's folders, and what the settings say of them. */
import { joinPath, type Io } from "../../io";
import type { Localized } from "../../language";
import type { SettingField } from "../../types";

export const STELLAR_BLADE_ID = "stellar-blade";

export interface StellarBladeSettings {
  /** The game's `SaveGames` folder (one folder per account inside). */
  saveDir: string;
  /** The game's install folder (archives, for the dialogue and the names); empty means found automatically. */
  gameDir: string;
  /** Where the saves are copied. */
  backupRoot: string;
}

export function defaultStellarBladeSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): StellarBladeSettings {
  return {
    saveDir: joinPath(homeDir, "AppData", "Local", "SB", "Saved", "SaveGames"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", STELLAR_BLADE_ID),
  };
}

const FOUND_AUTOMATICALLY: Localized = {
  fr: "détection automatique par Steam ou parmi les programmes installés",
  en: "found automatically through Steam or among installed programs",
  "zh-CN": "通过 Steam 或已安装的程序自动检测",
  ru: "определяется автоматически через Steam или среди установленных программ",
  es: "detección automática mediante Steam o entre los programas instalados",
  "pt-BR": "detecção automática pela Steam ou entre os programas instalados",
};

export function settingFields(defaults: StellarBladeSettings): SettingField[] {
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
        fr: "Contient un dossier par compte, avec le fichier StellarBladeSave00.sav.",
        en: "Holds one folder per account, with the file StellarBladeSave00.sav.",
        "zh-CN": "每个账号一个文件夹，其中有 StellarBladeSave00.sav 文件。",
        ru: "Содержит по папке на учётную запись, с файлом StellarBladeSave00.sav.",
        es: "Contiene una carpeta por cuenta, con el archivo StellarBladeSave00.sav.",
        "pt-BR": "Contém uma pasta por conta, com o arquivo StellarBladeSave00.sav.",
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
        fr: "Contient SB.exe ; les archives du jeu donnent les dialogues et le nom des quêtes, des boss, des documents et des lieux.",
        en: "Holds SB.exe; the game's archives give the dialogue and the names of quests, bosses, documents and places.",
        "zh-CN": "包含 SB.exe；游戏资源包提供对话以及任务、首领、文件和地点的名称。",
        ru: "Содержит SB.exe; из архивов игры берутся диалоги и названия заданий, боссов, документов и мест.",
        es: "Contiene SB.exe; los archivos del juego dan los diálogos y los nombres de misiones, jefes, documentos y lugares.",
        "pt-BR": "Contém SB.exe; os arquivos do jogo dão os diálogos e os nomes de missões, chefes, documentos e lugares.",
      },
      defaultValue: defaults.gameDir,
      defaultDescription: FOUND_AUTOMATICALLY,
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
        fr: "Un sous-dossier par partie y garde chaque état de la sauvegarde, avant que le jeu ne le remplace.",
        en: "Each game gets a subfolder there that keeps every state of the save before the game replaces it.",
        "zh-CN": "每个存档在此有一个子文件夹，在游戏覆盖之前保存存档的每个状态。",
        ru: "Для каждой игры здесь создаётся подпапка, где хранится каждое состояние сохранения, пока игра его не перезаписала.",
        es: "Cada partida tiene allí una subcarpeta que guarda cada estado de la partida guardada antes de que el juego lo reemplace.",
        "pt-BR": "Cada jogo tem ali uma subpasta que guarda cada estado do jogo salvo antes que o jogo o substitua.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

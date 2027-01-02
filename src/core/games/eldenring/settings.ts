/** Elden Ring's folders, and what the settings say of them. */
import { joinPath, type Io } from "../../io";
import type { SettingField } from "../../types";

export const ELDEN_RING_ID = "elden-ring";

export interface EldenRingSettings {
  /** The game's save folder (one folder per Steam account inside). */
  saveDir: string;
  /** Where the saves are copied. */
  backupRoot: string;
}

export function defaultEldenRingSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): EldenRingSettings {
  return {
    saveDir: joinPath(homeDir, "AppData", "Roaming", "EldenRing"),
    backupRoot: joinPath(dataDir, "backups", ELDEN_RING_ID),
  };
}

export function settingFields(defaults: EldenRingSettings): SettingField[] {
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
        fr: "Contient un dossier par compte Steam, avec le fichier ER0000.sl2 et ceux des mods (ER0000.err, ER0000.co2).",
        en: "Holds one folder per Steam account, with the file ER0000.sl2 and those of the mods (ER0000.err, ER0000.co2).",
        "zh-CN": "每个 Steam 账号一个文件夹，其中有 ER0000.sl2 文件以及模组的文件（ER0000.err、ER0000.co2）。",
        ru: "Содержит по папке на учётную запись Steam, с файлом ER0000.sl2 и файлами модов (ER0000.err, ER0000.co2).",
        es: "Contiene una carpeta por cuenta de Steam, con el archivo ER0000.sl2 y los de los mods (ER0000.err, ER0000.co2).",
        "pt-BR": "Contém uma pasta por conta da Steam, com o arquivo ER0000.sl2 e os dos mods (ER0000.err, ER0000.co2).",
      },
      defaultValue: defaults.saveDir,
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
        fr: "Les sauvegardes y sont copiées quand un personnage a joué, avant que le jeu ne les remplace. Chaque copie pèse 29 Mo et contient tous les personnages.",
        en: "The saves are copied there once a character has been played, before the game replaces them. Each copy takes 29 MB and holds every character.",
        "zh-CN": "角色有新的游玩进度时，存档会复制到此处，以免被游戏覆盖。每份备份占 29 MB，包含所有角色。",
        ru: "Сюда копируются сохранения, когда персонажем играли, пока игра их не перезаписала. Каждая копия занимает 29 МБ и содержит всех персонажей.",
        es: "Las partidas guardadas se copian allí cuando se ha jugado con un personaje, antes de que el juego las reemplace. Cada copia ocupa 29 MB y contiene todos los personajes.",
        "pt-BR": "Os jogos salvos são copiados para lá quando um personagem foi jogado, antes que o jogo os substitua. Cada cópia ocupa 29 MB e contém todos os personagens.",
      },
      defaultValue: defaults.backupRoot,
    },
  ];
}

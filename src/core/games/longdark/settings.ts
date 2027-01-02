/** The Long Dark's folders and options, and what the settings say of them. */
import { SWITCH_ON } from "../../gameSettings";
import { joinPath, type Io } from "../../io";
import type { Localized } from "../../language";
import type { SettingField } from "../../types";

export const LONG_DARK_ID = "the-long-dark";
/** Key of the switch that lets the player's journal notes into the story. */
export const SEND_NOTES = "sendNotes";
export const SEND_NOTES_DEFAULT = SWITCH_ON;

export interface LongDarkSettings {
  /** The game's save folder: the story's saves, with the survival's in `Survival`. */
  saveDir: string;
  /** Install folder (`tld_Data` inside); empty means found through Steam or Windows. */
  gameDir: string;
  /** Where the saves are copied, one folder per partie. */
  backupRoot: string;
}

export function defaultLongDarkSettings({ dataDir, homeDir }: Pick<Io, "dataDir" | "homeDir">): LongDarkSettings {
  return {
    saveDir: joinPath(homeDir, "AppData", "Local", "Hinterland", "TheLongDark"),
    gameDir: "",
    backupRoot: joinPath(dataDir, "backups", LONG_DARK_ID),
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

export function settingFields(defaults: LongDarkSettings): SettingField[] {
  return [
    {
      key: SEND_NOTES,
      kind: "switch",
      label: {
        fr: "Raconter aussi avec mes notes du journal",
        en: "Use my journal notes in the story",
        "zh-CN": "在故事中使用我的日志笔记",
        ru: "Использовать мои записи из журнала в рассказе",
        es: "Usar mis notas del diario en el relato",
        "pt-BR": "Usar minhas anotações do diário na história",
      },
      help: {
        fr: "Ce que tu écris dans le journal du jeu part alors avec le reste de la demande vers le service d'écriture, donc hors de ce PC, sauf si ce service y est installé. Décoche pour qu'aucune note ne soit plus envoyée. Ce choix vaut pour les prochains textes et pour « Tout régénérer » : un épisode déjà écrit d'après une note n'est pas récrit de lui-même, et son texte continue d'accompagner les demandes suivantes.",
        en: "What you write in the game's journal then goes to the writing service with the rest of the request, so it leaves this PC, unless that service runs on it. Untick so that no note is sent any more. This applies to the next texts and to a full regeneration: an episode already written from a note is not rewritten by itself, and its text still goes with later requests.",
        "zh-CN": "你在游戏日志中写下的内容会随请求的其余部分一起发送给撰写服务，因此会离开这台电脑，除非该服务就在本机运行。取消勾选后，不再发送任何笔记。此选项适用于之后撰写的文字和全部重新生成：已根据笔记写成的剧集不会自动重写，其文字仍会随之后的请求发送。",
        ru: "Всё, что ты пишешь в журнале игры, отправляется сервису написания вместе с остальным запросом, то есть покидает этот компьютер, если только сервис не работает на нём самом. Сними флажок, чтобы записи больше не отправлялись. Это касается следующих текстов и полного пересоздания: эпизод, уже написанный по записи, сам не переписывается, и его текст по-прежнему входит в последующие запросы.",
        es: "Lo que escribes en el diario del juego va entonces al servicio de escritura con el resto de la petición, es decir, sale de este PC, salvo que ese servicio funcione en él. Desmárcala para que no se envíe ninguna nota más. Se aplica a los próximos textos y a la regeneración completa: un episodio ya escrito a partir de una nota no se reescribe solo, y su texto sigue acompañando las peticiones siguientes.",
        "pt-BR": "O que você escreve no diário do jogo vai então para o serviço de escrita com o resto do pedido, ou seja, sai deste PC, a menos que o serviço funcione nele. Desmarque para que nenhuma anotação seja mais enviada. Vale para os próximos textos e para a regeneração completa: um episódio já escrito a partir de uma anotação não é reescrito sozinho, e o texto dele continua acompanhando os pedidos seguintes.",
      },
      defaultValue: SEND_NOTES_DEFAULT,
    },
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
        fr: "Le dossier TheLongDark : il contient les sauvegardes de l'histoire et, dans son sous-dossier Survival, celles du mode survie.",
        en: "The TheLongDark folder: it holds the story's saves and, in its Survival subfolder, those of survival mode.",
        "zh-CN": "TheLongDark 文件夹：包含剧情存档，其 Survival 子文件夹中是生存模式的存档。",
        ru: "Папка TheLongDark: в ней сохранения сюжета, а в подпапке Survival — сохранения режима выживания.",
        es: "La carpeta TheLongDark: contiene las partidas de la historia y, en su subcarpeta Survival, las del modo supervivencia.",
        "pt-BR": "A pasta TheLongDark: contém os jogos salvos da história e, na subpasta Survival, os do modo sobrevivência.",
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
        fr: "Contient tld.exe ; les fichiers du jeu donnent le nom des lieux, des blessures, des documents et le texte des missions.",
        en: "Holds tld.exe; the game's files give the names of places, injuries and documents, and the text of the missions.",
        "zh-CN": "包含 tld.exe；游戏文件提供地点、伤病和文件的名称以及任务的文本。",
        ru: "Содержит tld.exe; из файлов игры берутся названия мест, травм и документов и тексты заданий.",
        es: "Contiene tld.exe; los archivos del juego dan el nombre de los lugares, las heridas y los documentos, y el texto de las misiones.",
        "pt-BR": "Contém tld.exe; os arquivos do jogo dão o nome dos lugares, dos ferimentos e dos documentos, e o texto das missões.",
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

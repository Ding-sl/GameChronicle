import type { Coverage } from "./coverage";
import type { Io } from "./io";
import type { Language, Localized } from "./language";

/** One save file, reduced to what the timeline needs. */
export interface SaveInfo {
  /** File name without extension; also the key of its dialogue history. */
  file: string;
  realTimeMs: number;
  /** Time played; absent for games whose saves do not record it. */
  playtimeSec?: number;
  /**
   * `playtimeSec` was worked out by the module, the save being unreadable: it places the save
   * and cuts the sessions, and is never shown as time played.
   */
  isPlaytimeEstimated?: boolean;
  /**
   * For games without playtime: an in-game clock that only moves forward along a
   * playthrough. It stands in for the playtime to drop abandoned branches and reloads.
   */
  gameClockSec?: number;
  /** Character level; absent for games without one. */
  level?: number;
  /** Display name of the place; absent when it has none (start area, technical cell). */
  location?: string;
  /** Its dialogue exists but could not be read. */
  isDialogueUnreadable?: boolean;
}

export interface DialogueLine {
  text: string;
  isPlayer: boolean;
  /** Short origin hint for the model, e.g. "MaleNord · MQ102B". */
  hint?: string;
}

export interface DialogueEntry {
  key: string;
  /** Sortable in-game timestamp. */
  gameTime: number;
  gameDateLabel: string;
  speaker?: string;
  speakerId?: string;
  /** Where the exchange took place, when the game module could name it. */
  location?: string;
  locationId?: string;
  lines: DialogueLine[];
}

/** completed: done; ended: stopped or failed without being completed. */
export type QuestStatus = "active" | "completed" | "ended";

/** A quest of the in-game journal, as recorded in one save. */
export interface Quest {
  /** Stable across saves of a character. */
  id: string;
  name: string;
  status: QuestStatus;
  /** Objectives shown and not done yet (active quests only). */
  objectives: string[];
  /** Language of the name and objectives, when the module knows it: screen readers pick their voice from it. */
  language?: Language;
}

/**
 * One fact of the game's progress recorded in a save (quest started or completed, choice,
 * boss defeated), for games whose saves record progress rather than a journal.
 */
export interface ProgressItem {
  /** Stable across saves of a character: an item is new when its id was not there before. */
  id: string;
  /** One line for the model, in English, with the game's own names in the writing language. */
  text: string;
  /** Longer official text from the game (description, ending summary), when it has one. */
  detail?: string;
  /** Still under way at this save (an ongoing quest), as opposed to a past event. */
  isOngoing?: boolean;
}

/** A character dead in a save: one who has spoken, or a victim of the player worth naming. */
export interface Death {
  /** Stable across saves of a character: a death is new when its id was not there before. */
  id: string;
  name: string;
  /** The save names the player as the killer; otherwise they may not even know of it. */
  isByPlayer: boolean;
  /** Has spoken in the recorded dialogue. */
  hasSpoken: boolean;
}

export interface CharacterSummary {
  id: string;
  name: string;
  /** Absent for games without levels. */
  level?: number;
  /** Place of the latest save; absent when it has no name. */
  location?: string;
  lastPlayedMs: number;
  saveCount: number;
  /** Placeholder run (e.g. a test start never named); listed apart. */
  isProvisional?: boolean;
}

/** Everything a game module extracts for one character. */
export interface CharacterData {
  character: CharacterSummary;
  /** All known saves, in real-time order (live and backed up). */
  saves: SaveInfo[];
  /** Cumulative dialogue history per save file; absent when the save has none. */
  historyBySave: Map<string, DialogueEntry[]>;
  /**
   * The playtime also counts a game before this one, how much of it is not known: that of the
   * first episode is not told.
   */
  isPlaytimeStartUnknown?: boolean;
}

export interface BackupReport {
  copied: number;
  skipped: number;
  backupDir: string;
}

/** What `unneededCopies` finds for one character. */
export interface UnneededCopies {
  /** Files inside the folders of `backupFolders`; each may go without the others. */
  files: string[];
  /**
   * The folder where the game keeps its own saves, in one of `resolveFolders`: the story is
   * compared without them too, and none of `files` may be in it.
   */
  liveSavesDir: string;
}

/** Setting key every game module uses for its backup folder; its other folders are the game's own. */
export const BACKUP_SETTING = "backupRoot";

/** A folder or an option of a game, editable in the settings screen; empty means default. */
export interface SettingField {
  key: string;
  /**
   * An option turned on or off, shown as a checkbox: its value is `SWITCH_ON` or `SWITCH_OFF`
   * (gameSettings.ts). Absent: a folder, typed as text.
   */
  kind?: "switch";
  label: Localized;
  help: Localized;
  defaultValue: string;
  /** Shown instead of `defaultValue` when the default is a behaviour, not a value. */
  defaultDescription?: Localized;
}

export interface GameModule {
  id: string;
  name: string;
  /** One-line description shown on the game tile. */
  tagline: Localized;
  /**
   * What the story is told from and what it leaves out, shown on the game's page and in
   * docs/games/. Every registered game has one.
   */
  coverage?: Coverage;
  settingFields: SettingField[];
  /**
   * The folder in effect for each of `settingFields` (its key), switches aside: the user's, the
   * default or the one found automatically; null when that search found none. It may not exist.
   */
  resolveFolders(io: Io): Promise<Record<string, string | null>>;
  /**
   * Executable names of the running game ("SkyrimSE.exe"). When the game exits while the
   * chronicle is open, the app updates it. Optional.
   */
  processNames?: string[];
  /**
   * Whether the executable at this path, which has one of these names, is this game's. Only needed
   * when another game has one of the same name. Optional.
   */
  isOwnExe?(io: Io, path: string): Promise<boolean>;
  /**
   * Steam app ids of the game, to recognize it among the installed games and find its
   * store images in Steam's cache. Optional.
   */
  steamAppIds?: string[];
  /**
   * Install folder, where one of `processNames` sits; null when not found. Only used for
   * the icon of the game's tile when no launcher gives an image. Optional.
   */
  installDir?(io: Io): Promise<string | null>;
  /**
   * Whether the game seems to be on this PC, from its own folders (saves, install), even
   * outside any launcher. Only reads; false when unsure.
   */
  detect(io: Io): Promise<boolean>;
  listCharacters(io: Io): Promise<CharacterSummary[]>;
  backup(io: Io, characterId: string): Promise<BackupReport>;
  /**
   * The folders `backup` created, one per character, directly inside the backup folder;
   * nothing else in it. Offered for deletion with the game.
   */
  backupFolders(io: Io): Promise<string[]>;
  /**
   * The copies this character's story does without, for good: `backup` never makes them again,
   * and no episode, quest, death nor place depends on them, whether the game still has its own
   * saves or not. The core checks it before offering to remove them (cleanup.ts). Throws when
   * the story cannot be compared. A save it cannot read, the game's own above all, is never one
   * the game no longer has: it throws, or calls `warn()`, and all the copies then stay. The names
   * of the copies must be known to `src-tauri/src/copies.rs`. Optional: without it, every copy
   * is needed. `language`: as in `loadCharacter`, for games whose texts are needed to tell.
   */
  unneededCopies?(io: Io, characterId: string, language: Language): Promise<UnneededCopies>;
  /**
   * `language`: of the dialogue, for games whose texts come from the game in every
   * language rather than from the saves; the others ignore it.
   */
  loadCharacter(io: Io, characterId: string, language?: Language): Promise<CharacterData>;
  /**
   * Quest journal recorded in each of these saves (`SaveInfo.file`); saves it cannot read
   * are left out. `language`: of the quests, for games whose texts come in every language;
   * the others ignore it. Optional: games without a readable journal omit it.
   */
  readJournals?(
    io: Io,
    characterId: string,
    saveFiles: string[],
    language: Language,
  ): Promise<Map<string, Quest[]>>;
  /**
   * Progress recorded in each of these saves, with the game's texts in `language`; saves it
   * cannot read are left out, which keeps their episodes from being written. Optional: for games whose saves record progress as facts
   * rather than as a journal.
   */
  readProgress?(
    io: Io,
    characterId: string,
    saveFiles: string[],
    language: Language,
  ): Promise<Map<string, ProgressItem[]>>;
  /**
   * Characters dead in each of these saves; saves it cannot read are left out. Optional: for
   * games that tell it neither in their progress nor in their journal.
   */
  readDeaths?(io: Io, characterId: string, saveFiles: string[]): Promise<Map<string, Death[]>>;
}

import {
  Eye,
  EyeOff,
  FolderOpen,
  ListX,
  MessageSquarePlus,
  Power,
  PowerOff,
  SlidersHorizontal,
  Trash2,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { GameSort } from "../core/appearance";
import type { ArtworkIdentity } from "../core/games/artwork";
import { comparableName, type InstalledGame } from "../core/games/installed";
import { sortGames } from "../core/gameOrder";
import type { GameModule } from "../core/types";
import { NO_MODULE } from "./GameArt";
import type { Messages } from "./i18n";

/** What the scan at launch found; null while it runs. */
export interface HubScan {
  /** Supported games found on this PC (launchers, Windows, or their own folders). */
  detected: Set<string>;
  /** Supported games found for the first time. */
  newIds: Set<string>;
  /** How a launcher or Windows knows each supported game found, by module id. */
  installs: Map<string, InstalledGame>;
  /** The names launchers and Windows give to their copies. */
  supportedNames: string[];
  /** Installed games the app cannot read. */
  unsupported: string[];
  /** How a launcher or Windows knows each of them, by name. */
  unsupportedInstalls: Map<string, InstalledGame>;
}

export type Tab = "enabled" | "available" | "unsupported" | "removed";
export const TABS: Tab[] = ["enabled", "available", "unsupported", "removed"];

export interface Action {
  icon: LucideIcon;
  label: string;
  /** Accessible name, starting with the label. */
  name: string;
  onClick: (from: HTMLElement) => void;
  isDanger?: boolean;
  hasDialog?: boolean;
}

/** One game on a screen of the hub: a tile, a table row, a sidebar item and a page. */
export interface Entry {
  /** The module id, or `name:<name>` for a game known only from the scan. */
  key: string;
  name: string;
  tab: Tab;
  module?: GameModule;
  art: ArtworkIdentity;
  install?: InstalledGame;
  /** Install folder found on the disk, for "Ouvrir dans l'explorateur". */
  folder?: string;
  /** Small line under the title: "Pas trouvé sur ce PC", "supprimé", "masqué". */
  note?: string;
  isNew?: boolean;
  actions: Action[];
}

export const nameKey = (name: string) => `name:${name}`;

/** Element id of the control that opens a game: `game-<module id>`, or `game-n-<name>`. */
export function entryDomId(entry: Entry): string {
  if (entry.module) return `game-${entry.module.id}`;
  return `game-n-${entry.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}`;
}

export interface HubData {
  games: GameModule[];
  enabled: string[];
  /** Supported games deleted from the hub. */
  removed: string[];
  /** Unsupported game names the user hid. */
  hiddenNames: string[];
  scan: HubScan | null;
  /** Install folders found on the disk, by entry key. */
  folders: ReadonlyMap<string, string>;
}

export interface HubHandlers {
  onOpenSettings: (game: GameModule, from: HTMLElement) => void;
  onSetEnabled: (game: GameModule, isEnabled: boolean) => void;
  onRestore: (game: GameModule) => void;
  onSetNameHidden: (name: string, isHidden: boolean) => void;
  /** Forgets a game folder added by hand. */
  onForgetGame: (folder: string, name: string) => void;
  onAskDelete: (game: GameModule) => void;
  /** Asks, on GitHub, for an unsupported game. */
  onAskSupport: (entry: Entry) => void;
  onOpenFolder: (folder: string, name: string) => void;
  /** Runs a change that moves the game to another screen, then announces `message`. */
  perform: (entry: Entry, change: () => void, message: string) => void;
}

/** The games of each screen, in the modules' and the scan's order, with their actions. */
export function buildEntries(data: HubData, handlers: HubHandlers, t: Messages): Record<Tab, Entry[]> {
  const { games, enabled, removed, hiddenNames, scan, folders } = data;
  const g = t.games;

  /** "Ouvrir dans l'explorateur", first of the actions, only when the folder exists. */
  const folderAction = (key: string, name: string): Action[] => {
    const folder = folders.get(key);
    if (!folder) return [];
    return [
      {
        icon: FolderOpen,
        label: g.openFolder,
        name: g.openFolderAria(name),
        onClick: () => handlers.onOpenFolder(folder, name),
      },
    ];
  };
  const deleteAction = (game: GameModule): Action => ({
    icon: Trash2,
    label: g.delete,
    name: g.deleteAria(game.name),
    onClick: () => handlers.onAskDelete(game),
    isDanger: true,
    hasDialog: true,
  });
  const moduleEntry = (game: GameModule, tab: Tab, rest: Partial<Entry>, actions: (entry: Entry) => Action[]) => {
    const entry: Entry = {
      key: game.id,
      name: game.name,
      tab,
      module: game,
      art: game,
      install: scan?.installs.get(game.id),
      folder: folders.get(game.id),
      actions: [],
      ...rest,
    };
    entry.actions = [...folderAction(game.id, game.name), ...actions(entry)];
    return entry;
  };
  const nameEntry = (name: string, tab: Tab, rest: Partial<Entry>, actions: (entry: Entry) => Action[]) => {
    const key = nameKey(name);
    const entry: Entry = {
      key,
      name,
      tab,
      art: NO_MODULE,
      install: scan?.unsupportedInstalls.get(name),
      folder: folders.get(key),
      actions: [],
      ...rest,
    };
    entry.actions = [...folderAction(key, name), ...actions(entry)];
    return entry;
  };

  const shown = games.filter((game) => !removed.includes(game.id));
  /** Names of the supported games, theirs and the launchers': one hidden before the app could read it has its own entry. */
  const supportedNames = new Set([...games.map(({ name }) => name), ...(scan?.supportedNames ?? [])].map(comparableName));
  return {
    enabled: shown
      .filter((game) => enabled.includes(game.id))
      .map((game) =>
        moduleEntry(game, "enabled", {}, (entry) => [
          {
            icon: SlidersHorizontal,
            label: t.characters.gameSettings,
            name: g.settingsAria(game.name),
            onClick: (from) => handlers.onOpenSettings(game, from),
          },
          {
            icon: PowerOff,
            label: g.disable,
            name: g.disableAria(game.name),
            onClick: () => handlers.perform(entry, () => handlers.onSetEnabled(game, false), g.disabledAnnounce(game.name)),
          },
          deleteAction(game),
        ]),
      ),
    available: shown
      .filter((game) => !enabled.includes(game.id))
      .map((game) =>
        moduleEntry(
          game,
          "available",
          {
            isNew: scan?.newIds.has(game.id),
            note: scan && !scan.detected.has(game.id) ? g.notFound : undefined,
          },
          (entry) => [
            {
              icon: Power,
              label: g.enable,
              name: g.enableAria(game.name),
              onClick: () => handlers.perform(entry, () => handlers.onSetEnabled(game, true), g.enabledAnnounce(game.name)),
            },
            deleteAction(game),
          ],
        ),
      ),
    unsupported: (scan?.unsupported ?? [])
      .filter((name) => !hiddenNames.includes(name))
      .map((name) =>
        nameEntry(name, "unsupported", {}, (entry) => {
          const request: Action = {
            icon: MessageSquarePlus,
            label: g.request,
            name: g.requestAria(name),
            onClick: () => handlers.onAskSupport(entry),
            hasDialog: true,
          };
          const added = entry.install?.source === "manual" ? entry.install.installDir : undefined;
          // A game added by hand is forgotten rather than hidden.
          if (added) {
            return [
              request,
              {
                icon: ListX,
                label: g.forget,
                name: g.forgetAria(name),
                onClick: () => handlers.perform(entry, () => handlers.onForgetGame(added, name), g.forgottenAnnounce(name)),
              },
            ];
          }
          return [
            request,
            {
              icon: EyeOff,
              label: g.hide,
              name: g.hideAria(name),
              onClick: () => handlers.perform(entry, () => handlers.onSetNameHidden(name, true), g.hiddenAnnounce(name)),
            },
          ];
        }),
      ),
    removed: [
      ...games
        .filter((game) => removed.includes(game.id))
        .map((game) =>
          moduleEntry(game, "removed", { note: g.removedKind }, (entry) => [
            {
              icon: Undo2,
              label: g.restore,
              name: g.restoreAria(game.name),
              onClick: () => handlers.perform(entry, () => handlers.onRestore(game), g.restoredAnnounce(game.name)),
            },
          ]),
        ),
      ...hiddenNames
        // A copy the app still cannot read, such as another edition, keeps its line here.
        .filter((name) => scan?.unsupported.includes(name) || !supportedNames.has(comparableName(name)))
        .map((name) =>
          nameEntry(name, "removed", { note: g.hiddenKind }, (entry) => [
            {
              icon: Eye,
              label: g.show,
              name: g.showAria(name),
              onClick: () => handlers.perform(entry, () => handlers.onSetNameHidden(name, false), g.shownAnnounce(name)),
            },
          ]),
        ),
    ],
  };
}

/** Each screen's games in the chosen order. */
export function sortEntries(
  lists: Record<Tab, Entry[]>,
  sort: GameSort,
  language: string,
  dates: ReadonlyMap<string, number>,
): Record<Tab, Entry[]> {
  return Object.fromEntries(TABS.map((tab) => [tab, sortGames(lists[tab], sort, language, dates)])) as Record<
    Tab,
    Entry[]
  >;
}

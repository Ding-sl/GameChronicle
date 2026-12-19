import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { GAME_SORTS, type GameSort, type IconSize, type TileStyle } from "../core/appearance";
import { folderModifiedMs, lastPlayedMs } from "../core/gameOrder";
import { Plus } from "lucide-react";
import { installFolder, type ManualGame } from "../core/games/installed";
import type { Io } from "../core/io";
import type { GameModule } from "../core/types";
import { AddGameDialog } from "./AddGameDialog";
import { DeleteGameDialog } from "./DeleteGameDialog";
import { EntryActions } from "./EntryActions";
import { GameArt } from "./GameArt";
import { GameDetail } from "./GameDetail";
import { GameView } from "./GameView";
import { Loading } from "./Loading";
import { RequestGameDialog } from "./RequestGameDialog";
import {
  buildEntries,
  entryDomId,
  nameKey,
  sortEntries,
  TABS,
  type Entry,
  type HubHandlers,
  type HubScan,
  type Tab,
} from "./hubEntries";
import { errorText } from "./i18n";
import { useI18n } from "./i18n/context";

export type { HubScan } from "./hubEntries";

/**
 * Where the games screen is: the grid (or table) of one tab, or a game opened from a tab,
 * with its page or one of its chronicles. `returnKey`: the game whose control gets the
 * focus back on the grid.
 */
export type HubView =
  | { kind: "grid"; tab?: Tab; returnKey?: string }
  | { kind: "game"; tab: Tab; key: string; characterId?: string };

interface Props {
  io: Io;
  games: GameModule[];
  enabled: string[];
  /** Supported games deleted from the hub. */
  removed: string[];
  /** Unsupported game names the user hid. */
  hiddenNames: string[];
  scan: HubScan | null;
  tileStyle: TileStyle;
  iconSize: IconSize;
  gameSort: GameSort;
  /** The partie opened last, per game. */
  lastCharacter: Record<string, string>;
  view: HubView;
  /** A chronicle is being written: navigation waits. */
  isBusy: boolean;
  onView: (view: HubView) => void;
  onSort: (sort: GameSort) => void;
  /** Opens the game's own settings; `from` gets the focus back. */
  onOpenSettings: (game: GameModule, from: HTMLElement) => void;
  onSetEnabled: (game: GameModule, isEnabled: boolean) => void;
  /** Sends the game's data to the recycle bin and removes it from the hub. */
  onDelete: (game: GameModule, withBackups: boolean) => Promise<void>;
  onRestore: (game: GameModule) => void;
  onSetNameHidden: (name: string, isHidden: boolean) => void;
  /** Records a game folder added by hand and scans again; resolves with the new scan. */
  onAddGame: (game: ManualGame) => Promise<HubScan>;
  /** Forgets a game folder added by hand. */
  onForgetGame: (folder: string, name: string) => void;
  onOpenChronicle: (game: GameModule, characterId: string) => void;
  renderChronicle: (game: GameModule, characterId: string) => ReactNode;
}

const tabId = (tab: Tab) => `hub-tab-${tab}`;
const PANEL_ID = "hub-panel";
const PX_PER_REM = 16;

/**
 * The games screen: a menu of four screens (enabled, available, unsupported, and removed or
 * hidden games, the last only when it has some), each a grid of tiles or a table. Choosing
 * a game opens it beside the games of its screen.
 */
export function GameHub(props: Props) {
  const { io, games, enabled, removed, hiddenNames, scan, iconSize, gameSort, view, onView } = props;
  const { language, t } = useI18n();
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<GameModule | null>(null);
  const [requesting, setRequesting] = useState<Entry | null>(null);
  /** "Ajouter un jeu": the folder picked, while its name is asked. */
  const [addingFolder, setAddingFolder] = useState<string | null>(null);
  /** Grid: position of the game that just left the screen; the one now there gets the focus. */
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  /** Game view: its page takes the focus (opened from the grid, or after an action). */
  const [shouldFocusHeading, setShouldFocusHeading] = useState(false);
  const [folders, setFolders] = useState<Map<string, string>>(new Map());
  const [dates, setDates] = useState<Map<string, number>>(new Map());
  const panel = useRef<HTMLDivElement>(null);

  // Install folders, for "Ouvrir dans l'explorateur", the game pages and the dates.
  useEffect(() => {
    if (!io.openFolder) return;
    let isCurrent = true;
    const lookups: Promise<[string, string | null]>[] = [
      ...games.map(async (game): Promise<[string, string | null]> => [
        game.id,
        await installFolder(io, scan?.installs.get(game.id), game),
      ]),
      ...[...(scan?.unsupportedInstalls ?? [])].map(async ([name, install]): Promise<[string, string | null]> => [
        nameKey(name),
        await installFolder(io, install),
      ]),
    ];
    Promise.all(lookups)
      .then((found) => {
        if (isCurrent) setFolders(new Map(found.filter((e): e is [string, string] => e[1] !== null)));
      })
      .catch((e: unknown) => console.warn("Install folders not checked", e));
    return () => {
      isCurrent = false;
    };
  }, [io, games, scan]);

  // Last played: only read when the games are sorted by it.
  useEffect(() => {
    if (gameSort !== "recent") return;
    let isCurrent = true;
    const lookups: Promise<[string, number | null]>[] = [
      ...games.map(async (game): Promise<[string, number | null]> => [
        game.id,
        await lastPlayedMs(io, game).catch(() => null),
      ]),
      ...[...folders]
        .filter(([key]) => key.startsWith("name:"))
        .map(async ([key, folder]): Promise<[string, number | null]> => [key, await folderModifiedMs(io, folder)]),
    ];
    Promise.all(lookups)
      .then((found) => {
        if (isCurrent) setDates(new Map(found.filter((e): e is [string, number] => e[1] !== null)));
      })
      .catch((e: unknown) => console.warn("Last played dates not read", e));
    return () => {
      isCurrent = false;
    };
  }, [io, games, folders, gameSort]);

  const openFolder = (folder: string, name: string) => {
    setError("");
    io.openFolder?.(folder).catch((e: unknown) => {
      console.warn("Install folder not opened", e);
      setError(t.games.openFolderFailed(name));
    });
  };

  /** Grid: the next game gets the focus. Game view: the page follows the game to its new screen. */
  const settle = (index: number) => {
    if (view.kind === "grid") setFocusIndex(index);
    else setShouldFocusHeading(true);
  };

  const handlers: HubHandlers = {
    onOpenSettings: props.onOpenSettings,
    onSetEnabled: props.onSetEnabled,
    onRestore: props.onRestore,
    onSetNameHidden: props.onSetNameHidden,
    onForgetGame: props.onForgetGame,
    onAskDelete: setDeleting,
    onAskSupport: setRequesting,
    onOpenFolder: openFolder,
    perform: (entry, change, message) => {
      const index = lists[entry.tab].findIndex((e) => e.key === entry.key);
      change();
      setAnnounce(message);
      settle(Math.max(0, index));
    },
  };
  const lists = sortEntries(
    buildEntries({ games, enabled, removed, hiddenNames, scan, folders }, handlers, t),
    gameSort,
    language,
    dates,
  );

  const deleteGame = async (game: GameModule, withBackups: boolean) => {
    const from = view.kind === "game" ? view.tab : current;
    const index = lists[from].findIndex((e) => e.key === game.id);
    await props.onDelete(game, withBackups);
    setDeleting(null);
    setAnnounce(t.games.deletedAnnounce(game.name));
    settle(Math.max(0, index));
  };

  /** "Ajouter un jeu": the folder first (Windows' picker), then its name. */
  const pickGameFolder = () => {
    setError("");
    io.pickFolder?.().then(
      (folder) => folder && setAddingFolder(folder),
      (e: unknown) => {
        console.warn("Folder picker failed", e);
        setError(errorText(t, e));
      },
    );
  };

  /** The game shows where it went: its screen, focus on it, when it is an unsupported one. */
  const addGame = async (game: ManualGame) => {
    const found = await props.onAddGame(game);
    setAddingFolder(null);
    const isUnsupported = found.unsupported.includes(game.name) && !hiddenNames.includes(game.name);
    setAnnounce(isUnsupported ? t.games.addedAnnounce(game.name) : t.games.addedSupported(game.name));
    if (isUnsupported) onView({ kind: "grid", tab: "unsupported", returnKey: nameKey(game.name) });
  };

  const removedCount = lists.removed.length;
  const tabs = TABS.filter((tb) => tb !== "removed" || removedCount > 0);
  const label: Record<Tab, string> = {
    enabled: t.games.enabled(lists.enabled.length),
    available: t.games.available(lists.available.length),
    unsupported: scan ? t.games.unsupported(lists.unsupported.length) : t.games.unsupportedTab,
    removed: t.games.removed(removedCount),
  };
  const gridTab = view.kind === "grid" ? view.tab : undefined;
  const current: Tab =
    gridTab && tabs.includes(gridTab) ? gridTab : lists.enabled.length > 0 ? "enabled" : "available";

  // Game view: the game followed to its new screen after an action, or back to the grid
  // when it is gone from every screen.
  const viewKey = view.kind === "game" ? view.key : null;
  const viewTab = view.kind === "game" ? view.tab : null;
  const home = TABS.find((tb) => lists[tb].some((e) => e.key === viewKey));
  useEffect(() => {
    if (viewKey === null || viewTab === null || home === viewTab) return;
    onView(home ? { kind: "game", tab: home, key: viewKey } : { kind: "grid", tab: viewTab });
  }, [viewKey, viewTab, home, onView]);

  const onHeadingFocused = useCallback(() => setShouldFocusHeading(false), []);
  const onFocusDone = useCallback(() => setFocusIndex(null), []);

  const open = (entry: Entry) => {
    setShouldFocusHeading(true);
    onView({ kind: "game", tab: entry.tab, key: entry.key });
  };

  const style = { "--game-icon": `${iconSize / PX_PER_REM}rem` } as CSSProperties;

  const shared = (
    <>
      <p className="sr-only" role="status">{announce}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <DeleteGameDialog io={io} game={deleting} onCancel={() => setDeleting(null)} onConfirm={deleteGame} />
      <RequestGameDialog io={io} entry={requesting} onClose={() => setRequesting(null)} />
      <AddGameDialog folder={addingFolder} onCancel={() => setAddingFolder(null)} onConfirm={addGame} />
    </>
  );

  if (view.kind === "game") {
    const entry = lists[view.tab].find((e) => e.key === view.key);
    if (!entry) return <section className="hub" style={style}>{shared}</section>;
    const game = entry.module;
    const chronicleId = entry.tab === "enabled" && game ? view.characterId : undefined;
    return (
      <section className="hub" style={style}>
        {shared}
        <GameView
          io={io}
          tabLabel={label[view.tab]}
          entries={lists[view.tab]}
          selected={entry}
          isLocked={props.isBusy}
          hasChronicle={chronicleId !== undefined}
          onSelect={(next) => onView({ kind: "game", tab: view.tab, key: next.key })}
          onAllGames={() => onView({ kind: "grid", tab: view.tab, returnKey: view.key })}
        >
          {game && chronicleId ? (
            props.renderChronicle(game, chronicleId)
          ) : (
            <GameDetail
              io={io}
              entry={entry}
              defaultId={game ? props.lastCharacter[game.id] : undefined}
              shouldFocusHeading={shouldFocusHeading}
              onHeadingFocused={onHeadingFocused}
              onOpenChronicle={(characterId) => game && props.onOpenChronicle(game, characterId)}
            />
          )}
        </GameView>
      </section>
    );
  }

  return (
    <section className="hub" style={style}>
      {shared}
      <HubGrid
        {...props}
        lists={lists}
        tabs={tabs}
        label={label}
        current={current}
        panel={panel}
        focusIndex={focusIndex}
        onFocusDone={onFocusDone}
        onOpen={open}
        onPickGameFolder={io.pickFolder && scan ? pickGameFolder : undefined}
      />
    </section>
  );
}

interface GridProps extends Props {
  lists: Record<Tab, Entry[]>;
  tabs: Tab[];
  label: Record<Tab, string>;
  current: Tab;
  panel: React.RefObject<HTMLDivElement | null>;
  focusIndex: number | null;
  onFocusDone: () => void;
  onOpen: (entry: Entry) => void;
  /** "Ajouter un jeu", last of every screen; absent while the scan runs or outside the app. */
  onPickGameFolder?: () => void;
}

/** One screen of the hub as tiles or table rows, under the tabs and the sort menu. */
function HubGrid(props: GridProps) {
  const { io, lists, tabs, label, current, panel, focusIndex, scan, tileStyle, view, gameSort, onFocusDone, onView } =
    props;
  const { t } = useI18n();
  const list = lists[current];
  const tab = view.kind === "grid" ? view.tab : undefined;
  const returnKey = view.kind === "grid" ? view.returnKey : undefined;

  // After an action: the game now at the same place, else the last one, else the menu.
  useEffect(() => {
    if (focusIndex === null) return;
    onFocusDone();
    if (tab !== undefined && tab !== current) {
      // "Retirés" emptied: it is gone, back on the first screen.
      onView({ kind: "grid", tab: current });
      document.getElementById(tabId(current))?.focus();
      return;
    }
    const items = panel.current?.querySelectorAll<HTMLElement>("[data-entry]") ?? [];
    const item = items[Math.min(focusIndex, items.length - 1)];
    const target = item?.querySelector<HTMLElement>("[data-primary], button") ?? document.getElementById(tabId(current));
    target?.focus();
  }, [focusIndex, current, tab, panel, onFocusDone, onView]);

  // Back from a game: its control on the grid gets the focus.
  useEffect(() => {
    if (!returnKey) return;
    const item = panel.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(returnKey)}"] [data-primary]`);
    (item ?? document.getElementById(tabId(current)))?.focus();
  }, [returnKey, current, panel]);

  // Tabs pattern: arrows, Home and End move between screens and show them.
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = tabs.indexOf(current);
    const moves: Record<string, Tab> = {
      ArrowRight: tabs[(i + 1) % tabs.length],
      ArrowLeft: tabs[(i - 1 + tabs.length) % tabs.length],
      Home: tabs[0],
      End: tabs[tabs.length - 1],
    };
    const next = moves[e.key];
    if (!next) return;
    e.preventDefault();
    onView({ kind: "grid", tab: next });
    document.getElementById(tabId(next))?.focus();
  };

  const help: Partial<Record<Tab, string>> = {
    available: t.games.availableHelp,
    unsupported: t.games.unsupportedHelp,
    removed: t.games.removedHelp,
  };
  const empty: Record<Tab, string> = {
    enabled: t.games.noneEnabled,
    available: t.games.noneAvailable,
    unsupported: t.games.noneUnsupported,
    removed: "",
  };

  const tile = (entry: Entry) => (
    <li key={entry.key} className="game-card" data-entry={entry.key}>
      <button id={entryDomId(entry)} className="tile" onClick={() => props.onOpen(entry)} data-primary>
        <span className="tile-art">
          <GameArt io={io} game={entry.art} name={entry.name} kind="banner" install={entry.install} />
          {entry.isNew && <span className="badge tile-badge">{t.games.isNew}</span>}
        </span>
        <span className="tile-text">
          <span className="tile-title">{entry.name}</span>
          {entry.note && <span className="muted">{entry.note}</span>}
        </span>
      </button>
      {/* Over the image, shown on hover and on keyboard focus. */}
      <div className="tile-actions">
        <EntryActions entry={entry} />
      </div>
    </li>
  );

  const row = (entry: Entry) => (
    <li key={entry.key} className="game-row" data-entry={entry.key}>
      <GameArt io={io} game={entry.art} name={entry.name} kind="icon" install={entry.install} />
      <span className="tile-text">
        <button id={entryDomId(entry)} className="link tile-title" onClick={() => props.onOpen(entry)} data-primary>
          {entry.name}
        </button>
        {(entry.note || entry.isNew) && (
          <span>
            {entry.isNew && <span className="badge">{t.games.isNew}</span>}
            {entry.isNew && entry.note && " "}
            {entry.note && <span className="muted">{entry.note}</span>}
          </span>
        )}
      </span>
      <div className="row-actions">
        <EntryActions entry={entry} />
      </div>
    </li>
  );

  // "Ajouter un jeu": last of the screen, outside the sort, drawn like a game.
  const onPick = props.onPickGameFolder;
  const addGame =
    onPick &&
    (tileStyle === "table" ? (
      <li className="game-row add-game">
        <span className="game-art is-icon add-game-art" aria-hidden="true"><Plus /></span>
        <span className="tile-text">
          <button id="add-game" className="link tile-title" onClick={onPick} aria-haspopup="dialog">
            {t.games.addGame}
          </button>
        </span>
      </li>
    ) : (
      <li className="game-card add-game">
        <button id="add-game" className="tile" onClick={onPick} aria-haspopup="dialog">
          <span className="tile-art">
            <span className="game-art is-banner add-game-art" aria-hidden="true"><Plus /></span>
          </span>
          <span className="tile-text">
            <span className="tile-title">{t.games.addGame}</span>
            <span className="muted">{t.games.addGameHint}</span>
          </span>
        </button>
      </li>
    ));

  return (
    <>
      {/* The menu says where we are; the page keeps one heading for screen readers. */}
      <h1 className="sr-only" tabIndex={-1}>{t.games.title}</h1>

      <div className="hub-bar">
        <div className="hub-tabs" role="tablist" aria-label={t.games.tabsLabel}>
          {tabs.map((tb) => (
            <button
              key={tb}
              id={tabId(tb)}
              role="tab"
              aria-selected={tb === current}
              aria-controls={PANEL_ID}
              tabIndex={tb === current ? 0 : -1}
              onClick={() => onView({ kind: "grid", tab: tb })}
              onKeyDown={onTabKey}
            >
              {label[tb]}
            </button>
          ))}
        </div>
        <label className="hub-sort">
          <span>{t.games.sortLabel}</span>
          <select value={gameSort} onChange={(e) => props.onSort(e.target.value as GameSort)}>
            {GAME_SORTS.map((sort) => (
              <option key={sort} value={sort}>{t.games.sorts[sort]}</option>
            ))}
          </select>
        </label>
      </div>

      <div
        ref={panel}
        id={PANEL_ID}
        role="tabpanel"
        aria-labelledby={tabId(current)}
        tabIndex={list.length === 0 ? 0 : undefined}
      >
        {current === "available" && lists.enabled.length === 0 && <p>{t.games.welcome}</p>}
        {help[current] && <p className="muted">{help[current]}</p>}
        {list.length === 0 &&
          (current === "unsupported" && !scan ? (
            <Loading text={t.games.scanning} />
          ) : (
            <p className="muted">{empty[current]}</p>
          ))}
        {(list.length > 0 || addGame) && (
          <ul className={tileStyle === "table" ? "game-rows" : "tiles"}>
            {list.map(tileStyle === "table" ? row : tile)}
            {addGame}
          </ul>
        )}
      </div>
    </>
  );
}

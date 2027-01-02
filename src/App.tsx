import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  enabledGameIds,
  isAutoUpdated,
  newGameIds,
  withAutoUpdate,
  withGameEnabled,
  withGameRemoved,
  withGameRestored,
  withGamesSeen,
  withInstalledGameHidden,
  withManualGameAdded,
  withManualGameRemoved,
} from "./core/activation";
import { resolveAppearance, type GameSort } from "./core/appearance";
import { createGames } from "./core/games";
import { classifyInstalledGames, scanInstalledGames, type ManualGame } from "./core/games/installed";
import type { Io } from "./core/io";
import { matchLanguage, resolveLanguages } from "./core/language";
import { noticeSettings } from "./core/notices";
import { deleteGameData } from "./core/removal";
import { resolveWriter, type ServiceId } from "./core/services";
import { loadConfig, saveConfig, type AppConfig } from "./core/store";
import type { GameModule } from "./core/types";
import { createTauriIo } from "./io/tauriIo";
import { onTrayAction, quitApp, setTray, setTrayTooltip, showWindow } from "./io/tray";
import { BackgroundBar, type HeldBy } from "./ui/BackgroundBar";
import { BottomNav, type NavEntry } from "./ui/BottomNav";
import { ChronicleScreen } from "./ui/ChronicleScreen";
import { DiagnosticsScreen } from "./ui/DiagnosticsScreen";
import { GameHub, type HubScan, type HubView } from "./ui/GameHub";
import { GameSettingsScreen } from "./ui/GameSettingsScreen";
import { I18nProvider } from "./ui/i18n/context";
import { errorText, MESSAGES, systemLanguages } from "./ui/i18n";
import { Loading } from "./ui/Loading";
import { OPEN_DIAGNOSTICS_ID, SettingsScreen } from "./ui/SettingsScreen";
import { Modal } from "./ui/Modal";
import { SetupScreen } from "./ui/SetupScreen";
import {
  backgroundStatusText,
  useBackgroundUpdates,
  type ChronicleHandle,
  type ProgressStatus,
} from "./ui/useBackgroundUpdates";
import { useAppearance } from "./ui/useAppearance";
import type { NoticeTarget } from "./ui/updateNotice";
import { useUpdateNotices } from "./ui/useUpdateNotices";

/** Screens shown over the current one, which stays mounted (hidden) underneath. */
type Overlay =
  /** `isForModel`: opened to put the service right, the focus starts there. `service`: shown chosen. */
  | { kind: "settings"; isForModel?: boolean; service?: ServiceId }
  | { kind: "setup" }
  | { kind: "game-settings"; game: GameModule; back?: Overlay }
  | { kind: "diagnostics"; back?: Overlay };

/** The screen an overlay was opened from, when that was another overlay. */
const behind = (overlay: Overlay | null): Overlay | null =>
  (overlay && "back" in overlay && overlay.back) || null;

interface Context {
  io: Io;
  /** Always has `enabledGames` once loaded (see activation.ts). */
  config: AppConfig;
  games: GameModule[];
}

/**
 * The config with Claude as its service when none is chosen and Claude Code is there; as it
 * is when it is not, and the app then asks which service to use.
 */
async function withClaudeIfFound(io: Io, config: AppConfig): Promise<AppConfig> {
  if (config.service) return config;
  try {
    await io.claudeVersion?.();
    return { ...config, service: "claude" };
  } catch {
    return config;
  }
}

/**
 * Installed games at launch: supported ones found by a launcher, Windows or their own
 * folders, and the others. "New" is relative to `config`, before this scan is recorded.
 */
async function scanGames(io: Io, config: AppConfig, games: GameModule[]): Promise<HubScan> {
  const installed = await classifyInstalledGames(io, await scanInstalledGames(io, config.manualGames), games);
  const detected = new Set(installed.supported);
  for (const game of games) {
    if (!detected.has(game.id) && (await game.detect(io).catch(() => false))) detected.add(game.id);
  }
  const newIds = new Set(newGameIds(config, config.enabledGames ?? [], detected));
  return {
    detected,
    newIds,
    installs: installed.installs,
    supportedNames: installed.supportedNames,
    unsupported: installed.unsupported,
    unsupportedInstalls: installed.unsupportedInstalls,
  };
}

export default function App() {
  const [context, setContext] = useState<Context | null>(null);
  const [screen, setScreen] = useState<HubView>({ kind: "grid" });
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [isBusy, setIsBusy] = useState(false);
  /** The settings are being saved: an update started now would go on with the former ones. */
  const [isSaving, setIsSaving] = useState(false);
  const [scan, setScan] = useState<HubScan | null>(null);
  /** An import replaces data, or a clean-up removes copies: nothing else may write or read them. */
  const [held, setHeld] = useState<HeldBy | null>(null);
  const isHeld = held !== null;
  /**
   * From the start of an import to the closing of the settings, chronicles are kept closed:
   * an open one would show, and save, the data from before.
   */
  const [isChronicleClosed, setIsChronicleClosed] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const previousOverlay = useRef<Overlay | null>(null);
  /** The chronicle on screen, if any: it updates its own game. */
  const chronicleHandle = useRef<ChronicleHandle | null>(null);
  const setChronicleHandle = useCallback((handle: ChronicleHandle | null) => {
    chronicleHandle.current = handle;
  }, []);
  /** The update of the chronicle on screen, for the icon's tooltip. */
  const [screenProgress, setScreenProgress] = useState<ProgressStatus | null>(null);
  /** "Quitter" from the icon during an update: the user is asked first. */
  const [isQuitAsked, setIsQuitAsked] = useState(false);
  /** Quitting confirmed: the app closes once the update has stopped, or the import or clean-up ended. */
  const [isQuitting, setIsQuitting] = useState(false);
  const keepUpdating = useRef<HTMLButtonElement>(null);

  // Back from an overlay, keyboard focus returns to the button that opened it, or to the
  // screen's heading when that screen was rebuilt (new paths) and the button is gone.
  useEffect(() => {
    const previous = previousOverlay.current;
    previousOverlay.current = overlay;
    if (previous?.kind === "diagnostics" && overlay?.kind === "settings") {
      const target = overlay.isForModel ? "input[name=model]:checked, #server-url" : `#${OPEN_DIAGNOSTICS_ID}`;
      document.querySelector<HTMLElement>(target)?.focus();
    }
    if (previous && !overlay) {
      const target = opener.current?.isConnected
        ? opener.current
        : document.querySelector<HTMLElement>("main h1[tabindex]");
      target?.focus();
    }
  }, [overlay]);

  useEffect(() => {
    if (!overlay && !isHeld) setIsChronicleClosed(false);
  }, [overlay, isHeld]);

  useEffect(() => {
    (async () => {
      const io = await createTauriIo();
      let config = await loadConfig(io);
      const games = createGames(io, config, resolveLanguages(config, systemLanguages()).uiLanguage);
      if (!config.enabledGames) {
        // First launch with the hub: games that already have data stay enabled.
        config = { ...config, enabledGames: await enabledGameIds(io, config, games.map((g) => g.id)) };
        await saveConfig(io, config);
      }
      if (!config.service) {
        config = await withClaudeIfFound(io, config);
        if (config.service) await saveConfig(io, config);
        else setOverlay({ kind: "setup" });
      }
      // The app always opens on the hub.
      setContext({ io, config, games });
      const found = await scanGames(io, config, games);
      setScan(found);
      // Only the list of games seen changes: the stored config may be newer than `config`.
      const latest = withGamesSeen(await loadConfig(io), found.detected);
      await saveConfig(io, latest);
      setContext((current) => current && { ...current, config: { ...current.config, seenGames: latest.seenGames } });
    })().catch(setError);
  }, []);

  // Before the config is read, the interface follows the system's language.
  const { uiLanguage, writingLanguage } = context
    ? resolveLanguages(context.config, systemLanguages())
    : { uiLanguage: matchLanguage(systemLanguages()), writingLanguage: undefined };
  const t = MESSAGES[uiLanguage];

  // Screen readers pick their voice from the page language.
  useEffect(() => {
    document.documentElement.lang = uiLanguage;
  }, [uiLanguage]);

  // Before the config is read, the defaults: Windows' theme, gold palette, normal text size.
  const { theme, palette, textSize, tileStyle, iconSize, gameSort } = resolveAppearance(context?.config ?? {});
  useAppearance(theme, palette, textSize);

  const loadedConfig = context?.config;
  const writer = useMemo(() => loadedConfig && resolveWriter(loadedConfig), [loadedConfig]);

  const navigate = useCallback((next: HubView) => {
    setOverlay(null);
    setScreen(next);
  }, []);

  // Windows notifications of the updates; a click opens the party's chronicle, unless an
  // update or an import holds the navigation.
  const notices = useMemo(() => noticeSettings(loadedConfig ?? {}), [loadedConfig]);
  const noticeNavigation = useRef({ isLocked: false, enabled: [] as string[] });
  const openFromNotice = useCallback(
    (target: NoticeTarget) => {
      const { isLocked, enabled } = noticeNavigation.current;
      if (isLocked || !enabled.includes(target.gameId)) return;
      navigate({ kind: "game", tab: "enabled", key: target.gameId, characterId: target.characterId });
    },
    [navigate],
  );
  const startNotice = useUpdateNotices(notices, t, openFromNotice);

  const enabledKey = (context?.config.enabledGames ?? []).join("\n");
  const autoUpdateKey = (context?.config.autoUpdateGames ?? []).join("\n");
  const autoUpdateGames = useMemo(() => autoUpdateKey.split("\n").filter(Boolean), [autoUpdateKey]);
  const allGames = context?.games;
  const enabledGames = useMemo(
    () => (allGames ?? []).filter((g) => enabledKey.split("\n").includes(g.id)),
    [allGames, enabledKey],
  );
  const background = useBackgroundUpdates({
    io: context?.io ?? null,
    games: enabledGames,
    autoUpdateGames,
    writer,
    writingLanguage,
    chronicle: chronicleHandle,
    openGame: screen.kind === "game" && screen.characterId ? screen.key : null,
    isBlocked: isBusy || isHeld || isSaving || isQuitting,
    startNotice,
  });
  /** An update is under way, on the chronicle's screen or on the app's own. */
  const isUpdating = isBusy || background.running !== null;
  useEffect(() => {
    noticeNavigation.current = { isLocked: isUpdating || isHeld, enabled: context?.config.enabledGames ?? [] };
  });

  // The notification area icon, while the close button is to hide the app there.
  const isLoaded = context !== null;
  const isCloseToTray = context?.config.closeToTray === true;
  const tooltipStatus = screenProgress ?? background.status;
  const statusText = tooltipStatus ? backgroundStatusText(tooltipStatus, t) : null;
  const tooltip = statusText ? `Game Chronicle\n${statusText}` : "Game Chronicle";
  const latestTooltip = useRef(tooltip);
  useEffect(() => {
    latestTooltip.current = tooltip;
  });
  useEffect(() => {
    if (!isLoaded) return;
    const texts = isCloseToTray
      ? { tooltip: latestTooltip.current, open: t.tray.open, update: t.chronicle.update, quit: t.tray.quit }
      : null;
    // Without the icon, the close button quits as before: nothing is lost.
    setTray(texts).catch((e: unknown) => console.warn("Notification area icon not set", e));
  }, [isLoaded, isCloseToTray, t]);
  useEffect(() => {
    if (isCloseToTray) setTrayTooltip(tooltip).catch((e: unknown) => console.warn("Tooltip not set", e));
  }, [isCloseToTray, tooltip]);

  const latestTray = useRef({ isUpdating, isHeld, updateLastPlayed: background.updateLastPlayed });
  useEffect(() => {
    latestTray.current = { isUpdating, isHeld, updateLastPlayed: background.updateLastPlayed };
  });
  useEffect(() => {
    let isListening = true;
    let unlisten: (() => void) | undefined;
    onTrayAction((action) => {
      const { isUpdating, isHeld, updateLastPlayed } = latestTray.current;
      if (action === "update") return void updateLastPlayed();
      if (!isUpdating && !isHeld) return void quitApp().catch(setError);
      // An import or a clean-up cannot stop halfway: the app quits once it has ended.
      if (isHeld) setIsQuitting(true);
      else setIsQuitAsked(true);
      showWindow().catch((e: unknown) => console.warn("Window not shown", e));
    }).then(
      (stop) => (isListening ? (unlisten = stop) : stop()),
      (e: unknown) => console.warn("Notification area icon not heard", e),
    );
    return () => {
      isListening = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (isQuitting && !isUpdating && !isHeld) quitApp().catch(setError);
  }, [isQuitting, isUpdating, isHeld]);

  const confirmQuit = () => {
    setIsQuitAsked(false);
    setIsQuitting(true);
    background.stop();
    chronicleHandle.current?.stop();
  };

  if (error) return <main className="page"><p className="error" role="alert">{errorText(t, error)}</p></main>;
  if (!context || !writer || !writingLanguage) {
    return <main className="page"><Loading text={t.app.loading} /></main>;
  }
  const { io, config, games } = context;
  const enabled = (config.enabledGames ?? []).filter((id) => games.some((g) => g.id === id));

  const updateConfig = (next: AppConfig) => {
    setContext({ ...context, config: next });
    saveConfig(io, next).catch(setError);
  };

  const setGameEnabled = (game: GameModule, isEnabled: boolean) =>
    updateConfig(withGameEnabled(config, enabled, game.id, isEnabled));

  /** A folder added by hand: saved, then the scan runs again to place it. */
  const addManualGame = async (game: ManualGame) => {
    const next = withManualGameAdded(config, game);
    await saveConfig(io, next);
    setContext({ ...context, config: next });
    const found = await scanGames(io, next, games);
    setScan(found);
    return found;
  };

  /** Gone from the screen at once; the scan then shows what else knows that folder. */
  const forgetManualGame = (folder: string, name: string) => {
    const next = withManualGameRemoved(config, folder);
    updateConfig(next);
    setScan((current) => current && { ...current, unsupported: current.unsupported.filter((n) => n !== name) });
    scanGames(io, next, games).then(setScan, setError);
  };

  /** The files go first: the Rust side checks backup folders against the saved config. */
  const deleteGame = async (game: GameModule, withBackups: boolean) => {
    await deleteGameData(io, game, withBackups);
    const next = withGameRemoved(config, game.id);
    await saveConfig(io, next);
    setContext({ ...context, config: next, games: createGames(io, next, uiLanguage) });
  };

  const chooseCharacter = (game: GameModule, characterId: string) => {
    const next: AppConfig = {
      ...config,
      lastCharacter: { ...config.lastCharacter, [game.id]: characterId },
    };
    setContext({ ...context, config: next });
    saveConfig(io, next).catch(setError);
    setScreen((view) => (view.kind === "game" ? { ...view, characterId } : view));
  };

  const closeOverlay = () => setOverlay(behind);
  const openDiagnostics = () => setOverlay((current) => ({ kind: "diagnostics", back: current ?? undefined }));

  /** Paths may have changed: rebuild the game modules; the current screen finds its game by id. */
  const saveSettings = async (next: AppConfig) => {
    setIsSaving(true);
    try {
      await saveConfig(io, next);
      const nextGames = createGames(io, next, resolveLanguages(next, systemLanguages()).uiLanguage);
      setContext({ io, config: next, games: nextGames });
      closeOverlay();
    } finally {
      setIsSaving(false);
    }
  };

  /** A module of its own for the clean-up, whose names are in the language its chronicles are read in. */
  const newGame = (game: GameModule): GameModule =>
    createGames(io, config, writingLanguage).find((g) => g.id === game.id) ?? game;

  const saveGameSettings = (game: GameModule, values: Record<string, string>, isAutoUpdate: boolean) =>
    saveSettings(withAutoUpdate({ ...config, gameSettings: { ...config.gameSettings, [game.id]: values } }, game.id, isAutoUpdate));

  /** `from` is the button that opens the overlay; focus goes back to it on close. */
  const openOverlay = (next: Overlay, from: HTMLElement) => {
    opener.current = from;
    setOverlay(next);
  };

  /** Changes when a game's paths change, so screens that read them start over. */
  const pathsKey = (game: GameModule) =>
    `${game.id}:${game.settingFields.map((f) => config.gameSettings[game.id]?.[f.key] ?? "").join("|")}`;

  /** Main menu: focus stays on (or comes back to) the pressed entry. */
  const goTo = (entry: NavEntry, from: HTMLElement) => {
    opener.current = from;
    if (entry === "settings") {
      if (overlay?.kind !== "settings") setOverlay({ kind: "settings" });
      return;
    }
    navigate({ kind: "grid", tab: screen.tab, returnKey: screen.kind === "game" ? screen.key : undefined });
  };

  const isSettingsMounted = overlay?.kind === "settings" || behind(overlay)?.kind === "settings";

  return (
    <I18nProvider language={uiLanguage}>
      <BottomNav current={overlay && overlay.kind !== "game-settings" ? "settings" : "games"} isLocked={isUpdating || isHeld} onGo={goTo} />
      <main className="page">
        <BackgroundBar
          status={background.status}
          isQuitting={isQuitting}
          held={held}
          isRunning={background.running !== null && !background.running.isCopy}
          isStopping={background.isStopping}
          onStop={background.stop}
          onDismiss={background.dismiss}
        />
        <Modal
          isOpen={isQuitAsked}
          onClose={() => setIsQuitAsked(false)}
          titleId="quit-title"
          descriptionId="quit-text"
          initialFocus={keepUpdating}
          isAlert
        >
          <h2 id="quit-title">{t.quit.title}</h2>
          <p id="quit-text">{t.quit.text}</p>
          <div className="actions">
            <button ref={keepUpdating} className="ghost" onClick={() => setIsQuitAsked(false)}>{t.quit.keep}</button>
            <button className="danger" onClick={confirmQuit}>{t.quit.confirm}</button>
          </div>
        </Modal>
        {/* Kept mounted under the diagnostics: changes not saved yet are still there on the way back. */}
        {isSettingsMounted && (
          <div hidden={overlay?.kind !== "settings"}>
            <SettingsScreen
              io={io}
              config={config}
              uiLanguage={uiLanguage}
              writingLanguage={writingLanguage}
              theme={theme}
              palette={palette}
              textSize={textSize}
              tileStyle={tileStyle}
              iconSize={iconSize}
              initialService={overlay?.kind === "settings" ? overlay.service : undefined}
              isForModel={overlay?.kind === "settings" && overlay.isForModel === true}
              isBusy={isUpdating}
              onSave={saveSettings}
              onOpenDiagnostics={openDiagnostics}
              onClose={closeOverlay}
            />
          </div>
        )}
        {overlay?.kind === "setup" && (
          <SetupScreen
            onChoose={(service) => setOverlay({ kind: "settings", service })}
            onLater={() => {
              // Asked once: Claude stays the default until another service is chosen.
              updateConfig({ ...config, service: "claude" });
              closeOverlay();
            }}
          />
        )}
        {overlay?.kind === "diagnostics" && (
          <DiagnosticsScreen
            io={io}
            config={config}
            games={games}
            enabled={enabled}
            writingLanguage={writingLanguage}
            isBusy={isUpdating}
            onChooseModel={() => setOverlay({ kind: "settings", isForModel: true })}
            onOpenGameSettings={(game) => setOverlay({ kind: "game-settings", game, back: overlay })}
            onClose={closeOverlay}
          />
        )}
        {overlay?.kind === "game-settings" && (
          <GameSettingsScreen
            io={io}
            game={overlay.game}
            createGame={() => newGame(overlay.game)}
            writingLanguage={writingLanguage}
            values={config.gameSettings[overlay.game.id] ?? {}}
            isAutoUpdate={isAutoUpdated(config, overlay.game.id)}
            onSave={(values, isAutoUpdate) => saveGameSettings(overlay.game, values, isAutoUpdate)}
            isUpdating={isUpdating}
            isHeld={isHeld}
            onImporting={(isRunning) => {
              setHeld(isRunning ? "import" : null);
              if (isRunning) setIsChronicleClosed(true);
            }}
            onCleaning={(isRunning) => setHeld(isRunning ? "cleanUp" : null)}
            onClose={closeOverlay}
          />
        )}
        {/* Kept mounted under an overlay: coming back neither reloads nor re-runs an update. */}
        <div hidden={overlay !== null}>
          <GameHub
            io={io}
            games={games}
            enabled={enabled}
            removed={config.removedGames ?? []}
            hiddenNames={config.hiddenInstalledGames ?? []}
            scan={scan}
            tileStyle={tileStyle}
            iconSize={iconSize}
            gameSort={gameSort}
            lastCharacter={config.lastCharacter}
            view={screen}
            isBusy={isUpdating || isHeld}
            onView={navigate}
            onSort={(sort: GameSort) => updateConfig({ ...config, gameSort: sort })}
            onOpenSettings={(game, from) => openOverlay({ kind: "game-settings", game }, from)}
            onSetEnabled={setGameEnabled}
            onDelete={deleteGame}
            onRestore={(game) => updateConfig(withGameRestored(config, game.id))}
            onSetNameHidden={(name, isHidden) => updateConfig(withInstalledGameHidden(config, name, isHidden))}
            onAddGame={addManualGame}
            onForgetGame={forgetManualGame}
            onOpenChronicle={chooseCharacter}
            renderChronicle={(game, characterId) => isChronicleClosed ? (
              <Loading text={t.common.readingSaves} />
            ) : background.running?.game.id === game.id && background.running.characterId === characterId ? (
              // Its chronicle is being written by the app: it shows once that is done.
              <Loading text={t.background.wait(game.name)} />
            ) : (
              <ChronicleScreen
                key={`${characterId}/${pathsKey(game)}`}
                io={io}
                game={game}
                characterId={characterId}
                writer={writer}
                writingLanguage={writingLanguage}
                isAutoUpdate={isAutoUpdated(config, game.id)}
                isGameRunning={background.runningGames.has(game.id)}
                onBusyChange={setIsBusy}
                // Nor does it copy saves while copies go to the recycle bin.
                otherUpdate={background.running?.game.name ?? (isHeld || isSaving ? game.name : null)}
                onProgress={setScreenProgress}
                onOpenGameSettings={(from) => openOverlay({ kind: "game-settings", game }, from)}
                onOpenDiagnostics={(from) => openOverlay({ kind: "diagnostics" }, from)}
                onHandle={setChronicleHandle}
                startNotice={startNotice}
              />
            )}
          />
        </div>
      </main>
    </I18nProvider>
  );
}

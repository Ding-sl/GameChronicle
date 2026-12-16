/**
 * Which supported games the user turned on. Enabled games fill the hub's first zone; the
 * others wait in the second one. Turning a game off only hides it: its data stays on disk.
 */
import { normalizeDir, type ManualGame } from "./games/installed";
import { joinPath, type Io } from "./io";
import type { AppConfig } from "./store";

/**
 * Enabled games. A config from before the hub has no list: games that already have data
 * (a chronicle folder, settings or a default character) count as enabled.
 */
export async function enabledGameIds(io: Io, config: AppConfig, gameIds: string[]): Promise<string[]> {
  if (config.enabledGames) return config.enabledGames.filter((id) => gameIds.includes(id));
  const enabled: string[] = [];
  for (const id of gameIds) {
    const hasSettings = Object.values(config.gameSettings[id] ?? {}).some((v) => v.trim() !== "");
    if (hasSettings || config.lastCharacter[id] || (await io.exists(joinPath(io.dataDir, id)))) enabled.push(id);
  }
  return enabled;
}

export function withGameEnabled(config: AppConfig, enabled: string[], id: string, isEnabled: boolean): AppConfig {
  const others = enabled.filter((g) => g !== id);
  return { ...config, enabledGames: isEnabled ? [...others, id] : others };
}

/** Supported games found on this PC for the first time, and neither enabled nor removed. */
export function newGameIds(config: AppConfig, enabled: string[], detected: Iterable<string>): string[] {
  const seen = new Set([...(config.seenGames ?? []), ...(config.removedGames ?? [])]);
  return [...detected].filter((id) => !seen.has(id) && !enabled.includes(id));
}

const without = (list: string[] | undefined, item: string) => (list ?? []).filter((x) => x !== item);

/** A deleted game leaves the hub's zones, with its settings and default character. */
export function withGameRemoved(config: AppConfig, id: string): AppConfig {
  const { [id]: _settings, ...gameSettings } = config.gameSettings;
  const { [id]: _character, ...lastCharacter } = config.lastCharacter;
  return {
    ...config,
    gameSettings,
    lastCharacter,
    enabledGames: without(config.enabledGames, id),
    removedGames: [...without(config.removedGames, id), id],
    autoUpdateGames: without(config.autoUpdateGames, id),
  };
}

/** Whether the game's chronicles write themselves; by default they are written on demand. */
export const isAutoUpdated = (config: AppConfig, id: string): boolean => config.autoUpdateGames?.includes(id) ?? false;

export function withAutoUpdate(config: AppConfig, id: string, isOn: boolean): AppConfig {
  const others = without(config.autoUpdateGames, id);
  return { ...config, autoUpdateGames: isOn ? [...others, id] : others };
}

/** A removed game put back: available again, not enabled. */
export const withGameRestored = (config: AppConfig, id: string): AppConfig => ({
  ...config,
  removedGames: without(config.removedGames, id),
});

export function withInstalledGameHidden(config: AppConfig, name: string, isHidden: boolean): AppConfig {
  const others = without(config.hiddenInstalledGames, name);
  return { ...config, hiddenInstalledGames: isHidden ? [...others, name] : others };
}

const sameDir = (a: string, b: string) => normalizeDir(a).toLowerCase() === normalizeDir(b).toLowerCase();

/** A game folder added by hand; adding a folder already there only renames it. */
export function withManualGameAdded(config: AppConfig, game: ManualGame): AppConfig {
  const others = (config.manualGames ?? []).filter((g) => !sameDir(g.path, game.path));
  return { ...config, manualGames: [...others, { name: game.name.trim(), path: normalizeDir(game.path) }] };
}

/** A folder added by hand, forgotten: only the record goes, nothing on the disk. */
export function withManualGameRemoved(config: AppConfig, path: string): AppConfig {
  return { ...config, manualGames: (config.manualGames ?? []).filter((g) => !sameDir(g.path, path)) };
}

export function withGamesSeen(config: AppConfig, detected: Iterable<string>): AppConfig {
  return { ...config, seenGames: [...new Set([...(config.seenGames ?? []), ...detected])] };
}

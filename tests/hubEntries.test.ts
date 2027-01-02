import { describe, expect, it } from "vitest";
import type { InstalledGame } from "../src/core/games/installed";
import type { GameModule } from "../src/core/types";
import { buildEntries, TABS, type HubHandlers, type HubScan } from "../src/ui/hubEntries";
import { MESSAGES } from "../src/ui/i18n";

const games = [
  { id: "quest", name: "The Long Quest II" },
  { id: "race", name: "Race" },
] as unknown as GameModule[];

/** The names shown on each screen of the hub. */
function shown(hiddenNames: string[], launcherNames: Record<string, string> = {}, unsupported = ["Chess"]) {
  const installs = new Map(Object.entries(launcherNames).map(([id, name]) => [id, { name } as InstalledGame]));
  const scan: HubScan = {
    detected: new Set(installs.keys()),
    newIds: new Set(),
    installs,
    unsupported,
    unsupportedInstalls: new Map(),
  };
  const data = { games, enabled: ["race"], removed: [], hiddenNames, scan, folders: new Map() };
  const entries = buildEntries(data, {} as HubHandlers, MESSAGES.en);
  return Object.fromEntries(TABS.map((tab) => [tab, entries[tab].map((entry) => entry.name)]));
}

describe("games of the hub", () => {
  it("shows a hidden game the app cannot read among the removed ones", () => {
    expect(shown(["Chess"])).toEqual({ enabled: ["Race"], available: ["The Long Quest II"], unsupported: [], removed: ["Chess"] });
  });

  it("shows once a game hidden before the app could read it", () => {
    const once = { enabled: ["Race"], available: ["The Long Quest II"], unsupported: ["Chess"], removed: [] };
    expect(shown(["The Long Quest II"])).toEqual(once);
    expect(shown(["THE LONG QUEST: II"])).toEqual(once);
    expect(shown(["Long Quest 2"], { quest: "Long Quest 2" })).toEqual(once);
    expect(shown(["Race"])).toEqual(once);
  });

  it("still lets a hidden copy be shown again when the app reads the game but not that copy", () => {
    expect(shown(["Race"], {}, ["Chess", "Race"])).toEqual({
      enabled: ["Race"],
      available: ["The Long Quest II"],
      unsupported: ["Chess"],
      removed: ["Race"],
    });
  });
});

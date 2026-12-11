import { describe, expect, it } from "vitest";
import { resolveAppearance } from "../src/core/appearance";

const DEFAULTS = { theme: "system", palette: "gold", textSize: 100, tileStyle: "banner", iconSize: 32, gameSort: "name" };

describe("resolveAppearance", () => {
  it("defaults to the system theme, the gold palette, the normal text size and wide banners", () => {
    expect(resolveAppearance({})).toEqual(DEFAULTS);
  });

  it("keeps valid choices", () => {
    const choice = { theme: "light", palette: "frost", textSize: 130, tileStyle: "table", iconSize: 64, gameSort: "recent" } as const;
    expect(resolveAppearance(choice)).toEqual(choice);
  });

  it("accepts the reduced text sizes", () => {
    expect(resolveAppearance({ textSize: 50 }).textSize).toBe(50);
    expect(resolveAppearance({ textSize: 75 }).textSize).toBe(75);
  });

  it("ignores unknown values from a hand-edited config", () => {
    const config = JSON.parse('{ "theme": "sepia", "palette": "neon", "textSize": 120, "tileStyle": "cover", "iconSize": 40, "gameSort": "size" }');
    expect(resolveAppearance(config)).toEqual(DEFAULTS);
  });
});

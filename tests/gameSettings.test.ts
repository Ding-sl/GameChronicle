import { describe, expect, it } from "vitest";
import { isSwitchOn, SWITCH_OFF, SWITCH_ON } from "../src/core/gameSettings";

describe("game switches", () => {
  it("keep their default until the user sets them", () => {
    expect(isSwitchOn(undefined, SWITCH_ON)).toBe(true);
    expect(isSwitchOn(" ", SWITCH_ON)).toBe(true);
    expect(isSwitchOn(undefined, SWITCH_OFF)).toBe(false);
  });

  it("follow the config", () => {
    expect(isSwitchOn(SWITCH_OFF, SWITCH_ON)).toBe(false);
    expect(isSwitchOn(` ${SWITCH_ON} `, SWITCH_OFF)).toBe(true);
  });

  it("are off when the config says anything else", () => {
    for (const text of ["true", "On", "no", "1"]) expect(isSwitchOn(text, SWITCH_ON)).toBe(false);
  });
});

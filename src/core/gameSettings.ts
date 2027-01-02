/** Values of the settings a game shows as a switch (`SettingField.kind`), kept as text like the others. */
export const SWITCH_ON = "on";
export const SWITCH_OFF = "off";

/** Whether a switch is on. Any other text than `SWITCH_ON` is off: a switch may guard what leaves the PC. */
export const isSwitchOn = (stored: string | undefined, defaultValue: string): boolean =>
  (stored?.trim() || defaultValue) === SWITCH_ON;

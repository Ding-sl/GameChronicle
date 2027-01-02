import type { Io } from "../io";
import { FALLBACK_LANGUAGE, type Language } from "../language";
import type { AppConfig } from "../store";
import type { GameModule } from "../types";
import { BALDURS_GATE_3_ID, createBaldursGate3Module } from "./baldursgate3";
import { CONTROL_ID, createControlModule } from "./control";
import { createCrimsonModule, CRIMSON_ID } from "./crimson";
import { createEldenRingModule, ELDEN_RING_ID } from "./eldenring";
import { createGalacticRacerModule, GALACTIC_RACER_ID } from "./galacticracer";
import { createKingdomCome2Module, KINGDOM_COME_2_ID } from "./kingdomcome2";
import { createLongDarkModule, LONG_DARK_ID } from "./longdark";
import { createMassEffectModule, MASS_EFFECT_ID } from "./masseffect";
import { createMortalShell2Module, MORTAL_SHELL_2_ID } from "./mortalshell2";
import { createSkyrimModule } from "./skyrim";
import { createStarfieldModule, STARFIELD_ID } from "./starfield";
import { createStellarBladeModule, STELLAR_BLADE_ID } from "./stellarblade";

/**
 * Registered games. Add a module here to support a new game. `uiLanguage`: for names a
 * module makes up itself (a save slot) and places it reads from the game in that language.
 */
export function createGames(io: Io, config: AppConfig, uiLanguage: Language = FALLBACK_LANGUAGE): GameModule[] {
  return [
    createSkyrimModule(io, config.gameSettings["skyrim-se"]),
    createControlModule(io, config.gameSettings[CONTROL_ID], uiLanguage),
    createCrimsonModule(io, config.gameSettings[CRIMSON_ID]),
    createGalacticRacerModule(io, config.gameSettings[GALACTIC_RACER_ID]),
    createMassEffectModule(io, config.gameSettings[MASS_EFFECT_ID], uiLanguage),
    createKingdomCome2Module(io, config.gameSettings[KINGDOM_COME_2_ID], uiLanguage),
    createMortalShell2Module(io, config.gameSettings[MORTAL_SHELL_2_ID], uiLanguage),
    createStellarBladeModule(io, config.gameSettings[STELLAR_BLADE_ID]),
    createLongDarkModule(io, config.gameSettings[LONG_DARK_ID], uiLanguage),
    createStarfieldModule(io, config.gameSettings[STARFIELD_ID]),
    createBaldursGate3Module(io, config.gameSettings[BALDURS_GATE_3_ID], uiLanguage),
    createEldenRingModule(io, config.gameSettings[ELDEN_RING_ID], uiLanguage),
  ];
}

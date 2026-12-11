/**
 * Where each level package takes place. The saves only name the package; the place names
 * come from the game's texts (`text`), else as given here (proper nouns the texts lack).
 */
import type { GameNumber } from "./saveFile";

export interface Place {
  /** Number of the name in the game's texts. */
  text?: number;
  /** English name, used without the texts. */
  name: string;
}

const CITADEL: Place = { text: 135823, name: "Citadel" };
const NORMANDY_SR2: Place = { text: 315282, name: "Normandy SR-2" };
const OMEGA: Place = { text: 180769, name: "Omega" };
const ILLIUM: Place = { text: 180819, name: "Illium" };
const TUCHANKA: Place = { text: 180821, name: "Tuchanka" };
const HORIZON: Place = { text: 331990, name: "Horizon" };
const COLLECTOR_SHIP: Place = { text: 341361, name: "Collector Ship" };
const SHADOW_BROKER_BASE: Place = { text: 371693, name: "Shadow Broker Base" };
const EARTH: Place = { text: 341614, name: "Earth" };

/** Start of the package's name, without its `BIOA_` or `BioP_`; the longest one wins. */
const PLACES: Record<GameNumber, Record<string, Place>> = {
  1: {
    PRO: { text: 135824, name: "Eden Prime" },
    STA: CITADEL,
    END: CITADEL,
    NOR: { text: 142749, name: "Normandy" },
    ICE: { text: 135826, name: "Noveria" },
    WAR: { text: 135827, name: "Feros" },
    JUG: { text: 135828, name: "Virmire" },
    LAV: { text: 158045, name: "Therum" },
    LOS: { text: 135829, name: "Ilos" },
    UNC52: { text: 176126, name: "Asteroid X57" },
  },
  2: {
    Nor: NORMANDY_SR2,
    ProNor: { text: 254330, name: "Normandy" },
    ProCer: { text: 348789, name: "Lazarus Research Station" },
    ProFre: { text: 226186, name: "Freedom's Progress" },
    Omg: OMEGA,
    Cit: CITADEL,
    Hor: HORIZON,
    Twr: ILLIUM,
    Kro: TUCHANKA,
    Jnk: { text: 180758, name: "Korlus" },
    Prs: { text: 337483, name: "Purgatory" },
    Bch: { text: 331986, name: "Aeia" },
    Sun: { text: 180823, name: "Haestrom" },
    Jun: { text: 180841, name: "Pragia" },
    Qua: { text: 180827, name: "Migrant Fleet" },
    Shp: COLLECTOR_SHIP,
    EndGm: { name: "Collector Base" },
    Rpr: { text: 315306, name: "Derelict Reaper" },
    Blb: { text: 180845, name: "Heretic Station" },
    Zya: { text: 351284, name: "Zorya" },
    Pty: { text: 356663, name: "Bekenstein" },
    N7NorCrash: { text: 311991, name: "Alchera" },
    Unc1: { text: 358104, name: "Aite" },
    Exp1Lvl1: ILLIUM,
    Exp1Lvl2: ILLIUM,
    Exp1Lvl4: SHADOW_BROKER_BASE,
    Exp1Lvl5: SHADOW_BROKER_BASE,
    ArvLvl1: { text: 391181, name: "Aratoht" },
    ArvLvl2: { text: 391589, name: "Project Base" },
    ArvLvl3: { text: 391589, name: "Project Base" },
    ArvLvl4: { text: 391589, name: "Project Base" },
    ArvLvl5: { text: 391589, name: "Project Base" },
  },
  3: {
    Nor: NORMANDY_SR2,
    ProEar: EARTH,
    ProMar: { text: 345697, name: "Mars" },
    End: EARTH,
    Cit: CITADEL,
    CitSam: { text: 590742, name: "Lesuss" },
    KroGar: { text: 506974, name: "Menae" },
    Kro001: { text: 500264, name: "Sur'Kesh" },
    Kro002: TUCHANKA,
    KroN7: TUCHANKA,
    KroGru: { text: 500983, name: "Utukku" },
    Cat001: { text: 727540, name: "Eden Prime" },
    Cat002: CITADEL,
    Cat003: { text: 500427, name: "Thessia" },
    Cat004: { text: 500425, name: "Cronos Station" },
    CerJcb: { text: 500423, name: "Gellix" },
    CerMir: HORIZON,
    Gth001: { text: 500216, name: "Geth Dreadnought" },
    Gth002: { text: 500343, name: "Rannoch" },
    GthN7: { text: 500343, name: "Rannoch" },
    GthLeg: { text: 500220, name: "Geth Consensus" },
    OmgJck: { text: 500508, name: "Grissom Academy" },
    Omg: OMEGA,
    Lev002: { text: 326831, name: "Mahavid" },
    Lev003: { text: 744109, name: "Namakli" },
    Lev004: { name: "Despoina" },
  },
};

/** Where a save was made; undefined for a map without a place of its own (an uncharted world). */
export function placeOf(game: GameNumber, map: string): Place | undefined {
  const name = map.replace(/^bio[ap]_/i, "").toLowerCase();
  const prefix = Object.keys(PLACES[game])
    .filter((key) => name.startsWith(key.toLowerCase()))
    .sort((a, b) => b.length - a.length)[0];
  return prefix === undefined ? undefined : PLACES[game][prefix];
}

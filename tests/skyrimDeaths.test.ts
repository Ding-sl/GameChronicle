import { describe, expect, it, vi } from "vitest";
import { nameDeaths, readDeadActors, withoutKinds, type RawDeath } from "../src/core/games/skyrim/deaths";
import { createSkyrimModule } from "../src/core/games/skyrim/index";
import { GameNames } from "../src/core/games/skyrim/names";
import { withWarnings, type Warning } from "../src/core/warnings";
import { bsa, changeForm, FLAG_LOCALIZED, filesIo, hold, plugin, record, save, stringsFile, sub, u16, u32, zstr } from "./skyrimFixtures";

const ACTOR = 1;
const MOVED = 0x2;
const HAVOK = 0x4;
const CELL_CHANGED = 0x8;
const LIFE_STATE = 0x400;
const ALIVE = 0x302021a2;
const DEAD = 0x30a021a2;
const PLAYER = 0x400014;
const NOBODY = 0;

const ref = (refId: number) => [(refId >> 16) & 0xff, (refId >> 8) & 0xff, refId & 0xff];
const zeros = (count: number) => Array<number>(count).fill(0);

/** Change form data of an actor: initial data, physics, state, then the killer further on. */
function actorData(initial: number[], state: number, killer = NOBODY, havok?: number[]): number[] {
  return [
    ...initial,
    ...(havok ? [havok.length << 2, ...havok] : []),
    ...u32(3), ...u32(state),
    ...zeros(20), ...ref(killer), 0x41, 0, 0, 0, 2, ...zeros(5), 1, ...zeros(4), 1, ...zeros(12),
  ];
}

const deathsOf = (...changeForms: number[][]) => readDeadActors(save({ plugins: ["Skyrim.esm"], changeForms }));

describe("readDeadActors", () => {
  it("finds the state whatever the initial data and the physics before it", async () => {
    const dead = await deathsOf(
      changeForm(0x400100, ACTOR, LIFE_STATE, actorData([], DEAD)),
      changeForm(0x400101, ACTOR, LIFE_STATE | MOVED, actorData(zeros(27), DEAD)),
      changeForm(0x400102, ACTOR, LIFE_STATE | CELL_CHANGED, actorData(zeros(34), DEAD)),
      changeForm(0x400103, ACTOR, LIFE_STATE | MOVED | HAVOK, actorData(zeros(27), DEAD, NOBODY, [9, 9, 9])),
      changeForm(0x400104, ACTOR, LIFE_STATE | MOVED, actorData(zeros(27), DEAD), true),
    );
    expect(dead.map((d) => d.refId)).toEqual(["400100", "400101", "400102", "400103", "400104"]);
    expect(dead[0].form).toEqual({ plugin: "Skyrim.esm", objectId: 0x100 });
  });

  it("does not take another state for death", async () => {
    const states = [0x30e021a2, 0x31a021a2, 0x32a021a2, 0x312021a2, 0x306021a2];
    const dead = await deathsOf(...states.map((s, i) => changeForm(0x400100 + i, ACTOR, LIFE_STATE, actorData([], s))));
    expect(dead).toEqual([]);
  });

  it("leaves out the living, the player and what is not an actor", async () => {
    const dead = await deathsOf(
      // Actors never met may have their life state saved too.
      changeForm(0x400100, ACTOR, LIFE_STATE, actorData([], ALIVE)),
      changeForm(0x400101, ACTOR, MOVED, actorData(zeros(27), ALIVE)),
      changeForm(PLAYER, ACTOR, LIFE_STATE, actorData([], DEAD)),
      changeForm(0x400102, 8, LIFE_STATE, actorData([], DEAD)),
    );
    expect(dead).toEqual([]);
  });

  it("tells the player's victims from the others", async () => {
    const ambiguous = [...actorData([], DEAD, PLAYER), ...actorData([], DEAD, PLAYER)];
    const dead = await deathsOf(
      changeForm(0x400100, ACTOR, LIFE_STATE, actorData([], DEAD, PLAYER)),
      changeForm(0x400101, ACTOR, LIFE_STATE, actorData([], DEAD, 0x400100)),
      changeForm(0x400102, ACTOR, LIFE_STATE, actorData([], DEAD)),
      changeForm(0x400103, ACTOR, LIFE_STATE, ambiguous),
    );
    expect(dead.map((d) => d.isByPlayer)).toEqual([true, false, false, false]);
  });

  it("gives the base of an actor created during play", async () => {
    const [dead] = await deathsOf(
      changeForm(0x800abc, ACTOR, LIFE_STATE, actorData([...zeros(28), ...ref(0x400200)], DEAD, PLAYER)),
    );
    expect(dead).toEqual({
      refId: "800ABC", form: { plugin: "Skyrim.esm", objectId: 0x200 }, isCreated: true, isByPlayer: true,
    });
  });
});

const data = "D:\\Data";
const npc = (id: number, name?: string) => record("NPC_", id, name ? sub("FULL", zstr(name)) : sub("EDID", zstr("Lvl")));
const placed = (id: number, base: number) => record("ACHR", id, sub("NAME", u32(base)));

/** Two characters of their own, a kind of enemy under two records, and an unnamed one. */
const skyrim = () =>
  plugin([], 0, [
    ...npc(0x200, "Sigurd"), ...npc(0x201, "Hrefna"), ...npc(0x202, "Wolf"), ...npc(0x203, "Wolf"), ...npc(0x204),
    ...npc(0x205, "Marsh Elf"), ...npc(0x206, "Thief"),
    ...placed(0x100, 0x200), ...placed(0x101, 0x201), ...placed(0x102, 0x202), ...placed(0x104, 0x204),
    ...placed(0x105, 0x205), ...placed(0x106, 0x205),
  ]);

const openNames = async () =>
  (await GameNames.open(filesIo({ [`${data}\\Skyrim.esm`]: skyrim() }), { dataDir: data, language: "english" }))!;

const raw = (objectId: number, isByPlayer = true): RawDeath => ({
  refId: (0x400000 | objectId).toString(16).toUpperCase(),
  form: { plugin: "Skyrim.esm", objectId },
  isCreated: false,
  isByPlayer,
});

describe("nameDeaths", () => {
  it("keeps the characters met, and the player's victims with a name of their own", async () => {
    const dead = [raw(0x100, false), raw(0x101), raw(0x102), raw(0x104)];
    expect(await nameDeaths(dead, await openNames(), new Map([["400100", undefined]]))).toEqual([
      { id: "skyrim.esm|100", name: "Sigurd", isByPlayer: false, hasSpoken: true },
      { id: "skyrim.esm|101", name: "Hrefna", isByPlayer: true, hasSpoken: false },
    ]);
  });

  it("leaves out a stranger killed by somebody else", async () => {
    expect(await nameDeaths([raw(0x101, false)], await openNames(), new Map())).toEqual([]);
  });

  it("keeps anybody who has spoken, under the name the player saw", async () => {
    const deaths = await nameDeaths([raw(0x102), raw(0x104)], await openNames(), new Map([["400102", "Old Grey"], ["400104", undefined]]));
    expect(deaths.map((d) => d.name)).toEqual(["Old Grey"]);
  });

  it("leaves out a record placed several times, which is a kind of enemy, in every save", async () => {
    const names = await openNames();
    const dead = async (...ids: number[]) => nameDeaths(ids.map((id) => raw(id)), names, new Map());
    // One of them comes back to life between the two saves.
    const deaths = withoutKinds(new Map([["A", await dead(0x100, 0x105, 0x106)], ["B", await dead(0x100, 0x105)]]));
    expect([...deaths].map(([file, d]) => [file, d.map((x) => x.name)])).toEqual([["A", ["Sigurd"]], ["B", ["Sigurd"]]]);
  });

  it("tells an actor created during play only by a matching name, as its RefID is used again", async () => {
    const created: RawDeath = { ...raw(0x206), refId: "800ABC", isCreated: true };
    const names = await openNames();
    expect(await nameDeaths([created], names, new Map([["800ABC", "Thief"]]))).toMatchObject([
      { id: "created|800ABC|Thief", name: "Thief", hasSpoken: true },
    ]);
    expect(await nameDeaths([created], names, new Map([["800ABC", "Courier"]]))).toEqual([]);
    expect(await nameDeaths([created], names, new Map([["800ABC", undefined]]))).toEqual([]);
    expect(await nameDeaths([created], names, new Map())).toEqual([]);
  });

  it("loses only the deaths of a damaged mod, and keeps the name the player saw", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fjell = plugin(["Skyrim.esm"], 0, npc(0x01000300, "Torvald"));
    const io = filesIo({ [`${data}\\Skyrim.esm`]: skyrim(), [`${data}\\Fjell.esp`]: fjell.subarray(0, fjell.length - 1) });
    const names = (await GameNames.open(io, { dataDir: data, language: "english" }))!;
    const ofMod = (refId: string, isCreated = false): RawDeath => ({
      refId, form: { plugin: "Fjell.esp", objectId: 0x300 }, isCreated, isByPlayer: true,
    });
    const dead = [ofMod("400300"), ofMod("400301"), ofMod("400302"), ofMod("800ABC", true), raw(0x100), raw(0x101)];
    const speakers = new Map([["400301", "Old Torvald"], ["400302", undefined], ["800ABC", undefined], ["400100", undefined]]);
    const warnings: Warning[] = [];
    const deaths = await withWarnings((w) => warnings.push(w), () => nameDeaths(dead, names, speakers));
    expect(deaths.map((d) => d.name)).toEqual(["Old Torvald", "Sigurd", "Hrefna"]);
    expect(warnings.map((w) => [w.area, w.subject])).toEqual([["names", "Fjell.esp"]]);
    vi.restoreAllMocks();
  });

  it("keeps the victims of a mod with a character who takes their name from a damaged file, which it names", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const table = stringsFile([[1, "Bandit"]]);
    const master = plugin([], FLAG_LOCALIZED, [...record("NPC_", 0x200, sub("FULL", u32(1))), ...record("NPC_", 0x201, sub("FULL", u32(1)))]);
    const mod = plugin(["Skyrim.esm"], 0, [
      ...npc(0x01000300, "Torvald"), ...npc(0x01000301, "Bandit"),
      ...record("NPC_", 0x01000302, sub("TPLT", u32(0x200))),
      // Placed by the mod, from the damaged file.
      ...placed(0x01000303, 0x200),
    ]);
    const strings = `${data}\\Strings\\skyrim_english.strings`;
    const io = filesIo({ [`${data}\\Skyrim.esm`]: master, [`${data}\\Fjell.esp`]: mod, [strings]: table.subarray(0, table.length - 1) });
    const dead = [0x300, 0x301, 0x303].map((objectId): RawDeath => ({
      refId: (0x400000 | objectId).toString(16).toUpperCase(), form: { plugin: "Fjell.esp", objectId }, isCreated: false, isByPlayer: true,
    }));
    const told = async () => {
      const names = (await GameNames.open(io, { dataDir: data, language: "english" }))!;
      const deaths = await nameDeaths(dead, names, new Map());
      await names.save();
      return deaths.map((d) => d.name);
    };
    const warnings: Warning[] = [];
    // Whether somebody else is a bandit is not known.
    expect(await withWarnings((w) => warnings.push(w), told)).toEqual(["Torvald", "Bandit"]);
    expect(warnings.map((w) => w.subject)).toEqual(["Skyrim_english.strings"]);
    io.files.set(strings, table);
    expect(await told()).toEqual(["Torvald"]);
    vi.restoreAllMocks();
  });
});

describe("names of victims read while an archive is out of reach", () => {
  it("decides again which ones are their own", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const interfaceArchive = `${data}\\Skyrim - Interface.bsa`;
    const inArchive = (...names: string[]) =>
      bsa("strings", "fjell_english.strings", stringsFile(names.map((name, i): [number, string] => [i + 1, name])));
    const io = filesIo({
      [`${data}\\Skyrim.esm`]: skyrim(),
      [`${data}\\Fjell.esp`]: plugin(["Skyrim.esm"], FLAG_LOCALIZED, [1, 2, 3].flatMap((n) => record("NPC_", 0x01000300 + n, sub("FULL", u32(n))))),
      [interfaceArchive]: inArchive("Torvald", "Bandit", "Bandit"),
      [`${data}\\Fjell.bsa`]: inArchive("Villager", "Villager", "Robber"),
    });
    const told = async () => {
      const names = (await GameNames.open(io, { dataDir: data, language: "english" }))!;
      const found = [];
      for (const objectId of [0x301, 0x302, 0x303]) found.push(await names.properName({ plugin: "Fjell.esp", objectId }));
      await names.save();
      return found;
    };
    const release = hold(io, interfaceArchive);
    expect(await told()).toEqual([null, null, "Robber"]);
    release();
    expect(await told()).toEqual(["Torvald", null, null]);
    vi.restoreAllMocks();
  });
});

describe("withoutKinds", () => {
  it("counts those who have spoken, and keeps them", async () => {
    const dead = await nameDeaths([raw(0x105), raw(0x106)], await openNames(), new Map([["400105", undefined]]));
    expect(withoutKinds(new Map([["A", dead]])).get("A")).toMatchObject([{ id: "skyrim.esm|105", hasSpoken: true }]);
  });
});

describe("readDeaths", () => {
  const file = "Save1_0A1B2C3D_0_4272796E6A61_RiverwoodWorld_000230_20261201200000_3_1";
  const saves = "H:\\Documents\\My Games\\Skyrim Special Edition\\Saves";
  const dead = () =>
    save({ plugins: ["Skyrim.esm"], changeForms: [changeForm(0x400102, ACTOR, LIFE_STATE, actorData([], DEAD, PLAYER))] });
  const history = JSON.stringify([
    { time: 20107181200, id: [0x40, 0x01, 0x02], speaker: "Old Grey", lines: [{ line: "Help me.", wav: "" }] },
  ]);
  const read = (files: Record<string, Uint8Array | string>, gameDataDir = data) => {
    const io = filesIo({ [`${data}\\Skyrim.esm`]: skyrim(), ...files });
    return createSkyrimModule(io, { gameDataDir }).readDeaths!(io, "0A1B2C3D", [file, "Save0_rotated_out"]);
  };

  it("knows who has spoken from the dialogue history of the same save", async () => {
    const deaths = await read({ [`${saves}\\${file}.ess`]: dead(), [`${saves}\\DialogueHistory\\${file}.json`]: history });
    expect([...deaths]).toEqual([
      [file, [{ id: "skyrim.esm|102", name: "Old Grey", isByPlayer: true, hasSpoken: true }]],
    ]);
  });

  it("leaves out a save it cannot read, or whose dialogue it cannot read", async () => {
    expect((await read({ [`${saves}\\${file}.ess`]: new Uint8Array(u16(4)) })).size).toBe(0);
    expect((await read({ [`${saves}\\${file}.ess`]: dead(), [`${saves}\\DialogueHistory\\${file}.json`]: "{" })).size).toBe(0);
  });

  it("says nothing rather than nobody without the game's data", async () => {
    expect((await read({ [`${saves}\\${file}.ess`]: dead() }, "D:\\Elsewhere")).size).toBe(0);
  });
});

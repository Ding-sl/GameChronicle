import { describe, expect, it } from "vitest";
import {
  enabledGameIds,
  newGameIds,
  withGameEnabled,
  withGamesSeen,
  withManualGameAdded,
  withManualGameRemoved,
} from "../src/core/activation";
import {
  classifyInstalledGames,
  folderFromExe,
  folderName,
  type InstalledGame,
  installFolder,
  nameFromExe,
  requestLink,
  scanInstalledGames,
} from "../src/core/games/installed";
import { createKingdomCome2Module } from "../src/core/games/kingdomcome2";
import { createMassEffectModule } from "../src/core/games/masseffect";
import type { GameRegistry } from "../src/core/io";
import type { AppConfig } from "../src/core/store";
import { type Warning, withWarnings } from "../src/core/warnings";
import { filesIo } from "./skyrimFixtures";

const STEAM = "C:\\Program Files (x86)\\Steam";
const LIBRARY = "E:\\SteamLibrary";
const acf = (appid: string, name: string, dir: string) =>
  `"AppState"\n{\n\t"appid"\t\t"${appid}"\n\t"name"\t\t"${name}"\n\t"installdir"\t\t"${dir}"\n}`;

function setup(registry: Partial<GameRegistry> = {}) {
  const io = filesIo({
    [`${STEAM}\\steamapps\\libraryfolders.vdf`]: `"libraryfolders"\n{\n\t"1"\n\t{\n\t\t"path"\t\t"E:\\\\SteamLibrary"\n\t}\n}`,
    [`${STEAM}\\steamapps\\appmanifest_489830.acf`]: acf("489830", "The Elder Scrolls V: Skyrim Special Edition", "Skyrim Special Edition"),
    [`${STEAM}\\steamapps\\appmanifest_228980.acf`]: acf("228980", "Steamworks Common Redistributables", "Steamworks Shared"),
    [`${STEAM}\\steamapps\\common\\Skyrim Special Edition\\SkyrimSE.exe`]: "",
    [`${LIBRARY}\\steamapps\\appmanifest_400.acf`]: acf("400", "Portal", "Portal"),
    [`${LIBRARY}\\steamapps\\common\\Portal\\hl2.exe`]: "",
    // Records left behind once the folder is gone.
    [`${LIBRARY}\\steamapps\\appmanifest_500.acf`]: acf("500", "Deleted By Hand", "Deleted By Hand"),
    "P:\\Epic\\EpicGamesLauncher\\Data\\Manifests\\C.item": JSON.stringify({
      DisplayName: "Uninstalled Epic Game",
      InstallLocation: "F:\\Epic\\Gone",
      AppCategories: ["games"],
    }),
    "P:\\Epic\\EpicGamesLauncher\\Data\\Manifests\\A.item": JSON.stringify({
      DisplayName: "Alan Wake 2",
      InstallLocation: "F:\\Epic\\AlanWake2",
      LaunchExecutable: "AlanWake2.exe",
      AppCategories: ["public", "games", "applications"],
    }),
    "F:\\Epic\\AlanWake2\\AlanWake2.exe": "",
    "M:\\GOG\\Witcher 3\\witcher3.exe": "",
    "P:\\Epic\\EpicGamesLauncher\\Data\\Manifests\\B.item": JSON.stringify({
      DisplayName: "Unreal Engine",
      InstallLocation: "F:\\Epic\\UE",
      AppCategories: ["engines"],
    }),
    "D:\\XboxGames\\Starfield\\Content\\Starfield.exe": "",
    "D:\\XboxGames\\GameSave\\x": "",
    "M:\\Games\\Example Game\\ExampleGame.exe": "",
    "M:\\Games\\Other Game\\Binaries\\Win64\\Other.exe": "",
    "H:\\AppData\\Roaming\\SomeLauncher\\java\\bin\\javaw.exe": "",
  });
  io.readGameRegistry = async () => ({
    steamPath: null,
    programData: "P:",
    gogGames: [
      { name: "The Witcher 3", path: "M:\\GOG\\Witcher 3" },
      { name: "Removed GOG Game", path: "M:\\GOG\\Removed" },
    ],
    recognizedExes: [
      "M:\\Games\\Example Game\\ExampleGame.exe",
      "M:\\Games\\Other Game\\Binaries\\Win64\\Other.exe",
      `${LIBRARY}\\steamapps\\common\\Portal\\hl2.exe`,
      "M:\\Uninstalled\\Gone.exe",
      "H:\\AppData\\Roaming\\SomeLauncher\\java\\bin\\javaw.exe",
    ],
    installedPrograms: [],
    ...registry,
  });
  return io;
}

const MODULES = [
  { id: "skyrim-se", steamAppIds: ["489830"], processNames: ["SkyrimSE.exe"] },
  { id: "example-game", steamAppIds: ["999999"], processNames: ["ExampleGame.exe"] },
];

describe("scanInstalledGames", () => {
  it("reads Steam, Epic, GOG, Xbox and Windows' recognized games still on the disk", async () => {
    const games = await scanInstalledGames(setup());
    expect(games.map((g) => `${g.source}:${g.name}`)).toEqual([
      "steam:The Elder Scrolls V: Skyrim Special Edition",
      "steam:Portal",
      "epic:Alan Wake 2",
      "gog:The Witcher 3",
      "xbox:Starfield",
      "windows:Example Game",
      "windows:Other Game",
    ]);
  });

  it("splits supported games from the others, each name once", async () => {
    const io = setup();
    const result = await classifyInstalledGames(io, await scanInstalledGames(io), MODULES);
    expect([...result.supported].sort()).toEqual(["example-game", "skyrim-se"]);
    expect(result.installs.get("skyrim-se")?.steamAppId).toBe("489830");
    expect(result.installs.get("example-game")?.exePath).toBe("M:\\Games\\Example Game\\ExampleGame.exe");
    expect(result.unsupported).toEqual(["Alan Wake 2", "Other Game", "Portal", "Starfield", "The Witcher 3"]);
    expect(result.unsupportedInstalls.get("Portal")?.steamAppId).toBe("400");
  });

  it("recognizes a copy by its executable, wherever it was bought", async () => {
    const io = setup();
    for (const path of [
      `${LIBRARY}\\steamapps\\common\\Portal\\Racer.exe`,
      "M:\\GOG\\Witcher 3\\bin\\Witcher.exe",
      "F:\\Epic\\AlanWake2\\Bin\\Win64Release\\Knight.exe",
      "K:\\Ring\\Game\\Ring.exe",
      "K:\\Desert\\bin64\\Desert.exe",
      "K:\\Trilogy\\Game\\One\\Binaries\\Win64\\Effect.exe",
      // Another game's executable, for a module that gives its Steam id.
      `${LIBRARY}\\steamapps\\common\\Portal\\Wizard.exe`,
    ]) io.files.set(path, new Uint8Array());
    const modules = [
      { id: "wizard", steamAppIds: ["1"], processNames: ["Wizard.exe"] },
      { id: "racer", processNames: ["Racer.exe", "Racer-Shipping.exe"] },
      { id: "witcher", steamAppIds: ["2"], processNames: ["witcher.exe"] },
      { id: "knight", steamAppIds: ["3"], processNames: ["Knight.exe"] },
      { id: "ring", steamAppIds: ["4"], processNames: ["ring.exe"] },
      { id: "desert", steamAppIds: ["6"], processNames: ["Desert.exe"] },
      { id: "effect", steamAppIds: ["5"], processNames: ["Effect.exe"] },
    ];
    const added = ["Ring", "Desert", "Trilogy"].map((folder) => ({ name: `My ${folder}`, path: `K:\\${folder}` }));
    const result = await classifyInstalledGames(io, await scanInstalledGames(io, added), modules);
    expect([...result.installs].map(([id, { name }]) => [id, name])).toEqual([
      ["ring", "My Ring"],
      ["desert", "My Desert"],
      ["effect", "My Trilogy"],
      ["racer", "Portal"],
      ["knight", "Alan Wake 2"],
      ["witcher", "The Witcher 3"],
    ]);
  });

  it.each([
    ["the first Kingdom Come", "Win64", "rataje", []],
    ["the first one again, from another store", "Win64MasterMasterEpicPGO", "rataje", []],
    ["the second", "Win64MasterMasterEpicPGO", "trosecko", ["kingdom-come-2"]],
  ])("does not take one game for another with the same executable: %s", async (_what, build, level, supported) => {
    const io = setup();
    const installDir = "M:\\Games\\Kingdom";
    const exePath = `${installDir}\\Bin\\${build}\\KingdomCome.exe`;
    for (const path of [exePath, `${installDir}\\Data\\Levels\\${level}\\level.pak`]) io.files.set(path, new Uint8Array());
    // By its folder, by the executable its launcher names, or by that alone.
    const copies: InstalledGame[] = [
      { name: "Kingdom", source: "gog", installDir },
      { name: "Kingdom", source: "epic", installDir, exePath: exePath.replaceAll("\\", "/") },
      { name: "Kingdom", source: "windows", exePath },
    ];
    for (const copy of copies) {
      const { supported: found } = await classifyInstalledGames(io, [copy], [createKingdomCome2Module(io)]);
      expect([...found], copy.source).toEqual(supported);
    }
  });

  it.each([
    ["the original Mass Effect 2", "Binaries\\MassEffect2.exe", []],
    ["the original Mass Effect 3", "Binaries\\Win32\\MassEffect3.exe", []],
    ["the Legendary Edition", "Game\\ME3\\Binaries\\Win64\\MassEffect3.exe", ["mass-effect-legendary-edition"]],
  ])("tells the Legendary Edition from the games it gathers: %s", async (_what, exe, supported) => {
    const io = setup();
    const installDir = "M:\\Games\\Effect";
    const exePath = `${installDir}\\${exe}`;
    io.files.set(exePath, new Uint8Array());
    const copies: InstalledGame[] = [
      { name: "Effect", source: "steam", steamAppId: "1", installDir, exePath },
      { name: "Effect", source: "epic", exePath: exePath.replaceAll("\\", "/") },
      { name: "Effect", source: "windows", exePath },
      { name: "Effect", source: "manual", installDir },
    ];
    for (const copy of copies) {
      const { supported: found } = await classifyInstalledGames(io, [copy], [createMassEffectModule(io)]);
      expect([...found], copy.source).toEqual(supported);
    }
  });

  it("says which folder it could not read, and still goes through the other games", async () => {
    const io = setup();
    const unread = "M:\\GOG\\Witcher 3";
    io.files.set("F:\\Epic\\AlanWake2\\Knight.exe", new Uint8Array());
    const games = await scanInstalledGames(io);
    const listDir = io.listDir.bind(io);
    io.listDir = async (path) => {
      if (path === unread) throw new Error("Access denied");
      return listDir(path);
    };
    const warnings: Warning[] = [];
    const modules = [
      { id: "witcher", processNames: ["Witcher.exe"] },
      { id: "knight", processNames: ["Knight.exe"] },
    ];
    const result = await withWarnings((warning) => warnings.push(warning), () => classifyInstalledGames(io, games, modules));
    expect([...result.supported]).toEqual(["knight"]);
    expect(result.unsupported).toContain("The Witcher 3");
    expect(warnings.map(({ subject }) => subject)).toEqual([unread]);
    expect(warnings[0].message).not.toContain("Witcher");
  });

  it("still reads the files when the registry is not available", async () => {
    const io = setup();
    delete io.readGameRegistry;
    const games = await scanInstalledGames(io);
    expect(games.map((g) => g.source)).toEqual(["steam", "steam", "xbox"]);
  });
});

describe("games outside launchers", () => {
  const PROGRAMS = {
    // Unreal: an engine folder, the project's packs and its shipping exe.
    "J:\\Sky Sword\\Engine\\Binaries\\Win64\\CrashReportClient.exe": "",
    "J:\\Sky Sword\\SKS\\Content\\Paks\\SKS-Windows.pak": "",
    "J:\\Sky Sword\\SKS\\Binaries\\Win64\\SKS-Win64-Shipping.exe": "",
    "J:\\Sky Sword\\unins000.exe": "",
    // Unity, Source 2 and Godot.
    "J:\\Lantern\\UnityPlayer.dll": "",
    "J:\\Lantern\\Lantern.exe": "",
    "J:\\Lantern\\Lantern_Data\\level0": "",
    "J:\\Echo Station\\game\\bin\\win64\\echo.exe": "",
    "J:\\Moss Path\\MossPath.exe": "",
    "J:\\Moss Path\\MossPath.pck": "",
    // Software, and a game already found by Steam.
    "J:\\Tools\\Archiver\\archiver.exe": "",
    "J:\\Tools\\Archiver\\Engine\\Binaries\\x.dll": "",
  };
  const programs = [
    { name: "Sky Sword", path: "J:/Sky Sword/" },
    { name: "Lantern", path: "J:\\Lantern\\" },
    { name: "Echo Station", path: "J:\\Echo Station" },
    { name: "Moss Path", path: "J:\\Moss Path" },
    { name: "Archiver", path: "J:\\Tools\\Archiver" },
    { name: "Steam App 400", path: `${LIBRARY}\\steamapps\\common\\Portal\\` },
    { name: "Gone Game", path: "J:\\Gone" },
  ];
  const withPrograms = () => {
    const io = setup({ installedPrograms: programs });
    for (const [path, data] of Object.entries(PROGRAMS)) io.files.set(path, new TextEncoder().encode(data));
    return io;
  };

  it("keeps the uninstall list's programs built with a known engine", async () => {
    const games = (await scanInstalledGames(withPrograms())).filter((g) => g.source === "installer");
    expect(games).toEqual([
      {
        name: "Sky Sword",
        source: "installer",
        installDir: "J:\\Sky Sword",
        exePath: "J:\\Sky Sword\\SKS\\Binaries\\Win64\\SKS-Win64-Shipping.exe",
      },
      { name: "Lantern", source: "installer", installDir: "J:\\Lantern", exePath: "J:\\Lantern\\Lantern.exe" },
      { name: "Echo Station", source: "installer", installDir: "J:\\Echo Station" },
      { name: "Moss Path", source: "installer", installDir: "J:\\Moss Path", exePath: "J:\\Moss Path\\MossPath.exe" },
    ]);
  });

  it("puts the folders added by hand first, under their name, over other records of them", async () => {
    const io = withPrograms();
    io.files.set("K:\\Mods\\Skyrim\\SkyrimSE.exe", new Uint8Array());
    const games = await scanInstalledGames(io, [
      { name: "Sky Sword: Remastered", path: "J:\\Sky Sword" },
      { name: "My Portal", path: `${LIBRARY}\\steamapps\\common\\Portal` },
      { name: "Modded Skyrim", path: "K:\\Mods\\Skyrim" },
      { name: "Unplugged Drive", path: "Z:\\Game" },
    ]);
    expect(games.slice(0, 3).map((g) => `${g.source}:${g.name}`)).toEqual([
      "manual:Sky Sword: Remastered",
      "manual:My Portal",
      "manual:Modded Skyrim",
    ]);
    expect(games[0].exePath).toBe("J:\\Sky Sword\\SKS\\Binaries\\Win64\\SKS-Win64-Shipping.exe");
    const names = games.map((g) => g.name);
    expect(names).not.toContain("Sky Sword");
    expect(names).not.toContain("Portal");
    expect(names).not.toContain("Unplugged Drive");
    const result = await classifyInstalledGames(io, games, MODULES);
    expect(result.installs.get("skyrim-se")?.source).toBe("manual");
    expect(result.supportedNames).toEqual(expect.arrayContaining(["Modded Skyrim", "The Elder Scrolls V: Skyrim Special Edition"]));
    expect(result.unsupported).toContain("Sky Sword: Remastered");
  });

  it("records a folder once, renamed when added again, and forgets it", () => {
    const config: AppConfig = { lastCharacter: {}, model: "sonnet", gameSettings: {} };
    const added = withManualGameAdded(config, { name: " Sky Sword ", path: "J:/Sky Sword/" });
    expect(added.manualGames).toEqual([{ name: "Sky Sword", path: "J:\\Sky Sword" }]);
    const renamed = withManualGameAdded(added, { name: "Sky Sword II", path: "j:\\sky sword" });
    expect(renamed.manualGames?.map((g) => g.name)).toEqual(["Sky Sword II"]);
    expect(withManualGameRemoved(renamed, "J:\\Sky Sword\\").manualGames).toEqual([]);
  });
});

describe("folderName", () => {
  it("proposes the folder's own name", () => {
    expect(folderName("M:\\Games\\Sky Sword")).toBe("Sky Sword");
    expect(folderName("M:\\Games\\Sky Sword\\")).toBe("Sky Sword");
    expect(folderName("M:\\")).toBe("M");
  });
});

describe("nameFromExe", () => {
  it("skips folders that say nothing about the game", () => {
    expect(nameFromExe("M:\\Games\\Other Game\\Binaries\\Win64\\Other.exe")).toBe("Other Game");
    expect(nameFromExe("C:\\bin\\Tool.exe")).toBe("Tool");
    expect(nameFromExe("D:\\Game\\Foo\\Foo.exe")).toBe("Foo");
  });

  it("names a part of a game after the game", () => {
    expect(nameFromExe("M:\\Saga Edition\\Game\\Part1\\Binaries\\Win64\\Part1.exe")).toBe("Saga Edition");
    expect(nameFromExe("M:\\Saga Edition\\Game\\Launcher\\Launcher.exe")).toBe("Saga Edition");
    expect(nameFromExe("F:\\Jeux\\Studio\\Arena\\Game\\Arena.exe")).toBe("Arena");
  });
});

describe("activation", () => {
  const config: AppConfig = { lastCharacter: {}, model: "sonnet", gameSettings: {} };
  const IDS = ["skyrim-se", "example-game"];

  it("enables games that already have data when the config predates the hub", async () => {
    const io = filesIo({ "A:\\skyrim-se\\0A1B2C3D\\notes.json": "{}" });
    expect(await enabledGameIds(io, config, IDS)).toEqual(["skyrim-se"]);
    const withSettings = { ...config, gameSettings: { "example-game": { saveDir: "S:\\saves" } } };
    expect(await enabledGameIds(io, withSettings, IDS)).toEqual(["skyrim-se", "example-game"]);
  });

  it("follows the saved list once there is one, ignoring unknown games", async () => {
    const io = filesIo({ "A:\\skyrim-se\\0A1B2C3D\\notes.json": "{}" });
    expect(await enabledGameIds(io, { ...config, enabledGames: ["gone", "example-game"] }, IDS)).toEqual([
      "example-game",
    ]);
    const off = withGameEnabled(config, ["skyrim-se"], "skyrim-se", false);
    expect(await enabledGameIds(io, off, IDS)).toEqual([]);
  });

  it("points out supported games found for the first time", () => {
    expect(newGameIds(config, [], ["example-game"])).toEqual(["example-game"]);
    expect(newGameIds(withGamesSeen(config, ["example-game"]), [], ["example-game"])).toEqual([]);
    expect(newGameIds(config, ["example-game"], ["example-game"])).toEqual([]);
  });
});

describe("installFolder", () => {
  const io = filesIo({
    "M:\\Games\\Other Game\\Binaries\\Win64\\Other.exe": "",
    "F:\\Epic\\AlanWake2\\AlanWake2.exe": "",
    "D:\\Mods\\Skyrim\\SkyrimSE.exe": "",
  });

  it("takes the launcher's folder, else the folder named after the game, else the module's", async () => {
    expect(await installFolder(io, { name: "Alan Wake 2", source: "epic", installDir: "F:\\Epic\\AlanWake2" })).toBe(
      "F:\\Epic\\AlanWake2",
    );
    expect(
      await installFolder(io, { name: "Other Game", source: "windows", exePath: "M:\\Games\\Other Game\\Binaries\\Win64\\Other.exe" }),
    ).toBe("M:\\Games\\Other Game");
    expect(await installFolder(io, undefined, { installDir: async () => "D:\\Mods\\Skyrim" })).toBe("D:\\Mods\\Skyrim");
  });

  it("gives nothing when no folder is on the disk", async () => {
    expect(await installFolder(io, { name: "Portal", source: "steam", installDir: "E:\\Gone\\Portal" })).toBeNull();
    expect(await installFolder(io, undefined, { installDir: async () => null })).toBeNull();
    expect(await installFolder(io, undefined)).toBeNull();
  });

  it("finds the game's folder above the generic ones", () => {
    expect(folderFromExe("M:\\Saga Edition\\Game\\Part1\\Binaries\\Win64\\Part1.exe")).toBe("M:\\Saga Edition");
    expect(folderFromExe("C:\\bin\\Tool.exe")).toBe("C:\\bin");
  });
});

describe("support request", () => {
  it("names the store only when a launcher knows the game", () => {
    const store = (source?: "gog" | "manual") =>
      requestLink("Saga", source && { name: "Saga", source });
    expect(store("gog")).toEqual({ gameRequest: { game: "Saga", store: "gog" } });
    expect(store("manual")).toEqual({ gameRequest: { game: "Saga", store: null } });
    expect(store()).toEqual({ gameRequest: { game: "Saga", store: null } });
  });
});

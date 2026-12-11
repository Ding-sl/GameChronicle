import { describe, expect, it } from "vitest";
import { findArtwork, initialsOf } from "../src/core/games/artwork";
import { filesIo } from "./skyrimFixtures";

const STEAM = "C:\\Program Files (x86)\\Steam";
const CACHE = `${STEAM}\\appcache\\librarycache`;

function io(files: Record<string, string>) {
  return filesIo({ [`${STEAM}\\steamapps\\libraryfolders.vdf`]: '"libraryfolders"\n{\n}', ...files });
}

describe("findArtwork", () => {
  it("takes Steam's cached images by app id, plain names first, and its square icon", async () => {
    const art = await findArtwork(
      io({
        [`${CACHE}\\489830\\header.jpg`]: "",
        [`${CACHE}\\489830\\library_600x900.jpg`]: "",
        [`${CACHE}\\489830\\library_hero.jpg`]: "",
        [`${CACHE}\\489830\\library_hero_blur.jpg`]: "",
        [`${CACHE}\\489830\\0a1b\\library_600x900_french.jpg`]: "",
        [`${CACHE}\\489830\\0123456789abcdef0123456789abcdef01234567.jpg`]: "",
        [`${CACHE}\\489830\\0a1b\\aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg`]: "",
      }),
      { steamAppIds: ["489830"] },
    );
    expect(art).toEqual({
      banner: `${CACHE}\\489830\\header.jpg`,
      cover: `${CACHE}\\489830\\library_600x900.jpg`,
      hero: `${CACHE}\\489830\\library_hero.jpg`,
      icon: `${CACHE}\\489830\\0123456789abcdef0123456789abcdef01234567.jpg`,
    });
  });

  it("falls back to localized images in hashed folders, and to the older flat layout", async () => {
    const art = await findArtwork(
      io({
        [`${CACHE}\\400\\5bed\\library_header_french.jpg`]: "",
        [`${CACHE}\\400\\1605\\library_600x900_french.jpg`]: "",
        [`${CACHE}\\400_library_hero.jpg`]: "",
      }),
      { steamAppIds: ["400"] },
    );
    expect(art).toEqual({
      banner: `${CACHE}\\400\\5bed\\library_header_french.jpg`,
      cover: `${CACHE}\\400\\1605\\library_600x900_french.jpg`,
      hero: `${CACHE}\\400_library_hero.jpg`,
    });
  });

  it("finds the executable in the module's install folder for its icon", async () => {
    const art = await findArtwork(io({ "M:\\Games\\Example Game\\ExampleGame.exe": "" }), {
      steamAppIds: ["3669870"],
      processNames: ["ExampleGame.exe"],
      installDir: async () => "M:\\Games\\Example Game",
    });
    expect(art).toEqual({ exe: "M:\\Games\\Example Game\\ExampleGame.exe" });
  });

  it("uses the GOG icon and the executable a launcher names", async () => {
    const art = await findArtwork(
      io({ "M:\\GOG\\Witcher 3\\goggame-1207664663.ico": "", "M:\\GOG\\Witcher 3\\bin\\witcher3.exe": "" }),
      {},
      { name: "The Witcher 3", source: "gog", installDir: "M:\\GOG\\Witcher 3", exePath: "M:\\GOG\\Witcher 3\\bin\\witcher3.exe" },
    );
    expect(art).toEqual({
      logo: "M:\\GOG\\Witcher 3\\goggame-1207664663.ico",
      exe: "M:\\GOG\\Witcher 3\\bin\\witcher3.exe",
    });
  });

  it("resolves the Xbox package logo through its largest scale qualifier", async () => {
    const dir = "D:\\XboxGames\\Starfield";
    const art = await findArtwork(
      io({
        [`${dir}\\Content\\appxmanifest.xml`]:
          '<Package><Properties><Logo>Assets\\StoreLogo.png</Logo></Properties><uap:VisualElements Square150x150Logo="Assets\\Square150.png" /></Package>',
        [`${dir}\\Content\\Assets\\Square150.scale-100.png`]: "",
        [`${dir}\\Content\\Assets\\Square150.scale-200.png`]: "",
        [`${dir}\\Content\\Assets\\StoreLogo.png`]: "",
      }),
      {},
      { name: "Starfield", source: "xbox", installDir: dir },
    );
    expect(art).toEqual({ logo: `${dir}\\Content\\Assets\\Square150.scale-200.png` });
  });

  it("finds nothing for a game no launcher caches and without a known folder", async () => {
    expect(await findArtwork(io({}), { steamAppIds: ["1"], processNames: ["Game.exe"] })).toEqual({});
  });
});

describe("initialsOf", () => {
  it("takes the first letters of the first two words, skipping a leading article", () => {
    expect(initialsOf("CONTROL Resonant")).toBe("CR");
    expect(initialsOf("The Elder Scrolls V: Skyrim")).toBe("ES");
    expect(initialsOf("Portal")).toBe("P");
    expect(initialsOf("The")).toBe("T");
  });
});

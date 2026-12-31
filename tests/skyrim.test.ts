import { describe, expect, it } from "vitest";
import { createSkyrimModule } from "../src/core/games/skyrim";
import { gameDateLabel, parseDialogueHistory, voiceHint } from "../src/core/games/skyrim/dialogueHistory";
import { parsePlaytime, parseSaveHeader, parseSaveName } from "../src/core/games/skyrim/saveFile";
import { filesIo, replaceAsCopied } from "./skyrimFixtures";

function wstring(text: string): number[] {
  const bytes = [...new TextEncoder().encode(text)];
  return [bytes.length & 0xff, bytes.length >> 8, ...bytes];
}

function u32(n: number): number[] {
  return [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
}

describe("parseSaveName", () => {
  it("reads id, hex name, cell, playtime, date and level", () => {
    const save = parseSaveName(
      "Save10_0A1B2C3D_0_4272796E6A61_DBMEngelmannsRest_000436_20261209202121_2_1",
    );
    expect(save).toMatchObject({
      kind: "Save",
      characterId: "0A1B2C3D",
      characterName: "Brynja",
      cell: "DBMEngelmannsRest",
      playtimeSec: 4 * 3600 + 36 * 60,
      level: 2,
    });
    expect(new Date(save!.realTimeMs).getHours()).toBe(20);
  });

  it("keeps underscores inside the cell name", () => {
    expect(parseSaveName("Quicksave0_0A1B2C3D_0_4272796E6A61_Some_Cell_000551_20261209220000_5_1")?.cell)
      .toBe("Some_Cell");
  });

  it("rejects other files", () => {
    expect(parseSaveName("PhotoMode")).toBeNull();
  });
});

describe("parseSaveHeader", () => {
  it("reads name, level, location and playtime", () => {
    const bytes = new Uint8Array([
      ...new TextEncoder().encode("TESV_SAVEGAME"),
      ...u32(100), ...u32(12), ...u32(11),
      ...wstring("Brynja"),
      ...u32(5),
      ...wstring("Sanctuaire de Méridion"),
      ...wstring("005.51.14"),
      ...wstring("NordRace"),
    ]);
    expect(parseSaveHeader(bytes)).toEqual({
      playerName: "Brynja",
      level: 5,
      location: "Sanctuaire de Méridion",
      playtimeSec: 5 * 3600 + 51 * 60 + 14,
    });
  });

  it("refuses a non-save file", () => {
    expect(() => parseSaveHeader(new Uint8Array(64))).toThrow(/magic/);
  });

  it("parses playtime strings", () => {
    expect(parsePlaytime("001.39.18")).toBe(3600 + 39 * 60 + 18);
    expect(parsePlaytime("bad")).toBe(0);
  });
});

describe("dialogue history", () => {
  it("labels in-game dates with the Tamrielic calendar", () => {
    expect(gameDateLabel(20107181200)).toBe("18 Last Seed 4E 201, 12:00");
  });

  it("derives a voice hint from the wav path", () => {
    expect(voiceHint("Sound\\Voice\\Skyrim.esm\\MaleNord\\MQ102B__00012345_1.wav")).toBe("MaleNord · MQ102B");
  });

  it("marks lines without voice file as the player's", () => {
    const json = JSON.stringify([
      {
        time: 20107171524,
        id: [66, 191, 158],
        lines: [
          { line: "Venez à Vendeaume.", wav: "Sound\\Voice\\Skyrim.esm\\MaleNord\\MQ102B__1.wav" },
          { line: "Peut-être.", wav: "" },
        ],
      },
    ]);
    const [entry] = parseDialogueHistory(new TextEncoder().encode(json));
    expect(entry.speakerId).toBe("42BF9E");
    expect(entry.lines.map((l) => l.isPlayer)).toEqual([false, true]);
  });

  it("refuses a file that is not a list of entries, rather than finding no dialogue in it", () => {
    for (const json of ["{}", "null", '"[]"']) {
      expect(() => parseDialogueHistory(new TextEncoder().encode(json))).toThrow(/list/);
    }
    expect(parseDialogueHistory(new TextEncoder().encode("[]"))).toEqual([]);
  });

  it("falls back to Windows-1252 when the file is not UTF-8", () => {
    const text = '[{"time":20107192036,"lines":[{"line":"étripe","wav":""}]}]';
    const bytes = new Uint8Array([...text].map((c) => (c === "é" ? 0xe9 : c.charCodeAt(0))));
    expect(parseDialogueHistory(bytes)[0].lines[0].text).toBe("étripe");
  });
});

describe("backup", () => {
  it("makes a copy again when the game replaced the save meanwhile, or when it was cut short", async () => {
    const name = "Save1_0A1B2C3D_0_4272796E6A61_Cell_000101_20261209202101_2_1";
    const io = filesIo({ [`S:\\Saves\\${name}.ess`]: "a whole save", [`S:\\Saves\\${name}.skse`]: "its script data" });
    const game = createSkyrimModule(io, { documentsDir: "S:", backupRoot: "B:", gameDataDir: "M:" });
    const copyOf = (path: string) => [...io.files.keys()].find((p) => p.startsWith("B:") && p.endsWith(path));
    replaceAsCopied(io, `${name}.ess`);
    expect(await game.backup(io, "0A1B2C3D")).toMatchObject({ copied: 1, skipped: 1 });
    expect(copyOf(`${name}.ess`)).toBeUndefined();
    expect(await game.backup(io, "0A1B2C3D")).toMatchObject({ copied: 1, skipped: 1 });

    const copy = copyOf(`${name}.ess`)!;
    const whole = io.files.get(copy)!;
    io.files.set(copy, whole.subarray(0, 5));
    expect(await game.backup(io, "0A1B2C3D")).toMatchObject({ copied: 1, skipped: 1 });
    expect(io.files.get(copy)).toEqual(whole);
  });

  it("goes on without a copy it cannot make again, but fails when it can make none", async () => {
    const names = [1, 2].map((n) => `Save${n}_0A1B2C3D_0_4272796E6A61_Cell_00010${n}_2026120920210${n}_2_1.ess`);
    const io = filesIo(Object.fromEntries(names.map((name) => [`S:\\Saves\\${name}`, "a whole save"])));
    const game = createSkyrimModule(io, { documentsDir: "S:", backupRoot: "B:", gameDataDir: "M:" });
    const copies = () => [...io.files.keys()].filter((p) => p.startsWith("B:"));
    await game.backup(io, "0A1B2C3D");
    const [first, second] = copies();
    io.files.set(first, new Uint8Array(3));
    io.files.delete(second);
    const { copyFile } = io;
    let locked = first;
    io.copyFile = async (src, dst, seen) => {
      if (dst === locked) throw new Error("locked");
      return copyFile(src, dst, seen);
    };
    expect(await game.backup(io, "0A1B2C3D")).toMatchObject({ copied: 1, skipped: 1 });
    expect(copies()).toEqual([first, second]);

    io.files.delete(second);
    locked = second;
    await expect(game.backup(io, "0A1B2C3D")).rejects.toThrow("locked");
  });
});

describe("unreadable dialogue history", () => {
  it("is told apart from a save without one", async () => {
    const histories = "S:\\Saves\\DialogueHistory";
    const save = (n: number) => `Save${n}_0A1B2C3D_0_4272796E6A61_Cell_00010${n}_2026120920210${n}_2_1`;
    const io = filesIo({
      [`S:\\Saves\\${save(1)}.ess`]: "save",
      [`S:\\Saves\\${save(2)}.ess`]: "save",
      [`S:\\Saves\\${save(3)}.ess`]: "save",
      [`${histories}\\${save(1)}.json`]: "[]",
      [`${histories}\\${save(2)}.json`]: "[{",
    });
    const game = createSkyrimModule(io, { documentsDir: "S:", backupRoot: "B:", gameDataDir: "M:" });
    const data = await game.loadCharacter(io, "0A1B2C3D");
    expect(data.saves.map((s) => s.isDialogueUnreadable)).toEqual([undefined, true, undefined]);
    expect([...data.historyBySave.keys()]).toEqual([save(1)]);
  });
});

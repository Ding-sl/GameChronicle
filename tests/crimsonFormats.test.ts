import { describe, expect, it } from "vitest";
import { parsePaloc, parseStaticTable } from "../src/core/games/crimson/archive";
import { chacha20, hashLittle } from "../src/core/games/crimson/crypto";
import { parseParc, readObjects } from "../src/core/games/crimson/parc";
import { cleanText } from "../src/core/games/crimson/progress";
import { decryptSave, localSecondsToMs, readLobby, readSave } from "../src/core/games/crimson/saveFile";
import { loadGameTexts, recordTexts, TEXT } from "../src/core/games/crimson/texts";
import { archiveFolder, lobbyFile, palocFile, parcBlob, saveContainer, saveFile, staticTable, textKey } from "./crimsonFixtures";
import { filesIo, text, u16, u32 } from "./skyrimFixtures";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

describe("chacha20", () => {
  it("matches the RFC 8439 test vector", () => {
    const key = Uint8Array.from({ length: 32 }, (_, i) => i);
    // Counter 1 in the first four bytes, then the RFC's nonce.
    const iv = Uint8Array.from([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x4a, 0, 0, 0, 0]);
    const plain = text("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
    const cipher = chacha20(key, iv, Uint8Array.from(plain));
    expect(hex(cipher.subarray(0, 32))).toBe("6e2e359a2568f98041ba0728dd0d6981e97e7aec1d4360c20a27afccfd9fae0b");
    expect([...chacha20(key, iv, cipher)]).toEqual(plain);
  });
});

describe("hashLittle", () => {
  it("matches lookup3's own test values", () => {
    expect(hashLittle(new Uint8Array(), 0)).toBe(0xdeadbeef);
    const phrase = Uint8Array.from(text("Four score and seven years ago"));
    expect(hashLittle(phrase, 0)).toBe(0x17770551);
    expect(hashLittle(phrase, 1)).toBe(0xcd628161);
  });
});

describe("PARC", () => {
  it("reads nested objects, arrays and lists, and the null marks of absent ones", () => {
    const file = parseParc(
      parcBlob([
        {
          type: "QuestSaveData",
          values: {
            _missionStateList: [
              { type: "MissionStateData", values: { _key: 7, _state: 5, _completedTime: 2 ** 40, _usedTagList: [1, 2] } },
              { type: "MissionStateData", values: { _key: 8, _state: 2 } },
            ],
          },
        },
      ]),
    );
    const [quests] = readObjects(file, "QuestSaveData");
    expect(quests._questStateList).toBeUndefined();
    expect(quests._missionStateList).toEqual([
      { $type: "MissionStateData", _key: 7, _state: 5, _completedTime: 2 ** 40, _usedTagList: [1, 2] },
      { $type: "MissionStateData", _key: 8, _state: 2 },
    ]);
  });

  it("refuses an object whose recorded size does not match", () => {
    const blob = parcBlob([{ type: "TransformSaveData", values: { _fieldSaveDataList: [{ type: "TransformFieldSaveData", values: { _fieldInfoKey: 1 } }] } }]);
    blob[blob.length - 4] += 1; // the element's trailing size
    expect(() => readObjects(parseParc(blob), "TransformSaveData")).toThrow(/size/);
  });

  it("rejects what is not a PARC blob", () => {
    expect(() => parseParc(Uint8Array.from(text("SAVE and more bytes")))).toThrow();
  });
});

describe("save files", () => {
  it("decrypts and decompresses a save container", () => {
    const blob = parcBlob([]);
    expect([...decryptSave(saveContainer(blob))]).toEqual([...blob]);
  });

  it("reads the save time of a lobby as real time", () => {
    const local = 1_800_000_000;
    expect(readLobby(lobbyFile(local))).toEqual({ localSeconds: local, realTimeMs: localSecondsToMs(local) });
  });

  it("reads missions, quests, knowledge and the world clock of a save", () => {
    const save = readSave(
      saveFile({
        missions: [{ key: 101, state: 5, branched: 10, completed: 20 }],
        quests: [{ key: 900, state: 2, branched: 10 }],
        knowledge: [{ key: 55, learned: 12_000 }],
        fieldTimeMs: 3_600_000,
      }),
    );
    expect(save).toEqual({
      missions: [{ key: 101, state: 5, branchedTime: 10, completedTime: 20 }],
      quests: [{ key: 900, state: 2, branchedTime: 10, completedTime: undefined }],
      knowledge: [{ key: 55, learnedTime: 12_000 }],
      fieldTimeMs: 3_600_000,
    });
  });

  it("rejects other files and unknown versions", () => {
    expect(() => decryptSave(Uint8Array.from(text("RMDB")))).toThrow();
    const other = saveFile({});
    other.set(u16(9), 4);
    expect(() => decryptSave(other)).toThrow(/version/);
  });
});

describe("archive formats", () => {
  it("reads a string table encrypted by its name", () => {
    const table = palocFile("quest.paloc", [
      ["123", "Brynja's errand"],
      ["456", "Second"],
    ]);
    expect([...parsePaloc(table, "quest.paloc")]).toEqual([
      ["123", "Brynja's errand"],
      ["456", "Second"],
    ]);
    expect(() => parsePaloc(table, "other.paloc")).toThrow();
  });

  it("finds records and their names by key, whatever the width of the count", () => {
    const records = [
      { key: 70, name: "Knowledge_Brynja", data: [1, 2, 3] },
      { key: 71, name: "", data: [4, 5] },
    ];
    for (const countSize of [2, 4] as const) {
      const { header, body } = staticTable(records, countSize);
      const table = parseStaticTable(header, body);
      expect([...table.record(70)!]).toEqual([1, 2, 3]);
      expect([...table.record(71)!]).toEqual([4, 5]);
      expect([table.name(70), table.name(71), table.name(72)]).toEqual(["Knowledge_Brynja", "", undefined]);
      expect(table.has(72)).toBe(false);
      expect(table.record(72)).toBeUndefined();
    }
  });

  it("refuses a static-info table of another layout, or cut short", () => {
    const { header, body } = staticTable([{ key: 70, name: "Knowledge_Brynja", data: [1, 2, 3] }]);
    // The layout before December 2026: no name, no size.
    const older = Uint8Array.from([...u16(1), ...u32(70), ...u32(0)]);
    for (const wrong of [older, header.subarray(0, -1), Uint8Array.from([...header, 0]), new Uint8Array()]) {
      expect(() => parseStaticTable(wrong, body)).toThrow(/layout/);
    }
    expect(() => parseStaticTable(header, body.subarray(0, 2))).toThrow(/outside/);
  });

  it("reads the game's texts from its archives: names, quest of a mission, developer names", async () => {
    const textRef = (code: number, hash: number) => [...u32(code), ...u32(hash)];
    const tables = {
      questinfo: staticTable([{ key: 900, name: "Quest_Test", data: [...u32(900), ...textRef(TEXT.questName, 1)] }], 4),
      missioninfo: staticTable([
        { key: 11, name: "Mission_Test", data: [...u32(11), ...new Array(37).fill(0), ...u32(900), ...textRef(TEXT.missionName, 2)] },
        { key: 12, name: "Mission_Alone", data: u32(12) },
      ]),
      knowledgeinfo: staticTable([{ key: 500, name: "Knowledge_Test", data: [...u32(500), ...textRef(TEXT.knowledgeName, 3)] }]),
    };
    const files: Record<string, Uint8Array> = Object.fromEntries(
      Object.entries(tables).flatMap(([name, { header, body }]) => [
        [`gamedata/binarystaticinfo__/bin/${name}.staticinfoheader`, header],
        [`gamedata/binarystaticinfo__/bin/${name}.staticinfobody`, body],
      ]),
    );
    const strings = "gamedata/stringtable/binary__/fre";
    files[`${strings}/quest.paloc`] = palocFile("quest.paloc", [
      [textKey(1, TEXT.questName), "Premiers pas"],
      [textKey(2, TEXT.missionName), "La cabane"],
    ]);
    files[`${strings}/knowledge.paloc`] = palocFile("knowledge.paloc", [[textKey(3, TEXT.knowledgeName), "Brynja"]]);
    const texts = await loadGameTexts(filesIo(archiveFolder("M:\\0008", files)), "M:", "fr");
    expect(texts.texts("questinfo", 900).get(TEXT.questName)).toBe("Premiers pas");
    expect(texts.texts("missioninfo", 11).get(TEXT.missionName)).toBe("La cabane");
    expect([texts.questOfMission(11), texts.questOfMission(12)]).toEqual([900, undefined]);
    expect(texts.internalName("knowledgeinfo", 500)).toBe("Knowledge_Test");
  });

  it("names a record's texts by the low half of their keys", () => {
    const record = Uint8Array.from([
      ...u32(4), ...text("Test"), 9, 9,
      ...u32(TEXT.missionName), ...u32(0xabc),
      ...u32(TEXT.missionSummary), ...u32(0xabc),
    ]);
    const strings = new Map([
      [textKey(0xabc, TEXT.missionName), "The Cabin"],
      [textKey(0xabc, TEXT.missionSummary), "You reached the cabin."],
    ]);
    expect([...recordTexts(record, strings)]).toEqual([
      [TEXT.missionName, "The Cabin"],
      [TEXT.missionSummary, "You reached the cabin."],
    ]);
  });

  it("strips the game's markup from texts", () => {
    expect(cleanText("Press {Key:Key_Skill_8} to call.<br/>Then  ride.")).toBe("Press to call. Then ride.");
  });
});

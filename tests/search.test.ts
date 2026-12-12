import { describe, expect, it } from "vitest";
import { filterGroups, foldForSearch, matchesAll, queryWords, splitMatches, type SearchGroup } from "../src/core/search";

describe("queryWords", () => {
  it("folds case and accents and splits on spaces", () => {
    expect(queryWords("  Forêt   d'ÉLAN ")).toEqual(["foret", "d'elan"]);
  });

  it("is empty for a blank query", () => {
    expect(queryWords("   ")).toEqual([]);
  });
});

describe("matchesAll", () => {
  const texts = ["Brynja reaches Rivebois", undefined, "Camilla thanks you"];

  it("needs every word, in any of the texts", () => {
    expect(matchesAll(texts, queryWords("camilla rivebois"))).toBe(true);
    expect(matchesAll(texts, queryWords("camilla blancherive"))).toBe(false);
  });

  it("ignores accents on either side", () => {
    expect(matchesAll(["La Forêt"], queryWords("foret"))).toBe(true);
    expect(matchesAll(["La Foret"], queryWords("forêt"))).toBe(true);
  });

  it("matches nothing without words", () => {
    expect(matchesAll(texts, [])).toBe(false);
  });
});

describe("splitMatches", () => {
  const marked = (text: string, query: string) =>
    splitMatches(text, queryWords(query))
      .map((part) => (part.isMatch ? `[${part.text}]` : part.text))
      .join("");

  it("marks each occurrence of each word in the original text", () => {
    expect(marked("Camilla met camilla", "CAMILLA")).toBe("[Camilla] met [camilla]");
    expect(marked("Brynja in Rivebois", "riv bry")).toBe("[Bry]nja in [Riv]ebois");
  });

  it("keeps accented characters whole", () => {
    expect(marked("Une forêt épaisse", "foret")).toBe("Une [forêt] épaisse");
    expect(marked("café", "cafe")).toBe("[café]");
  });

  it("merges overlapping matches", () => {
    expect(marked("Brynja", "bryn ynja")).toBe("[Brynja]");
  });

  it("leaves text without a match in one piece", () => {
    expect(splitMatches("Nothing here", queryWords("dragon"))).toEqual([{ text: "Nothing here", isMatch: false }]);
  });

  it("works on decomposed input", () => {
    const decomposed = "fore\u0302t";
    expect(foldForSearch(decomposed)).toBe("foret");
    expect(marked(decomposed, "foret")).toBe(`[${decomposed}]`);
  });
});

describe("filterGroups", () => {
  const groups: SearchGroup[] = [
    {
      id: "look",
      texts: ["Apparence"],
      items: [
        { id: "theme", texts: ["Thème", "Clair", "Sombre"] },
        { id: "palette", texts: ["Couleurs", "Forêt"] },
      ],
    },
    { id: "window", texts: ["Fenêtre"], items: [{ id: "tray", texts: ["Zone de notification"] }] },
    { id: "about", texts: ["À propos", "Licence"], items: [] },
  ];

  it("keeps the items found, with their group", () => {
    const found = filterGroups(groups, queryWords("sombre"), "anywhere");
    expect([...found.shown]).toEqual(["look", "theme"]);
    expect(found.count).toBe(1);
  });

  it("keeps a whole group when its title is found", () => {
    const found = filterGroups(groups, queryWords("apparence"), "anywhere");
    expect([...found.shown]).toEqual(["look", "theme", "palette"]);
    expect(found.count).toBe(2);
  });

  it("finds an item from words split between it and its group", () => {
    expect([...filterGroups(groups, queryWords("apparence foret"), "anywhere").shown]).toEqual(["look", "palette"]);
  });

  it("counts a block found as one", () => {
    const found = filterGroups(groups, queryWords("licence"), "anywhere");
    expect([...found.shown]).toEqual(["about"]);
    expect(found.count).toBe(1);
  });

  it("keeps nothing when nothing matches", () => {
    const found = filterGroups(groups, queryWords("brynja"), "anywhere");
    expect(found.shown.size).toBe(0);
    expect(found.count).toBe(0);
  });
});

describe("word-start matching", () => {
  it("finds a word only where a word starts", () => {
    expect(matchesAll(["Game Chronicle"], queryWords("cle"), "wordStart")).toBe(false);
    expect(matchesAll(["Game Chronicle"], queryWords("chron"), "wordStart")).toBe(true);
    expect(matchesAll(["Clé d'accès"], queryWords("acces"), "wordStart")).toBe(true);
    expect(matchesAll(["Game Chronicle"], queryWords("cle"))).toBe(true);
  });

  it("lets every character start a word in scripts written without spaces", () => {
    expect(matchesAll(["搜索设置的标题"], queryWords("设置"), "wordStart")).toBe(true);
  });

  it("marks only the matches at a word's start", () => {
    expect(splitMatches("Clé de Chronicle", ["cle"], "wordStart")).toEqual([
      { text: "Clé", isMatch: true },
      { text: " de Chronicle", isMatch: false },
    ]);
  });
});

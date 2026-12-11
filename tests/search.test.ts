import { describe, expect, it } from "vitest";
import { foldForSearch, matchesAll, queryWords, splitMatches } from "../src/core/search";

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

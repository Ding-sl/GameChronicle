import { describe, expect, it } from "vitest";
import { parseXml, scanXml } from "../src/core/games/xml";

describe("XML", () => {
  it("reads elements, attributes and entities, and passes over comments", () => {
    expect(parseXml('<?xml version="1.0"?><a x="1 &lt; 2"><!-- <b> --><c y="&#233;"/></a>')).toEqual({
      tag: "a",
      attributes: { x: "1 < 2" },
      children: [{ tag: "c", attributes: { y: "é" }, children: [] }],
    });
  });

  it("refuses what is not balanced", () => {
    const visitor = { open: () => undefined, close: () => undefined };
    expect(() => scanXml("<a><b></a>", visitor)).toThrow("Unbalanced");
    expect(() => scanXml("<a><b/>", visitor)).toThrow("cut short");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextVersion, releaseChangelog, releaseNotes, VERSION_PLACES } from "../scripts/release";

const CHANGELOG = "# Changelog\n\n## Unreleased\n\n- New.\n\n## 0.1.0 - 2026-12-01\n\nFirst.\n";

describe("the next version", () => {
  it("is minor for a feature, patch for a fix", () => {
    expect(nextVersion("1.2.3", ["fix: a (#4)", "feat(skyrim): b (#5)", "docs: c"])).toBe("1.3.0");
    expect(nextVersion("1.2.3", ["fix: a", "chore: b"])).toBe("1.2.4");
    expect(nextVersion("1.2.3", ["perf: a"])).toBe("1.2.4");
  });

  it("is major for a break, only minor before 1.0.0", () => {
    expect(nextVersion("1.2.3", ["feat!: a", "fix: b"])).toBe("2.0.0");
    expect(nextVersion("0.2.3", ["fix(core)!: a"])).toBe("0.3.0");
  });

  it("does not exist when nothing concerns the app's users", () => {
    expect(nextVersion("1.2.3", ["docs: a", "chore: b", "Merge pull request #3", "feature: c"])).toBeNull();
  });

  it("needs a version to start from", () => {
    expect(() => nextVersion("1.2", [])).toThrow("Not a version");
  });
});

describe("the changelog", () => {
  it("gives what was unreleased to the new version", () => {
    const text = releaseChangelog(CHANGELOG, "0.2.0", "2026-12-09");
    expect(text).toContain("## Unreleased\n\n## 0.2.0 - 2026-12-09\n\n- New.");
    expect(releaseNotes(text, "0.2.0")).toBe("- New.");
    expect(releaseNotes(text, "0.1.0")).toBe("First.");
  });

  it("refuses a version it says nothing of", () => {
    expect(() => releaseChangelog("## Unreleased\n\n## 0.1.0 - 2026-12-01\n\nFirst.", "0.2.0", "2026-12-09")).toThrow("nothing");
    expect(() => releaseNotes(CHANGELOG, "0.1")).toThrow("nothing");
  });
});

it("is the same version everywhere", () => {
  const versions = Object.entries(VERSION_PLACES).flatMap(([file, place]) => {
    const matches = [...readFileSync(file, "utf8").matchAll(new RegExp(place, place.flags.replace("g", "") + "g"))];
    // Only the first one counts where other packages have theirs.
    const own = place.global ? matches : matches.slice(0, 1);
    return own.length > 0 ? own.map((match) => match[2]) : [`none in ${file}`];
  });
  expect(new Set(versions).size).toBe(1);
  expect(versions).toHaveLength(Object.keys(VERSION_PLACES).length + 1);
  expect(releaseNotes(readFileSync("CHANGELOG.md", "utf8"), versions[0] ?? "")).not.toBe("");
});

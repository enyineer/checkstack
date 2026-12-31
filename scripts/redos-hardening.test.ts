import { describe, expect, it } from "bun:test";
import { toSentenceCase } from "./check-display-name-case.logic";
import { extractSourceAnchors } from "./check-tour.logic";
import { parseAtxHeading } from "./generate-docs-index";
import { renderLinks } from "./generate-extension-catalog.logic";

/**
 * Pins the behavior of build-script regexes rewritten to avoid polynomial
 * backtracking (CodeQL js/polynomial-redos): the rewrites must make the same
 * matches, or the generated artifacts would drift.
 */

function randomTexts({ alphabet, count }: { alphabet: string[]; count: number }): string[] {
  const out: string[] = [];
  let state = 61;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state >>> 8;
  };
  for (let n = 0; n < count; n++) {
    let text = "";
    const length = next() % 10;
    for (let i = 0; i < length; i++) text += alphabet[next() % alphabet.length];
    out.push(text);
  }
  return out;
}

describe("parseAtxHeading", () => {
  const H2 = /^(#{2,6})\s+(.+?)\s*#*\s*$/;
  const H1 = /^#\s+(.+?)\s*#*\s*$/;

  it("matches the regexes it replaces", () => {
    const lines = [
      "## Title",
      "### Title ###",
      "## Title #  ",
      "####### seven",
      "# H1",
      "## ",
      "## ###",
      "#\tTab",
      ...randomTexts({ alphabet: ["#", "##", " ", "\t", "a", "\r", "b c"], count: 50_000 }),
    ];
    for (const line of lines) {
      const h2 = H2.exec(line);
      expect(parseAtxHeading({ line, minLevel: 2, maxLevel: 6 })).toBe(
        h2 ? (h2[2] ?? "").trim() : undefined,
      );
      const h1 = H1.exec(line);
      expect(parseAtxHeading({ line, minLevel: 1, maxLevel: 1 })).toBe(
        h1 ? (h1[1] ?? "").trim() : undefined,
      );
    }
  });
});

describe("renderLinks", () => {
  const original = (text: string): string =>
    text.replaceAll(
      /\{@link\s+([^}|\s]+)(?:\s*\|?\s*([^}]*))?\}/g,
      (_match, target: string, label: string | undefined) =>
        `\`${label !== undefined && label.trim() !== "" ? label.trim() : target}\``,
    );

  it("matches the regex it replaces", () => {
    const inputs = [
      "{@link Foo}",
      "{@link Foo | label}",
      "{@link Foo|label}",
      "{@link Foo label text}",
      "{@link  Foo  |  }",
      ...randomTexts({ alphabet: ["{@link", " ", "|", "}", "Foo", "{"], count: 30_000 }),
    ];
    for (const text of inputs) expect(renderLinks({ text })).toBe(original(text));
  });
});

describe("extractSourceAnchors", () => {
  const ORIGINAL = /(?:tourAnchor\(\s*|data-tour=)\{?\s*["']([^"'`${}]+)["']/g;

  it("finds the same anchors as the regex it replaces", () => {
    const inputs = [
      'tourAnchor("a") data-tour="b" tourAnchor( { "c"',
      ...randomTexts({ alphabet: ["tourAnchor(", "data-tour=", "{", " ", '"x"', "'y'", "z"], count: 30_000 }),
    ];
    for (const source of inputs) {
      const expected = [...source.matchAll(ORIGINAL)]
        .map((match) => match[1]!)
        .filter((id) => !id.startsWith("nav:"));
      expect(extractSourceAnchors({ source })).toEqual(expected);
    }
  });
});

describe("toSentenceCase", () => {
  it("trims punctuation around a word before checking its case", () => {
    expect(toSentenceCase({ label: "Health Checks" })).toBe("Health checks");
    expect(toSentenceCase({ label: "Open (Beta)" })).toBe("Open (beta)");
    expect(toSentenceCase({ label: "Use “API” keys" })).toBe("Use “API” keys");
  });
});

import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  ConsecutiveThresholdsSchema,
  DEFAULT_STATE_THRESHOLDS,
} from "../core/healthcheck-common/src/schemas-assignment";

/**
 * Docs that quote the default status thresholds ("degraded after 2 failed
 * runs, unhealthy after 5") must quote the numbers the schema actually uses.
 * The first-health-check guide once said 1 and 3 while the code said 2 and 5.
 */
const DOCS_ROOT = join(import.meta.dir, "../docs/src/content/docs");

function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(path);
    return /\.mdx?$/.test(entry.name) ? [path] : [];
  });
}

/**
 * "degraded after N" / "unhealthy after N" anywhere, and "down after N" only
 * when it is about failed runs (or closes a parenthesised threshold list), so
 * "shuts down after 30 seconds" is not read as a threshold.
 */
const QUOTE =
  /\b(degraded|unhealthy|down)\b after (\d+)(?=[^.|\n]{0,25}\b(?:fail|failed|failures|runs?)\b|\)|\.|\s*\|)/gi;

interface Quote {
  file: string;
  state: "degraded" | "unhealthy";
  count: number;
}

function quotedThresholds(): Quote[] {
  return markdownFiles(DOCS_ROOT).flatMap((path) => {
    const text = readFileSync(path, "utf8");
    return [...text.matchAll(QUOTE)].flatMap((match): Quote[] => {
      const word = match[1].toLowerCase();
      // "down after N." is too generic without a failure word nearby.
      if (word === "down" && !/fail|run|\)/i.test(text.slice(match.index, match.index + 60))) {
        return [];
      }
      return [
        {
          file: relative(DOCS_ROOT, path),
          state: word === "degraded" ? "degraded" : "unhealthy",
          count: Number(match[2]),
        },
      ];
    });
  });
}

describe("docs quote the real default status thresholds", () => {
  const expected = {
    degraded: DEFAULT_STATE_THRESHOLDS.degraded.minFailureCount,
    unhealthy: DEFAULT_STATE_THRESHOLDS.unhealthy.minFailureCount,
  };

  it("the default constant matches the schema defaults", () => {
    const parsed = ConsecutiveThresholdsSchema.parse({
      mode: "consecutive",
      degraded: {},
      unhealthy: {},
    });
    expect({
      degraded: parsed.degraded.minFailureCount,
      unhealthy: parsed.unhealthy.minFailureCount,
    }).toEqual(expected);
  });

  it("every quoted threshold equals the default", () => {
    const quotes = quotedThresholds();
    // Not vacuous: the guide, the concept page and the UI tour all quote them.
    expect(quotes.map((q) => q.file)).toEqual(
      expect.arrayContaining([
        "user-guide/guides/first-health-check.md",
        "user-guide/concepts/health-checks.md",
        "user-guide/reference/ui-tour.md",
      ]),
    );
    const wrong = quotes.filter((q) => q.count !== expected[q.state]);
    expect(wrong).toEqual([]);
  });
});

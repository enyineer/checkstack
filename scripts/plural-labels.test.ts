import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import { resolveText, type AccessRule } from "../core/common/src/index.ts";

/**
 * Guard (GH-44): the plural of a kind of thing is written by a person. It was
 * once made by adding an "s", which gave "Policys" and "Accesss".
 */

const ROOT = join(import.meta.dir, "..");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isRule = (value: Record<string, unknown>): value is Record<string, unknown> & AccessRule =>
  typeof value.qualifiedId === "string" && typeof value.resourceLabelPlural === "string";

function rulesIn({ value, depth = 0 }: { value: unknown; depth?: number }): AccessRule[] {
  if (!isRecord(value) || depth > 4) return [];
  if (isRule(value)) return [value];
  return Object.values(value).flatMap((child) => rulesIn({ value: child, depth: depth + 1 }));
}

/** "Policys", "Accesss": what adding an "s" makes of these words. */
const BADLY_FORMED = /([^aeiou\s]ys|sss|[sx]s|chs|shs)$/i;

describe("the plurals of resources", () => {
  test("are real words", async () => {
    const plurals = new Map<string, string>();
    for (const pattern of ["core/*-common/src/access.ts", "plugins/*-common/src/access.ts"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        const module: unknown = await import(join(ROOT, file));
        for (const rule of rulesIn({ value: module })) {
          plurals.set(rule.qualifiedId, resolveText(rule.resourceLabelPlural));
        }
      }
    }
    expect(plurals.size).toBeGreaterThan(60);
    const wrong = [...plurals].filter(
      ([, plural]) => plural.trim() === "" || BADLY_FORMED.test(plural),
    );
    expect(wrong).toEqual([]);
  });
});

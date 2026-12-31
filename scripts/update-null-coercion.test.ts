import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: an update handler never collapses an explicit `null` input into
 * `undefined`.
 *
 * A partial-update field that is `.nullable().optional()` has three states:
 * omitted (leave unchanged), `null` (clear) and a value. Writing
 * `cleanData.description = input.data.description ?? undefined` turns "clear"
 * into "leave unchanged", so a field the contract documents as clearable can
 * never be cleared (found by live-testing `catalog.updateSystem`). Use
 * `resolvePatchField` from `@checkstack/backend-api`, which keeps the three
 * states apart.
 *
 * The scan is deliberately syntactic (any `input`/`patch` expression
 * coalesced or ternaried to `undefined`) so a new offender fails loudly; the
 * few legitimate uses are CREATE paths, where a missing value and `null` are
 * the same thing, and are listed below with the reason.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = [
  "core/*-backend/src/**/*.ts",
  "plugins/*-backend/src/**/*.ts",
  "core/backend/src/**/*.ts",
];

const COERCION =
  /\b(?:input|patch)\b[\w.?[\]]*\s*(?:\?\?|\|\|)\s*undefined|\b(?:input|patch)\b[\w.?[\]]*\s*===\s*null\s*\?\s*undefined/;

/** `file` + a substring of the line -> why a null really means "absent" there. */
const ALLOWED: ReadonlyArray<{ file: string; line: string; reason: string }> = [
  {
    file: "core/announcement-backend/src/router.ts",
    line: "input.startsAt ?? undefined",
    reason: "createAnnouncement: nothing stored yet, null === absent",
  },
  {
    file: "core/announcement-backend/src/router.ts",
    line: "input.expiresAt ?? undefined",
    reason: "createAnnouncement: nothing stored yet, null === absent",
  },
  {
    file: "core/status-page-backend/src/ai/propose-tool.ts",
    line: "input.publishedEnvironmentIds ?? undefined",
    reason: "createStatusPage branch of propose: nothing stored yet",
  },
  {
    file: "core/automation-backend/src/automation-writes.ts",
    line: "input.runAs === null ? undefined",
    reason: "create(): null runAs means no run-as application",
  },
];

export function findNullCoercions({ source }: { source: string }): string[] {
  return source
    .split("\n")
    .map((line, index) => ({ line: line.trim(), index }))
    .filter(({ line }) => !line.startsWith("//") && !line.startsWith("*"))
    .filter(({ line }) => COERCION.test(line))
    .map(({ line, index }) => `${index + 1}: ${line}`);
}

describe("update handlers keep null (clear) distinct from undefined (unchanged)", () => {
  test("no backend source coalesces an input null to undefined", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.test\.ts$|test-fakes\.ts$/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        for (const hit of findNullCoercions({ source })) {
          const allowed = ALLOWED.some(
            (a) => a.file === file && hit.includes(a.line),
          );
          if (!allowed) offenders.push(`${file}:${hit}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the guard catches the original catalog.updateSystem coercion", () => {
    const original = [
      "    if (input.data.description !== undefined) {",
      "      cleanData.description = input.data.description ?? undefined;",
      "    }",
      "    data: { ...input.data, metadata: input.data.metadata ?? undefined },",
      "    environmentId: input.environmentId === null ? undefined : input.environmentId,",
    ].join("\n");
    expect(findNullCoercions({ source: original })).toHaveLength(3);
  });

  test("the guard accepts the three-state helper", () => {
    const fixed = "const d = resolvePatchField({ value: input.data.description, cleared: null });";
    expect(findNullCoercions({ source: fixed })).toEqual([]);
  });
});

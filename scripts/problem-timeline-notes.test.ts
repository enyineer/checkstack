import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard: a problem timeline note never interpolates an internal id (a mute
 * kind like `maintenance.window`, a problem kind id, a link type id). The
 * notes are shown verbatim on the problem page and on incident timelines; the
 * 1.0 browser verification found "Opened while silenced (maintenance.window)".
 * Name the thing with its display label instead (`silencedBy`, kind labels).
 */

const ROOT = join(import.meta.dir, "..");
const FILES = ["core/problems-backend/src/lifecycle.ts", "core/problems-backend/src/service.ts"];
/** `${x.kind}`, `${x.kindId}`, `${x.linkTypeId}`, `${muteKind}` inside a `note:` template. */
const INTERNAL_ID = /\$\{[^}]*\b(?:kind|kindId|linkTypeId|muteKind)\}/;

describe("problem timeline notes", () => {
  test("never show an internal kind or link type id", () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
      lines.forEach((line, index) => {
        if (/\bnote:\s*`/.test(line) && INTERNAL_ID.test(line)) {
          offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  test("the guard catches the original leak", () => {
    const leak = "      note: `Opened while silenced (${mutedNow.kind}); nothing is sent`,";
    expect(/\bnote:\s*`/.test(leak) && INTERNAL_ID.test(leak)).toBe(true);
  });
});

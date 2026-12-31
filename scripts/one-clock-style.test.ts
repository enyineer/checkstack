import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard (DEF-70): one clock per page. Every time a person reads follows their
 * own 12 or 24 hour clock, through `core/ui/src/formatting`. A forced 24-hour
 * clock put "3:37 PM" next to "16:00" on one page.
 */
const ROOT = join(import.meta.dir, "..");
const FORMATTING = "core/ui/src/formatting/";
const FORCED = /hourCycle:\s*"h(?:23|12)"|hour12:\s*(?:false|true)|["'`][^"'`\n]*\bHH:mm\b|["'`][^"'`\n]*'T'HH:mm/;

/** Files with a fixed clock that nobody reads as a time of theirs. */
const EXCEPTIONS: Record<string, string> = {
  "core/ai-backend/src/call-assistant/instants.ts":
    "Local times as the model reads them on a phone call.",
  "core/ai-backend/src/prompt-sections.ts": "The current time as the model reads it, with its offset.",
  "core/announcement-frontend/src/pages/announcementEditor.logic.ts":
    "The value format of a browser date and time field; the browser shows it on the viewer's clock.",
  "core/automation-backend/src/dispatch/structured-conditions.ts":
    "Reads the wall clock of a time zone back as numbers.",
  "core/automation-backend/src/explain/format-instant.ts":
    "Text made on the server, which knows no viewer: a fixed English form that names UTC.",
  "core/backend/src/logger.ts": "The time in a log line.",
  "core/notification-backend/src/delivery-schedule.ts":
    "Reads the wall clock of a time zone back as numbers.",
  "core/oncall-common/src/time.ts": "Reads the wall clock of a time zone back as numbers.",
};

function filesWithAFixedClock(): string[] {
  const found: string[] = [];
  for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"]) {
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      if (
        file.startsWith(FORMATTING) ||
        /\.(test|stories)\.|\/generated\/|core\/(scripts|screenshots|e2e)\//.test(file)
      ) {
        continue;
      }
      const code = readFileSync(join(ROOT, file), "utf8")
        .replaceAll(/\/\*[\s\S]*?\*\//g, "")
        .replaceAll(/(^|[^:])\/\/.*$/gm, "$1");
      if (FORCED.test(code)) found.push(file);
    }
  }
  return found.toSorted();
}

describe("one clock style", () => {
  const found = filesWithAFixedClock();

  test("no screen forces a 12 or 24 hour clock", () => {
    expect(found.filter((file) => !(file in EXCEPTIONS))).toEqual([]);
  });

  test("every exception is still needed", () => {
    expect(Object.keys(EXCEPTIONS).filter((file) => !found.includes(file))).toEqual([]);
  });
});

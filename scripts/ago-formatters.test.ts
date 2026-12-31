import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard (BC-10): one formatter for "5 min ago" and "in 5 min":
 * `formatRelativeTime` in `core/ui/src/formatting/relativeTime.ts`. Six copies
 * wrote the same moment as "5m ago", "about 5 minutes ago" and "300s ago".
 */
const ROOT = join(import.meta.dir, "..");
const HOME = "core/ui/src/formatting/relativeTime.ts";

/** Files that may write "ago" themselves, each with its reason. */
const EXCEPTIONS: Record<string, string> = {
  "core/ai-backend/src/call-assistant/instants.ts":
    "Notes on lookup results that a model reads on a phone call, made on the server, which must not load the UI kit.",
  "core/voice-common/src/since.ts":
    "Text a phone voice speaks, made on the server: whole words for the ear, and a server must not load the UI kit.",
  "core/voice-common/src/template.ts": "The example of the spoken text above.",
  "core/ui/src/components/status/HeartbeatStrip.logic.ts":
    "The start of a time axis, which is a fixed length ('24 h ago'), not the age of something.",
  "core/healthcheck-frontend/src/components/SystemChecksOverviewCard.tsx":
    "The start of a time axis, which is a fixed length ('24 h ago'), not the age of something.",
  "core/outbound-proxy-frontend/src/outbound-network.logic.ts":
    "A certificate's age comes from the server as whole days, not as a time.",
  "plugins/auth-saml-backend/src/test-connection.ts":
    "A certificate's age in whole days next to its date, made on the server.",
  "core/common/src/time-range.ts":
    "The ends of a chosen range, which are fixed lengths ('30 days ago'), not the age of something.",
  "core/script-packages-backend/src/tree-gc.ts": "A log line.",
};

const source = ({ file }: { file: string }) =>
  readFileSync(join(ROOT, file), "utf8")
    .replaceAll(/\/\*[\s\S]*?\*\//g, (comment) => comment.replaceAll(/[^\n]/g, ""))
    .replaceAll(/(^|[^:])\/\/.*$/gm, "$1");

const DEFINES = /(?:function|const)\s+format\w*(?:Ago|Relative\w*)\s*[(=]/;
const WRITES_AGO = /\}\s*\w*\s*ago\b[^\n]*[`"]|"\d+ [a-z]+ ago"|\bformatDistance/;

function filesThatWriteAgo(): string[] {
  const found: string[] = [];
  for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"]) {
    for (const file of new Glob(pattern).scanSync(ROOT)) {
      if (file === HOME || /\.(test|stories)\.|generated|core\/(e2e|screenshots|scripts)\//.test(file)) {
        continue;
      }
      const text = source({ file });
      const defines = DEFINES.test(text) && !/formatRelativeTime\(/.test(text);
      if (defines || WRITES_AGO.test(text)) found.push(file);
    }
  }
  return found.toSorted();
}

describe("relative times", () => {
  const found = filesThatWriteAgo();

  test("are written by one formatter", () => {
    expect(found.filter((file) => !(file in EXCEPTIONS))).toEqual([]);
  });

  test("every exception is still needed", () => {
    expect(Object.keys(EXCEPTIONS).filter((file) => !found.includes(file))).toEqual([]);
  });

  test("nothing re-renders each second, except a countdown", () => {
    const COUNTDOWNS: Record<string, string> = {
      "core/notification-frontend/src/components/team/TeamVerifyFields.tsx":
        "Counts down until a new code can be sent.",
    };
    const ticking: string[] = [];
    for (const pattern of ["core/*/src/**/*.tsx", "core/*-frontend/src/**/*.ts", "plugins/*-frontend/src/**/*.{ts,tsx}"]) {
      for (const file of new Glob(pattern).scanSync(ROOT)) {
        if (/\.(test|stories)\.|core\/(scripts|screenshots|e2e)\//.test(file)) continue;
        const text = source({ file });
        const every = [
          ...text.matchAll(/useNow\(\{\s*intervalMs:\s*([\d_]+)/g),
          ...text.matchAll(/setInterval\([^;]*?,\s*([\d_]+)\)/g),
        ].map((match) => Number(match[1]!.replaceAll("_", "")));
        if (every.some((ms) => ms < 5000)) ticking.push(file);
      }
    }
    expect(ticking.toSorted()).toEqual(Object.keys(COUNTDOWNS).toSorted());
  });
});

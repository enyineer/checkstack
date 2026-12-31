import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard for a bug class: a plugin-defined id (a collector or strategy id like
 * "metricstream.metric-window") shown to a person. Every such id must go
 * through `<DefinitionName>` / `useDefinitionName` or a server-supplied name.
 */
const FORBIDDEN: Array<{ pattern: RegExp; why: string }> = [
  { pattern: /collectorId\??\.split\(/, why: "derives a label from a collector id" },
  { pattern: /<IdText[^>]*collectorId/, why: "renders a collector id as text" },
  { pattern: /\?\? (config|entry|row)\.(collectorId|strategyId)\b/, why: "falls back to the raw id as a name" },
  { pattern: /\?\? strategy\.id\b/, why: "falls back to the strategy id as a name" },
  { pattern: /\?\? collectorId\b/, why: "falls back to the collector id as a name" },
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|story|stories)\./.test(name) ? [path] : [];
  });
}

describe("health-check frontend never shows a raw plugin id", () => {
  for (const file of sources(import.meta.dir)) {
    it(file.slice(import.meta.dir.length + 1), () => {
      const source = readFileSync(file, "utf8");
      for (const { pattern, why } of FORBIDDEN) {
        expect({ file, why, found: pattern.test(source) }).toEqual({ file, why, found: false });
      }
    });
  }
});

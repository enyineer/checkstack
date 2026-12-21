import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { parseFieldPath } from "../core/anomaly-common/src/field-path";
import { z } from "zod";
import { sandboxPolicySchema } from "../core/common/src/sandbox-policy";
import { baseStrategyConfigSchema } from "../core/healthcheck-backend-api/src/base-strategy-config";

/**
 * Guards for the bug classes the QA pass found in the health check, anomaly,
 * SLO and telemetry surfaces. Each one fails the moment the class comes back.
 */
const ROOT = path.resolve(import.meta.dir, "..");

function sourceFiles({ pattern }: { pattern: string }): string[] {
  return [...new Glob(pattern).scanSync({ cwd: ROOT })].filter(
    (file) => !file.includes("node_modules") && !file.includes(".tsbuild") && !/\.test\.tsx?$/.test(file),
  );
}

describe("field labels never show a raw key", () => {
  it("parseFieldPath humanizes platform paths (no camelCase)", () => {
    for (const fieldPath of ["latencyMs", "responseTimeMs", "custom.statusCode", "someValueName"]) {
      const { label } = parseFieldPath(fieldPath);
      expect(label).not.toMatch(/[a-z][A-Z]/);
      expect(label).not.toMatch(/\./);
    }
  });
});

describe("telemetry source type descriptors", () => {
  const files = sourceFiles({ pattern: "{core,plugins}/**/*source-type.ts" });
  const quoted = /(?:label|description):\s*((?:"[^"\n]*"\s*\+?\s*)+)/g;

  it("finds the descriptors", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it("have no markdown backticks in labels or descriptions", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = readFileSync(path.join(ROOT, file), "utf8");
      for (const match of text.matchAll(quoted)) {
        if (match[1]?.includes("`")) offenders.push(`${file}: ${match[1].trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("give every type its own label (no identical cards)", () => {
    const labels = new Map<string, string>();
    const duplicates: string[] = [];
    for (const file of files) {
      const text = readFileSync(path.join(ROOT, file), "utf8");
      const first = /^\s*label:\s*"([^"\n]+)"/m.exec(text)?.[1];
      if (first === undefined) continue;
      const seen = labels.get(first);
      if (seen !== undefined) duplicates.push(`${first}: ${seen} and ${file}`);
      labels.set(first, file);
    }
    expect(duplicates).toEqual([]);
  });
});

describe("script sandbox policy copy", () => {
  const texts: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "string" && (key === "description" || key === "title")) texts.push(value);
      else walk(value);
    }
  };
  walk(z.toJSONSchema(sandboxPolicySchema, { io: "input", unrepresentable: "any" }));

  it("never quotes kernel limits or internal enum values", () => {
    expect(texts.length).toBeGreaterThan(10);
    for (const text of texts) {
      expect(text).not.toMatch(/RLIMIT_|scratch-plus-ro|scratch-only|drop-to-uid|\buid\b|tmpfs|loopback/i);
    }
  });
});

describe("health check timeout", () => {
  it("is a friendly duration and never explained in raw milliseconds", () => {
    const description = baseStrategyConfigSchema.shape.timeout.description ?? "";
    expect(description).not.toMatch(/\bms\b|millisecond|seconds\)/i);
  });
});

describe("truncating table cells", () => {
  it("a truncating button in a table cell is a block-level element", () => {
    // `truncate` (text-overflow) only clips a block or flex item; on an inline
    // button the text overflowed its column and overlapped the next one.
    const offenders: string[] = [];
    for (const file of sourceFiles({ pattern: "core/{tracestream,logstream,metricstream}-frontend/src/**/*.tsx" })) {
      const text = readFileSync(path.join(ROOT, file), "utf8");
      for (const match of text.matchAll(/<button[^>]*className="([^"]*\btruncate\b[^"]*)"/g)) {
        const classes = match[1] ?? "";
        if (!/\b(block|flex|inline-flex|w-full)\b/.test(classes)) offenders.push(`${file}: ${classes}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

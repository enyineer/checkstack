import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard (M1 of the final architecture critique): triage issue kinds are
 * contributed, never named by triage.
 *
 * Triage (a platform plugin) used to carry a closed enum of domain kinds and
 * branch on them (`kind === "maintenance"`, `kind === "incident"`, a label map
 * per kind). Each owning plugin now declares its kind with
 * `defineTriageIssueKind` (words, `demotes`, `absorbs`) and triage applies
 * the rules generically. This test collects every contributed kind id and
 * fails when triage source compares an issue kind to one, assigns one, or
 * keys a map by kind.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const SOURCE_GLOBS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];

function isTestFile(file: string): boolean {
  return /\.(test|stories)\.tsx?$/.test(file) || file.includes(".test-utils.") || file.includes("/testing/");
}

export function contributedKindIds(source: string): string[] {
  return [...source.matchAll(/defineTriageIssueKind\(\{\s*id:\s*"([a-z0-9_.-]+)"/g)].map(
    (match) => match[1] ?? "",
  );
}

export function namedKinds({ source, ids }: { source: string; ids: readonly string[] }): string[] {
  if (ids.length === 0) return [];
  const alternatives = ids.map((id) => id.replaceAll(".", "\\.")).join("|");
  const patterns = [
    new RegExp(`\\.kind\\s*(?:===|!==)\\s*"(${alternatives})"`, "g"),
    new RegExp(`\\bkind:\\s*"(${alternatives})"`, "g"),
  ];
  const found = patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => m[0]));
  if (/Record<\s*TriageIssueKind\s*,/.test(source)) found.push("Record<TriageIssueKind, ...>");
  return found;
}

describe("namedKinds", () => {
  it("finds comparisons, assignments and kind-keyed maps", () => {
    const ids = contributedKindIds('defineTriageIssueKind({ id: "incident.incident", label: "x" })');
    expect(ids).toEqual(["incident.incident"]);
    expect(
      namedKinds({
        ids,
        source:
          'if (i.kind === "incident.incident") {}\nconst a = { kind: "incident.incident" };\nconst m: Record<TriageIssueKind, string> = {};\nscope.kind === "dashboard";',
      }),
    ).toEqual(['.kind === "incident.incident"', 'kind: "incident.incident"', "Record<TriageIssueKind, ...>"]);
  });
});

describe("triage names no contributed kind", () => {
  it("triage source branches on no domain kind", () => {
    const ids = new Set<string>();
    for (const pattern of SOURCE_GLOBS) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (isTestFile(file)) continue;
        for (const id of contributedKindIds(readFileSync(path.join(ROOT, file), "utf8"))) {
          ids.add(id);
        }
      }
    }
    expect(ids.size).toBeGreaterThan(5);
    const offenders: string[] = [];
    for (const file of new Glob("core/triage-*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })) {
      if (isTestFile(file)) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      for (const hit of namedKinds({ source, ids: [...ids] })) offenders.push(`${file}: ${hit}`);
    }
    expect(offenders).toEqual([]);
  });
});

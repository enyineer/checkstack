import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guard: the AI platform names no contributing plugin.
 *
 * `ai-backend` is a platform package: the plugins that own a domain decide how
 * their tools, scripts and scopes take part (a tool opts in to the call
 * assistant with `ai.callAssistant`, a plugin contributes its script contexts
 * through `aiScriptContextExtensionPoint`, a guidance section through
 * `aiGuidanceExtensionPoint`). A quoted LIST of domain plugin ids in platform
 * source (the old call-assistant namespace allowlist, the old script-context
 * table) means a third-party plugin can never take part, so it fails here.
 */
const ROOT = path.join(import.meta.dir, "..");
const DOMAIN_IDS = [
  "catalog",
  "healthcheck",
  "incident",
  "maintenance",
  "slo",
  "anomaly",
  "dependency",
  "logstream",
  "metricstream",
  "tracestream",
  "oncall",
  "triage",
  "problems",
  "automation",
  "gitops",
  "telemetry",
];
/** Quoted ids in a short window, i.e. a literal list. */
const WINDOW = 300;
const LIST_THRESHOLD = 3;

function platformSources(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  for (const file of new Glob("core/ai-backend/src/**/*.ts").scanSync({
    cwd: ROOT,
  })) {
    if (file.endsWith(".test.ts") || file.includes("/generated/")) continue;
    out.push({ file, text: readFileSync(path.join(ROOT, file), "utf8") });
  }
  return out;
}

/** The file's quoted-domain-id lists: positions where >= threshold ids sit within a window. */
function findLists({ text }: { text: string }): string[] {
  const hits: Array<{ index: number; id: string }> = [];
  for (const match of text.matchAll(
    new RegExp(`"(${DOMAIN_IDS.join("|")})"`, "g"),
  )) {
    hits.push({ index: match.index ?? 0, id: match[1] ?? "" });
  }
  const lists: string[] = [];
  for (let i = 0; i + LIST_THRESHOLD - 1 < hits.length; i++) {
    const first = hits[i]!;
    const last = hits[i + LIST_THRESHOLD - 1]!;
    if (last.index - first.index <= WINDOW) {
      lists.push(
        hits
          .slice(i, i + LIST_THRESHOLD)
          .map((h) => h.id)
          .join(","),
      );
    }
  }
  return lists;
}

describe("guard: the AI platform lists no domain plugin ids", () => {
  it("finds a literal list in a synthetic source (the detector works)", () => {
    expect(
      findLists({ text: 'const A = ["problems", "catalog", "healthcheck"];' }),
    ).toHaveLength(1);
    expect(
      findLists({ text: 'const A = ["problems"]; const B = "catalog";' }),
    ).toHaveLength(0);
  });

  it("has no quoted list of domain plugin ids in ai-backend source", () => {
    const offenders = platformSources()
      .map(({ file, text }) => ({ file, lists: findLists({ text }) }))
      .filter(({ lists }) => lists.length > 0)
      .map(({ file, lists }) => `${file}: ${lists[0]}`);
    expect(offenders).toEqual([]);
  });

  it("keeps no call-assistant namespace allowlist or name heuristic", () => {
    const source = readFileSync(
      path.join(ROOT, "core/ai-backend/src/call-assistant/read-only-tools.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/NAMESPACES/);
    expect(source).not.toMatch(/\^\(test\|probe\|ask\)/);
    expect(source).toContain("callAssistant");
  });

  it("keeps no hard-coded script-context table in ai-backend or ai-common", () => {
    for (const file of [
      "core/ai-common/src/context-tools.ts",
      "core/ai-backend/src/index.ts",
    ]) {
      const text = readFileSync(path.join(ROOT, file), "utf8");
      for (const id of [
        "healthcheck-script",
        "healthcheck-shell",
        "automation-action-script",
        "automation-action-shell",
      ]) {
        // Mentions in comments are fine; a quoted id is a table entry.
        expect(text, `${file} names script context ${id}`).not.toContain(
          `"${id}"`,
        );
      }
    }
  });
});

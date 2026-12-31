import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard: every id a plugin contributes to triage is QUALIFIED
 * (`<pluginId>.<id>`), and no platform package names a contributed id.
 *
 * Triage persists source ids (in the acknowledgement and snooze fingerprints),
 * scope ids (Home preferences) and wall-view ids (wall links), and shows kind,
 * coverage-gap and task-kind ids to clients. An unqualified id can be squatted
 * by a third party and cannot be told apart from another plugin's. The registry
 * verifies the prefix at boot; this test catches the literal at review time and
 * keeps the persisted-id migration (`0006_qualify_persisted_ids.sql`) honest:
 * every legacy source id it rewrites is gone from the code.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const FILES = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];

function isTest(file: string): boolean {
  return (
    /\.(test|it\.test|stories)\.tsx?$/.test(file) ||
    file.includes(".test-utils.") ||
    file.includes("/testing/")
  );
}

/** Id literals handed to a triage contribution that carry no `<plugin>.` prefix. */
export function unqualifiedTriageIds({ source }: { source: string }): string[] {
  if (
    !source.includes("triage-backend-api") &&
    !source.includes("@checkstack/triage-common")
  ) {
    return [];
  }
  const patterns = [
    /defineTriageIssueKind\(\{\s*id:\s*"([^".]+)"/g,
    /\b(?:sourceId|TRIAGE_SOURCE_ID\s*=|TASK_SOURCE_ID\s*=)\s*:?\s*"([^".]+)"/g,
  ];
  // `scope:` / `view:` are common words: only read them where a scope provider
  // or a wall view is being defined.
  if (/TriageScopeProvider|triageScopeExtensionPoint/.test(source)) {
    patterns.push(/\bscope:\s*"([^".]+)"/g);
  }
  if (/TriageWallViewProvider|triageWallViewExtensionPoint/.test(source)) {
    patterns.push(/\bview:\s*"([^".]+)"/g);
  }
  return patterns.flatMap((pattern) =>
    [...source.matchAll(pattern)]
      .map((match) => match[1] ?? "")
      // `all` and `home` are triage's own built-ins; `systems`/`teams` are scope kinds, not ids.
      .filter((id) => !["all", "home", "systems", "teams"].includes(id)),
  );
}

describe("unqualifiedTriageIds", () => {
  it("finds a bare source, kind, scope and view id and ignores qualified ones", () => {
    const source = [
      'import { x } from "@checkstack/triage-backend-api";',
      'defineTriageIssueKind({ id: "check", label: "x" });',
      'const a = { sourceId: "slo" };',
      'const b = { scope: "teams" };',
      'const ok = { sourceId: "slo.issues", scope: "catalog.teams", view: "home" };',
    ].join("\n");
    expect(unqualifiedTriageIds({ source })).toEqual(["check", "slo"]);
  });
});

describe("triage contributions are plugin-qualified", () => {
  it("no contributor names an unqualified source, kind, scope or view id", () => {
    const offenders: string[] = [];
    for (const pattern of FILES) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (isTest(file) || file.startsWith("core/triage-")) continue;
        const hits = unqualifiedTriageIds({
          source: readFileSync(path.join(ROOT, file), "utf8"),
        });
        for (const hit of hits) offenders.push(`${file}: "${hit}"`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the persisted-id migration rewrites every legacy source id", () => {
    const sql = readFileSync(
      path.join(
        ROOT,
        "core/triage-backend/drizzle/0006_qualify_persisted_ids.sql",
      ),
      "utf8",
    );
    for (const legacy of [
      "healthcheck",
      "incident",
      "maintenance",
      "anomaly",
      "dependency",
      "slo",
      "tracestream",
      "logstream",
      "metricstream",
      "automation",
    ]) {
      expect(sql).toContain(`WHEN '${legacy}' THEN '${legacy}.issues'`);
    }
    expect(sql).toContain("'navigation.starred'");
    expect(sql).toContain("'catalog.teams'");
    expect(sql).toContain("'dashboards.dashboard'");
  });
});

/**
 * Guard: Home and its dashboard surfaces word the things they count and list
 * with ONE word - the Problems glossary ("problems"), never "issues".
 *
 * Home's queue, its summary line and sidebar badge, the wall and the
 * dashboard's "System health" widget all count or list the same problems as the
 * Problems pages, so a reader who opens Problems after Home must not meet a
 * second name for the same thing. The old wording said "issues" ("6 issues on 3
 * systems", an "Issues" column, "Critical issues active"); this pins the
 * wording every pure helper and the tour contribute.
 */
import { describe, expect, it } from "bun:test";
import { buildSystemHealthFrame } from "../core/dashboards-backend/src/core-widget-readers";
import {
  ALL_UP,
  fleetHealthCaption,
} from "../core/dashboard-frontend/src/logic/fleetHealth.logic";
import { buildAttentionRows } from "../core/triage-frontend/src/logic/attention-rows.logic";
import { verdictHeadline } from "../core/triage-frontend/src/logic/verdict.logic";
import { makeGroup, makeIssuesOutput } from "../core/triage-frontend/src/testing/fixtures";
import { triageTourContribution } from "../core/triage-common/src/tour";
import {
  triageAccess,
  triageCapabilities,
  triageContract,
} from "../core/triage-common/src/index.ts";
import { PRESET_ROLES } from "../core/common/src/index.ts";
import { problemsCapabilities } from "../core/problems-common/src/index.ts";
import { buildCapabilityCatalog } from "../core/auth-backend/src/roles-service";
import { contractProcedures } from "./lib/api-contracts.ts";

const ISSUE_WORD = /\bissues?\b/i;

/**
 * "issue(s)" as a standalone word. Persisted ids keep their spelling
 * (`system.issues`, `triage.issues.read`, `system_issues`), so a word glued to
 * a dot or an underscore is not the glossary's "issues".
 */
const STANDALONE_ISSUE_WORD = /(?<![\w.])issues?(?![\w.])/i;

/** Read a nested string out of a procedure's `meta` record, "" when absent. */
function metaText(
  meta: Record<string, unknown> | undefined,
  ...path: string[]
): string {
  let node: unknown = meta;
  for (const key of path) {
    if (typeof node !== "object" || node === null) return "";
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === "string" ? node : "";
}


/** The sentence above Home's list, for an answer with these groups. */
function verdictText({ groups }: { groups: ReturnType<typeof makeGroup>[] }): string {
  const data = makeIssuesOutput({ groups });
  return verdictHeadline({ rows: buildAttentionRows({ data }), data }).text ?? "";
}

/** Every user-facing line of the triage tour (titles, promises, steps). */
function tourLines(): string[] {
  const lines: string[] = [];
  for (const chapter of triageTourContribution.chapters) {
    lines.push(String(chapter.label), String(chapter.promise));
    for (const level of chapter.levels) {
      lines.push(String(level.promise));
      for (const step of level.steps) {
        lines.push(String(step.title), String(step.text));
      }
    }
  }
  return lines;
}

describe("Home words the things it counts as 'problems', never 'issues'", () => {
  it("never says 'issues' in the sentence above the list or the health captions", () => {
    const lines = [
      verdictText({ groups: [makeGroup()] }),
      verdictText({ groups: [] }),
      ALL_UP,
      fleetHealthCaption({
        problemsCount: 2,
        counts: { error: 2, warn: 0, info: 0 },
      }).caption,
      fleetHealthCaption({
        problemsCount: 1,
        counts: { error: 0, warn: 1, info: 0 },
      }).caption,
      fleetHealthCaption({
        problemsCount: 1,
        counts: { error: 0, warn: 0, info: 1 },
      }).caption,
    ];
    expect(lines).not.toContain("");
    expect(lines.filter((line) => ISSUE_WORD.test(line))).toEqual([]);
  });

  it("labels the system-health table's count column with the Problems glossary", () => {
    const { frame } = buildSystemHealthFrame({
      groups: [makeGroup()],
      systemCount: 1,
    });
    if (frame.kind !== "table") throw new Error("expected a table frame");
    const labels = frame.columns.map((column) => column.label);
    expect(labels).toEqual(["System", "Status", "Problems"]);
    expect(labels.filter((label) => ISSUE_WORD.test(label))).toEqual([]);
  });

  it("never says 'issues' in the Home tour", () => {
    expect(tourLines().filter((line) => ISSUE_WORD.test(line))).toEqual([]);
  });

  it("names the triage capabilities and the issues rule with the glossary", () => {
    expect(triageCapabilities.viewIssues.title).toBe("View what needs attention");
    expect(triageCapabilities.acknowledgeIssues.title).toBe("Acknowledge problems");
    expect(triageAccess.issues.description).toBe(
      "View triage problems and your tasks",
    );
    const labels = [
      triageCapabilities.viewIssues.title,
      triageCapabilities.viewIssues.description,
      triageCapabilities.acknowledgeIssues.title,
      triageCapabilities.acknowledgeIssues.description,
      triageAccess.issues.description,
      triageAccess.acknowledge.description,
    ];
    expect(labels.filter((label) => STANDALONE_ISSUE_WORD.test(label))).toEqual([]);
  });

  it("labels the triage capability group with the feature name, not 'issues'", () => {
    // The capability matrix (Settings > Teams and access) groups capabilities
    // by feature and heads each group with the plugin's title
    // (`buildCapabilityCatalog`). The triage group sits next to a separate
    // "Problems" group, so its heading must be the feature name ("Triage"),
    // never the "Issues" word the glossary replaced. This pins the GROUP
    // LABELS the matrix renders, not only the capability titles inside them.
    const catalog = buildCapabilityCatalog({
      registry: [
        ...Object.values(triageCapabilities),
        ...Object.values(problemsCapabilities),
      ],
    });
    const titleOf = new Map(
      catalog.groups.map((group) => [group.pluginId, group.title] as const),
    );
    expect(titleOf.get("triage")).toBe("Triage");
    expect(titleOf.get("problems")).toBe("Problems");
    const labels = catalog.groups.map((group) => group.title);
    expect(labels.filter((label) => STANDALONE_ISSUE_WORD.test(label))).toEqual([]);
  });

  it("words the triage procedure docs and the AI tool with the glossary", () => {
    const procedures = contractProcedures(triageContract);
    const lines: string[] = [];
    for (const name of ["getIssues", "getIssueCount"]) {
      const meta = procedures.get(name)?.meta;
      lines.push(
        metaText(meta, "docs", "summary"),
        metaText(meta, "docs", "description"),
        metaText(meta, "ai", "title"),
        metaText(meta, "ai", "description"),
        metaText(meta, "ai", "exclude"),
      );
    }
    // The scan is not vacuous: the procedures carry their docs.
    expect(lines.filter((line) => line.length > 0).length).toBeGreaterThan(2);
    expect(lines.filter((line) => STANDALONE_ISSUE_WORD.test(line))).toEqual([]);
    expect(metaText(procedures.get("getIssueCount")?.meta, "docs", "summary")).toBe(
      "Count current problems for the navigation badge (public)",
    );
  });

  it("words the built-in role presets with the glossary", () => {
    // The Responder preset names the acknowledge action; it is user-visible in
    // the Roles page next to the capability matrix.
    const lines = PRESET_ROLES.map((role) => role.description);
    expect(lines.filter((line) => STANDALONE_ISSUE_WORD.test(line))).toEqual([]);
    expect(
      PRESET_ROLES.find((role) => role.id === "responder")?.description,
    ).toContain("acknowledge problems");
  });
});

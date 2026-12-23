import { describe, expect, it } from "bun:test";
import type { SecretReference, SecretUsage } from "@checkstack/secrets-common";
import {
  filterFromSearch,
  filterOptions,
  filterSecrets,
  groupUsageBySecret,
  hiddenUsageLabel,
  isDeleteConflict,
  isUnused,
  parseRotateEveryDays,
  rotationDisplay,
  usageFor,
  usedByNames,
  groupReferencesByKind,
  rotationPolicyLine,
  isInternalHref,
} from "./secrets.logic";

const ref = (
  secretName: string,
  sourceId: string,
  kindLabel: string,
  objectId: string,
): SecretReference => ({
  secretName,
  sourceId,
  kindLabel,
  objectType: `${sourceId}.thing`,
  objectId,
  objectName: objectId,
});

const usage: SecretUsage = {
  references: [
    ref("jira", "healthcheck", "Check", "c1"),
    ref("jira", "healthcheck", "Check", "c2"),
    ref("jira", "automation", "Automation", "a1"),
    ref("git", "gitops", "GitOps provider", "p1"),
  ],
  hiddenCounts: { hidden_only: 2, jira: 1 },
  inaccessibleSources: [],
};

const secrets = [
  { name: "jira", rotationStatus: "ok" as const },
  { name: "git", rotationStatus: "overdue" as const },
  { name: "hidden_only", rotationStatus: "due" as const },
  { name: "lonely", rotationStatus: "none" as const },
];

describe("usage grouping", () => {
  const grouped = groupUsageBySecret({ usage });

  it("groups visible and hidden references by name", () => {
    expect(usageFor({ grouped, name: "jira" }).references).toHaveLength(3);
    expect(usageFor({ grouped, name: "jira" }).hidden).toBe(1);
    expect(usageFor({ grouped, name: "hidden_only" })).toEqual({
      references: [],
      hidden: 2,
    });
    expect(usageFor({ grouped, name: "lonely" }).references).toEqual([]);
  });

  it("names the referencing objects and truncates with +N more", () => {
    const names = usedByNames({ entry: usageFor({ grouped, name: "jira" }) });
    // Sorted by kind label, then name: Automation a1, Check c1, Check c2.
    expect(names.visible).toEqual(["a1", "c1"]);
    expect(names.more).toBe(1);
    expect(names.all.map((r) => r.objectName)).toEqual(["a1", "c1", "c2"]);
  });

  it("shows every name when they fit and counts an object once", () => {
    const entry = {
      references: [
        { ...ref("x", "healthcheck", "Check", "c1"), fieldPath: "a" },
        { ...ref("x", "healthcheck", "Check", "c1"), fieldPath: "b" },
      ],
      hidden: 0,
    };
    const names = usedByNames({ entry });
    expect(names.visible).toEqual(["c1"]);
    expect(names.more).toBe(0);
    expect(usedByNames({ entry: { references: [], hidden: 0 } })).toEqual({
      visible: [],
      more: 0,
      all: [],
    });
    expect(usedByNames({ entry, maxVisible: 0 }).more).toBe(1);
  });

  it("groups the detail page references by kind", () => {
    const groups = groupReferencesByKind({
      references: usageFor({ grouped, name: "jira" }).references,
    });
    expect(groups.map((g) => g.kindLabel)).toEqual(["Automation", "Check"]);
    expect(groups[1]?.references.map((r) => r.objectName)).toEqual([
      "c1",
      "c2",
    ]);
  });

  it("tells in-app hrefs from external ones", () => {
    expect(isInternalHref({ href: "/health-checks/c1" })).toBe(true);
    expect(isInternalHref({ href: "https://example.com/x" })).toBe(false);
    expect(isInternalHref({ href: "//example.com/x" })).toBe(false);
    expect(isInternalHref({ href: "mailto:a@b.c" })).toBe(false);
  });

  it("words the rotation policy line", () => {
    expect(rotationPolicyLine({ rotateEveryDays: null })).toBe(
      "No rotation policy",
    );
    expect(rotationPolicyLine({ rotateEveryDays: 1 })).toBe(
      "Rotate every 1 day",
    );
    expect(rotationPolicyLine({ rotateEveryDays: 90 })).toBe(
      "Rotate every 90 days",
    );
  });

  it("never calls a secret with only hidden references unused", () => {
    expect(
      isUnused({
        entry: usageFor({ grouped, name: "hidden_only" }),
        inaccessibleSources: [],
      }),
    ).toBe(false);
    expect(hiddenUsageLabel({ hidden: 2 })).toBe(
      "used by 2 items you cannot see",
    );
    expect(hiddenUsageLabel({ hidden: 0 })).toBeUndefined();
  });

  it("does not claim unused while a source could not be read", () => {
    expect(
      isUnused({
        entry: usageFor({ grouped, name: "lonely" }),
        inaccessibleSources: ["telemetry"],
      }),
    ).toBe(false);
  });
});

describe("filters", () => {
  const grouped = groupUsageBySecret({ usage });
  const run = (filter: Parameters<typeof filterSecrets>[0]["filter"]) =>
    filterSecrets({ secrets, grouped, inaccessibleSources: [], filter }).map(
      (s) => s.name,
    );

  const options = () =>
    filterOptions({ usage, secrets, grouped, inaccessibleSources: [] });

  it("counts each chip from the loaded list", () => {
    expect(Object.fromEntries(options().map((o) => [o.id, o.count]))).toEqual({
      all: 4,
      "used-by:automation": 1,
      "used-by:gitops": 1,
      "used-by:healthcheck": 1,
      due: 2,
      unused: 1,
    });
  });

  it("keeps brand casing in the kind chip labels", () => {
    expect(options().map((o) => o.label)).toContain("Used by GitOps providers");
    expect(options().map((o) => o.label)).toContain("Used by checks");
  });

  it("offers All, one chip per referencing kind, due and unused", () => {
    expect(options().map((o) => o.id)).toEqual([
      "all",
      "used-by:automation",
      "used-by:gitops",
      "used-by:healthcheck",
      "due",
      "unused",
    ]);
  });

  it("applies each filter", () => {
    expect(run("all")).toHaveLength(4);
    expect(run("due")).toEqual(["git", "hidden_only"]);
    expect(run("unused")).toEqual(["lonely"]);
    expect(run("used-by:gitops")).toEqual(["git"]);
  });

  it("matches a name query", () => {
    expect(
      filterSecrets({
        secrets,
        grouped,
        inaccessibleSources: [],
        filter: "all",
        query: "JI",
      }).map((s) => s.name),
    ).toEqual(["jira"]);
  });

  it("reads the filter from the URL", () => {
    expect(
      filterFromSearch({ search: new URLSearchParams("usedBy=gitops") }),
    ).toBe("used-by:gitops");
    expect(filterFromSearch({ search: new URLSearchParams("filter=due") })).toBe(
      "due",
    );
    expect(filterFromSearch({ search: new URLSearchParams("filter=x") })).toBe(
      "all",
    );
  });
});

describe("rotation", () => {
  const now = new Date("2026-01-10T00:00:00Z");

  it("maps every status to a label and status", () => {
    expect(
      rotationDisplay({ status: "none", nextRotationAt: null, now }).status,
    ).toBe("neutral");
    expect(
      rotationDisplay({ status: "overdue", nextRotationAt: null, now }),
    ).toEqual({ label: "Overdue", status: "down" });
    expect(
      rotationDisplay({
        status: "due",
        nextRotationAt: new Date("2026-01-12T12:00:00Z"),
        now,
      }),
    ).toEqual({ label: "Due in 3 days", status: "degraded" });
    expect(
      rotationDisplay({ status: "unknown", nextRotationAt: null, now }).label,
    ).toBe("Never rotated");
  });

  it("parses the policy input", () => {
    expect(parseRotateEveryDays({ text: "" })).toEqual({
      ok: true,
      value: null,
    });
    expect(parseRotateEveryDays({ text: "90" })).toEqual({
      ok: true,
      value: 90,
    });
    expect(parseRotateEveryDays({ text: "0" }).ok).toBe(false);
    expect(parseRotateEveryDays({ text: "1.5" }).ok).toBe(false);
  });
});

describe("isDeleteConflict", () => {
  it("detects the CONFLICT code only", () => {
    expect(isDeleteConflict({ error: { code: "CONFLICT" } })).toBe(true);
    expect(isDeleteConflict({ error: { code: "FORBIDDEN" } })).toBe(false);
    expect(isDeleteConflict({ error: undefined })).toBe(false);
  });
});

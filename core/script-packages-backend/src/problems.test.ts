import { describe, expect, it } from "bun:test";
import { measuredValueText, resolveStoredText } from "@checkstack/common";
import { normalizeStory } from "@checkstack/problems-common";
import type { AuditAdvisory } from "@checkstack/script-packages-common";
import { buildVulnerabilityStory, reportVulnerabilityProblems } from "./problems";

const advisory: AuditAdvisory = {
  packageName: "axios",
  advisoryId: "1099999",
  title: "Server-side request forgery in axios",
  severity: "critical",
  vulnerableVersions: "<1.7.4",
  url: "https://github.com/advisories/GHSA-8hc4-vh64-cxmj",
  cvssScore: 9.1,
};

describe("buildVulnerabilityStory", () => {
  it("names the package, severity and advisory in plain words", () => {
    const story = normalizeStory({
      story: buildVulnerabilityStory({ advisory, installedVersion: "1.6.0", condition: "bad" }),
    });
    expect(resolveStoredText(story.headline)).toBe(
      "Script package “axios” has a critical security advisory: Server-side request forgery in axios",
    );
    const group = story.findings[0]!;
    expect(resolveStoredText(group.symptom)).toBe("Known security advisory");
    const item = group.items[0]!;
    expect(resolveStoredText(item.label)).toBe("Advisory in axios");
    expect(item.state).toBe("failing");
    expect(item.facts.map((f) => [resolveStoredText(f.field), measuredValueText({ value: f.value })])).toEqual([
      ["Severity", "Critical"],
      ["Installed version", "1.6.0"],
      ["Affected versions", "<1.7.4"],
      ["Severity score (CVSS)", "9.1"],
    ]);
  });

  it("uses stable ids across reports and an ok state once the advisory is gone", () => {
    const a = buildVulnerabilityStory({ advisory, installedVersion: "1.6.0", condition: "bad" });
    const b = buildVulnerabilityStory({
      advisory: { ...advisory, severity: "high" },
      installedVersion: null,
      condition: "clear",
    });
    const ids = (s: typeof a) => s.findings.map((g) => [g.id, g.items.map((i) => i.id)]);
    expect(ids(a)).toEqual(ids(b));
    expect(b.findings[0]!.items[0]!.state).toBe("ok");
    expect(resolveStoredText(b.headline)).toContain("no longer has the advisory");
  });

  it("copes with a missing title and clips a very long one", () => {
    const none = buildVulnerabilityStory({ advisory: { ...advisory, title: "" }, installedVersion: null, condition: "bad" });
    expect(resolveStoredText(none.headline)).toBe("Script package “axios” has a critical security advisory");
    const long = buildVulnerabilityStory({ advisory: { ...advisory, title: "x".repeat(400) }, installedVersion: null, condition: "bad" });
    expect(resolveStoredText(long.headline).length).toBeLessThan(260);
  });

  it("links the package as subject and the settings as the next step", () => {
    const { links } = buildVulnerabilityStory({ advisory, installedVersion: null, condition: "bad" });
    expect(links.map((l) => [l.namespace, l.kindId, l.resourceId, l.role])).toEqual([
      ["script-packages", "package", "axios", "subject"],
      ["script-packages", "package", "axios", "primary"],
    ]);
    expect(resolveStoredText(links[1]!.label)).toBe("Open script packages");
  });

  it("is sent with every audit report (bad and clear)", async () => {
    const reports: Array<{ condition: string; story: unknown }> = [];
    await reportVulnerabilityProblems({
      handle: {
        report: async (input) => {
          reports.push({ condition: input.condition, story: input.story });
          return { problemId: null, href: null, state: null };
        },
      },
      previous: [{ ...advisory, packageName: "lodash", advisoryId: "9" }],
      current: [advisory],
      installedVersions: new Map([["axios", "1.6.0"]]),
    });
    expect(reports.map((r) => r.condition).toSorted()).toEqual(["bad", "clear"]);
    expect(reports.every((r) => r.story !== undefined)).toBe(true);
  });
});

// Regression (fin/12): the problem page showed the stored "high" and "moderate".
describe("the severity in words", () => {
  it("stands alone with a capital and reads as a word in a sentence", () => {
    const story = JSON.stringify(
      buildVulnerabilityStory({
        advisory: { ...advisory, severity: "moderate" },
        installedVersion: "1.0.0",
        condition: "bad",
      }),
    );
    expect(story).toContain("Medium");
    expect(story).toContain("medium");
    expect(story).not.toContain("moderate");
  });
});

import { describe, expect, test } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { createGuidanceRegistry } from "@checkstack/ai-backend";
import { statusPageContract } from "@checkstack/status-page-common";
import { buildStatusPageGuidance } from "./guidance";

describe("status page guidance", () => {
  const [section] = buildStatusPageGuidance();

  test("registers and is shown only to principals with the builder tools", () => {
    const names = new Set([
      ...extractAiToolPlaceholders({ text: section.body }),
      ...section.tools,
    ]);
    const guidance = createGuidanceRegistry({
      resolveName: (name) => (names.has(name) ? name.replace(".", "_") : undefined),
    });
    guidance.register(section);
    expect(guidance.validate()).toEqual([]);
    expect(guidance.getSections().map((s) => s.id)).toEqual(["pages"]);

    const shown = guidance.buildGuidanceSections({
      principalTools: [{ name: "statuspage_propose" }],
    });
    expect(shown).toHaveLength(1);
    expect(shown[0].body).toContain("statuspage_listWidgetTypes");
    expect(shown[0].body).not.toContain("{{tool:");
    expect(
      guidance.buildGuidanceSections({ principalTools: [{ name: "catalog_listSystems" }] }),
    ).toEqual([]);
  });

  test("walks the discover -> draft -> propose -> publish chain with real tools", () => {
    expect(section.tools).toEqual(["statuspage.propose", "statuspage.listWidgetTypes"]);
    for (const tool of [
      "statuspage.listWidgetTypes",
      "statuspage.propose",
      "statuspage.getStatusPage",
      "statuspage.publishStatusPage",
      "catalog.listSystems",
    ]) {
      expect(section.body).toContain(`{{tool:${tool}}}`);
    }
    // Every status-page tool it names is a contract procedure or the propose tool.
    const own = extractAiToolPlaceholders({ text: section.body })
      .filter((name) => name.startsWith("statuspage."))
      .map((name) => name.slice("statuspage.".length));
    for (const key of own) {
      expect(key === "propose" || key in statusPageContract).toBe(true);
    }
  });
});

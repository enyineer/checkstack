import { describe, expect, test } from "bun:test";
import type { ResolvedGuidanceSection } from "../guidance";
import { toProviderToolName } from "../tool-name";
import {
  buildMcpInstructions,
  buildWorkingRulesGuide,
  MCP_INSTRUCTIONS_BUDGET,
  WORKING_RULES_GUIDE_ID,
  withWorkingRulesGuide,
} from "./instructions";

/** The strictest limit a known client applies to `initialize.instructions`. */
const CLIENT_LIMIT = 4096;

const allTools = new Set(["ai_findTools", "system_issues", "ai_getGuidance"]);

const resolveName = (name: string): string => toProviderToolName(name);

/** A realistic guide: as long as the longest real one (`dashboards.building-dashboards`). */
function guide({
  index,
}: {
  index: number;
}): ResolvedGuidanceSection {
  return {
    id: `plugin${index}.building-dashboards`,
    title: `Building dashboards ${index}`,
    body: "body that is never inlined",
  };
}

/** The worst case: every tool, a long guide index, the compact toolset. */
function worstCase({ guides }: { guides: number }): string {
  const sections = withWorkingRulesGuide({
    sections: Array.from({ length: guides }, (_, index) => guide({ index })),
    availableNames: allTools,
    resolveName,
  });
  return buildMcpInstructions({
    availableNames: allTools,
    guidanceSections: sections,
    resolveName,
    writeTools: "all",
    toolset: "compact",
  });
}

describe("buildMcpInstructions size", () => {
  test("stays under the budget with ten guides, leaving headroom below the client limit", () => {
    const text = worstCase({ guides: 10 });
    expect(text.length).toBeLessThan(MCP_INSTRUCTIONS_BUDGET);
    expect(CLIENT_LIMIT - text.length).toBeGreaterThan(1000);
  });

  test("a growing guide index is the only thing that grows the text, one short line per guide", () => {
    const ten = worstCase({ guides: 10 }).length;
    const twenty = worstCase({ guides: 20 }).length;
    const perGuide = (twenty - ten) / 10;
    expect(perGuide).toBeLessThan(120);
    // 20 guides still fit in the client limit.
    expect(twenty).toBeLessThan(CLIENT_LIMIT);
  });

  test("the budget itself keeps real headroom under the client limit", () => {
    expect(CLIENT_LIMIT - MCP_INSTRUCTIONS_BUDGET).toBeGreaterThanOrEqual(1000);
  });
});

describe("working-rules guide", () => {
  test("holds the full text of the sections the instructions shorten", () => {
    const rules = buildWorkingRulesGuide({
      availableNames: allTools,
      resolveName,
    });
    expect(rules?.id).toBe(WORKING_RULES_GUIDE_ID);
    expect(rules?.body).toContain("## Finding tools");
    expect(rules?.body).toContain("Search before you tell the operator");
    expect(rules?.body).toContain("## Investigating issues");
    expect(rules?.body).toContain("one summary");
    expect(rules?.body).toContain("## Ids and values");
    expect(rules?.body).toContain("## Dates and times");
    expect(rules?.body).toContain("RFC 3339");
    expect(rules?.body).not.toContain("{{tool:");
  });

  test("is indexed in the instructions, whose sections stay short", () => {
    const text = worstCase({ guides: 0 });
    expect(text).toContain(`\`${WORKING_RULES_GUIDE_ID}\``);
    expect(text).not.toContain("Search before you tell the operator");
    expect(text).toContain("## Finding tools");
  });

  test("is absent for a principal without the tools it explains", () => {
    expect(
      buildWorkingRulesGuide({
        availableNames: new Set(),
        resolveName,
      }),
    ).toBeUndefined();
    expect(
      withWorkingRulesGuide({
        sections: [],
        availableNames: new Set(),
        resolveName,
      }),
    ).toEqual([]);
  });
});

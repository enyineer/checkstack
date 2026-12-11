import { describe, expect, test } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { integrationContract } from "@checkstack/integration-common";
import { createGuidanceRegistry } from "./guidance";
import { INTEGRATIONS_GUIDANCE, PLATFORM_GUIDANCE_SECTIONS } from "./platform-guidance";

describe("integration connections guidance", () => {
  const placeholders = extractAiToolPlaceholders({ text: INTEGRATIONS_GUIDANCE.body });

  test("ai-backend registers it for integration-backend (which sits below it)", () => {
    expect(PLATFORM_GUIDANCE_SECTIONS).toContain(INTEGRATIONS_GUIDANCE);
    const names = new Set([...placeholders, ...INTEGRATIONS_GUIDANCE.tools]);
    const guidance = createGuidanceRegistry({
      resolveName: (name) => (names.has(name) ? name.replace(".", "_") : undefined),
    });
    guidance.register(INTEGRATIONS_GUIDANCE);
    expect(guidance.validate()).toEqual([]);
    expect(
      guidance.buildGuidanceSections({
        principalTools: [{ name: "integration_listProviders" }],
      }),
    ).toHaveLength(1);
    expect(
      guidance.buildGuidanceSections({ principalTools: [{ name: "integration_getConnection" }] }),
    ).toEqual([]);
  });

  test("names only real integration procedures, discovery to create", () => {
    for (const name of placeholders) {
      expect(name.startsWith("integration.")).toBe(true);
      expect(name.slice("integration.".length) in integrationContract).toBe(true);
    }
    for (const tool of [
      "integration.listProviders",
      "integration.testProviderConnection",
      "integration.createConnection",
    ]) {
      expect(placeholders).toContain(tool);
    }
  });
});

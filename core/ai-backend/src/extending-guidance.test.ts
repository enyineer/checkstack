import { describe, expect, test } from "bun:test";
import { createGuidanceRegistry } from "./guidance";
import {
  EXTENDING_CHECKSTACK_TOOLS,
  EXTENDING_GUIDANCE,
} from "./extending-guidance";
import { PLATFORM_GUIDANCE_SECTIONS } from "./platform-guidance";
import { DOCS_INDEX } from "./generated/docs-index";

const toolNames = new Map([
  ["ai.getDoc", "ai_getDoc"],
  ["ai_getDoc", "ai_getDoc"],
  ["ai.searchDocs", "ai_searchDocs"],
  ["ai_searchDocs", "ai_searchDocs"],
]);

describe("extending-checkstack guidance", () => {
  const registry = createGuidanceRegistry({
    resolveName: (name) => toolNames.get(name),
  });
  registry.register(EXTENDING_GUIDANCE);

  test("is valid against the docs tools", () => {
    expect(registry.validate()).toEqual([]);
  });

  test("is included for a principal with the docs tools and not without", () => {
    const withDocs = registry.buildGuidanceSections({
      principalTools: [{ name: "ai_getDoc" }],
    });
    expect(withDocs.map((s) => s.id)).toEqual(["ai.extending-checkstack"]);
    expect(withDocs[0]?.body).toContain("ai_getDoc");
    expect(withDocs[0]?.body).toContain(
      "developer-guide/reference/extension-catalog",
    );
    expect(registry.buildGuidanceSections({ principalTools: [] })).toEqual([]);
    expect(EXTENDING_CHECKSTACK_TOOLS).toContain("ai.searchDocs");
  });

  test("is part of the platform guidance ai-backend registers", () => {
    expect(PLATFORM_GUIDANCE_SECTIONS).toContain(EXTENDING_GUIDANCE);
  });

  test("the catalog pages it points at are in the docs index", () => {
    const slugs = new Set(DOCS_INDEX.map((entry) => entry.slug));
    expect(slugs.has("developer-guide/reference/extension-catalog")).toBe(true);
    expect(
      slugs.has("developer-guide/reference/extension-catalog/healthcheck"),
    ).toBe(true);
  });
});

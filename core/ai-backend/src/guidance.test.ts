import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { describe, expect, test } from "bun:test";
import { type AiGuidanceSection } from "@checkstack/ai-backend-api";
import { createGuidanceRegistry, renderGuidanceSections } from "./guidance";

const known = new Map([
  ["healthcheck.propose", "healthcheck_propose"],
  ["healthcheck_propose", "healthcheck_propose"],
  ["catalog.createSystem", "catalog_createSystem"],
  ["catalog_createSystem", "catalog_createSystem"],
  ["automation.propose", "automation_propose"],
  ["automation_propose", "automation_propose"],
]);

function registry() {
  return createGuidanceRegistry({ resolveName: (name) => known.get(name) });
}

const onboarding: AiGuidanceSection = {
  id: "healthcheck.onboarding",
  label: "Monitoring setup",
  body: "Create the system with {{tool:catalog.createSystem}}, then {{tool:healthcheck.propose}}.",
  tools: ["healthcheck.propose", "catalog.createSystem"],
};

describe("guidance registry", () => {
  test("includes a section only when the principal has one of its tools", () => {
    const guidance = registry();
    guidance.register(onboarding);
    guidance.register({
      id: "automation.building",
      label: "Automations",
      body: "Use {{tool:automation.propose}}.",
      tools: ["automation.propose"],
    });

    const sections = guidance.buildGuidanceSections({
      principalTools: [{ id: "catalog_createSystem" }],
    });

    expect(sections.map((s) => s.id)).toEqual(["healthcheck.onboarding"]);
    expect(
      guidance.buildGuidanceSections({ principalTools: [] }),
    ).toEqual([]);
  });

  test("resolves placeholders to provider-safe tool names", () => {
    const guidance = registry();
    guidance.register(onboarding);
    const [section] = guidance.buildGuidanceSections({
      principalTools: [{ id: "healthcheck_propose" }],
    });
    expect(section?.body).toBe(
      "Create the system with catalog_createSystem, then healthcheck_propose.",
    );
  });

  test("sections are returned sorted by id", () => {
    const guidance = registry();
    guidance.register({ ...onboarding, id: "z.last" });
    guidance.register({ ...onboarding, id: "a.first" });
    expect(guidance.getSections().map((s) => s.id)).toEqual([
      "a.first",
      "z.last",
    ]);
  });

  test("a duplicate id is an authoring error", () => {
    const guidance = registry();
    guidance.register(onboarding);
    expect(() => guidance.register(onboarding)).toThrow(/Duplicate ai.guidance/);
  });

  test("a second plugin claiming a section id throws naming both plugins", () => {
    const guidance = registry();
    guidance.register(onboarding, { pluginId: "a" });
    expect(() => guidance.register(onboarding, { pluginId: "b" })).toThrow(
      /'a'.*'b'/,
    );
  });

  test("an uninstalled plugin's sections leave", () => {
    const guidance = registry();
    guidance.register(onboarding, { pluginId: "gone-guidance" });
    guidance.register({ ...onboarding, id: "keep.me" }, { pluginId: "keep" });
    unregisterAllRegistriesByOwner({ pluginId: "gone-guidance" });
    expect(guidance.getSections().map((s) => s.id)).toEqual(["keep.me"]);
  });

  test("assertValid throws on an unresolvable placeholder", () => {
    const guidance = registry();
    guidance.register({
      ...onboarding,
      body: "Call {{tool:ghost.tool}}.",
    });
    expect(guidance.validate()).toEqual([
      {
        sectionId: "healthcheck.onboarding",
        kind: "unresolved-placeholder",
        reference: "ghost.tool",
      },
    ]);
    expect(() => guidance.assertValid()).toThrow(/ghost\.tool/);
  });

  test("assertValid throws on an unknown tool in `tools`", () => {
    const guidance = registry();
    guidance.register({ ...onboarding, tools: ["nope.nothing"] });
    expect(guidance.validate()[0]?.kind).toBe("unknown-tool");
    expect(() => guidance.assertValid()).toThrow(/nope\.nothing/);
  });

  test("a valid registry passes assertValid", () => {
    const guidance = registry();
    guidance.register(onboarding);
    expect(guidance.validate()).toEqual([]);
    expect(() => guidance.assertValid()).not.toThrow();
  });
});

describe("renderGuidanceSections", () => {
  test("renders titled blocks and is empty without sections", () => {
    expect(renderGuidanceSections({ sections: [] })).toBe("");
    expect(
      renderGuidanceSections({
        sections: [
          { id: "a", title: "A", body: "alpha" },
          { id: "b", title: "B", body: "beta" },
        ],
      }),
    ).toBe("## A\nalpha\n\n## B\nbeta");
  });
});

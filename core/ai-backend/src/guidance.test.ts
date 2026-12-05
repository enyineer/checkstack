import { describe, expect, test } from "bun:test";
import {
  createGuidanceRegistry,
  renderGuidanceSections,
  type AiGuidanceSection,
} from "./guidance";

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
  title: "Monitoring setup",
  body: "Create the system with {{tool:catalog.createSystem}}, then {{tool:healthcheck.propose}}.",
  tools: ["healthcheck.propose", "catalog.createSystem"],
};

describe("guidance registry", () => {
  test("includes a section only when the principal has one of its tools", () => {
    const guidance = registry();
    guidance.contribute(onboarding);
    guidance.contribute({
      id: "automation.building",
      title: "Automations",
      body: "Use {{tool:automation.propose}}.",
      tools: ["automation.propose"],
    });

    const sections = guidance.buildGuidanceSections({
      principalTools: [{ name: "catalog_createSystem" }],
    });

    expect(sections.map((s) => s.id)).toEqual(["healthcheck.onboarding"]);
    expect(
      guidance.buildGuidanceSections({ principalTools: [] }),
    ).toEqual([]);
  });

  test("resolves placeholders to provider-safe tool names", () => {
    const guidance = registry();
    guidance.contribute(onboarding);
    const [section] = guidance.buildGuidanceSections({
      principalTools: [{ name: "healthcheck_propose" }],
    });
    expect(section?.body).toBe(
      "Create the system with catalog_createSystem, then healthcheck_propose.",
    );
  });

  test("sections are returned sorted by id", () => {
    const guidance = registry();
    guidance.contribute({ ...onboarding, id: "z.last" });
    guidance.contribute({ ...onboarding, id: "a.first" });
    expect(guidance.getSections().map((s) => s.id)).toEqual([
      "a.first",
      "z.last",
    ]);
  });

  test("a duplicate id is an authoring error", () => {
    const guidance = registry();
    guidance.contribute(onboarding);
    expect(() => guidance.contribute(onboarding)).toThrow(/already contributed/);
  });

  test("assertValid throws on an unresolvable placeholder", () => {
    const guidance = registry();
    guidance.contribute({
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
    guidance.contribute({ ...onboarding, tools: ["nope.nothing"] });
    expect(guidance.validate()[0]?.kind).toBe("unknown-tool");
    expect(() => guidance.assertValid()).toThrow(/nope\.nothing/);
  });

  test("a valid registry passes assertValid", () => {
    const guidance = registry();
    guidance.contribute(onboarding);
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

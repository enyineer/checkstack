import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { type RegisteredAiTool } from "@checkstack/ai-backend-api";
import {
  createAiToolRegistry,
  createGuidanceRegistry,
} from "@checkstack/ai-backend";
import { buildHealthcheckAiTools } from "./register-ai-tools";
import {
  buildHealthcheckGuidance,
  ONBOARDING_INSTRUCTION,
  ONBOARDING_TOOLS,
} from "./guidance";

/** A foreign tool (owned by another plugin) the onboarding prose refers to. */
function stub(name: string): RegisteredAiTool {
  return {
    id: name,
    label: "Test tool",
    description: name,
    effect: "read",
    input: z.object({}),
    requiredAccessRules: [],
    execute: async () => ({}),
  };
}

function buildRegistry() {
  const registry = createAiToolRegistry();
  for (const tool of buildHealthcheckAiTools()) registry.register(tool);
  for (const name of [
    "ai.probeUrl",
    "ai.askOperator",
    "catalog.listSystems",
    "catalog.createSystem",
    "catalog.createEnvironment",
    "catalog.setSystemEnvironments",
    "healthcheck.associateSystem",
    "healthcheck.testNow",
  ]) {
    registry.register(stub(name));
  }
  return registry;
}

function buildGuidance() {
  const registry = buildRegistry();
  const guidance = createGuidanceRegistry({
    resolveName: (name) => registry.resolveName(name),
  });
  for (const section of buildHealthcheckGuidance()) {
    guidance.register(section);
  }
  return guidance;
}

/** All-caps words (4+ letters) that are emphasis rather than acronyms. */
function shoutedWords(text: string): string[] {
  const acronyms = new Set(["HTTP", "HTTPS", "JSON", "UUID", "IANA", "SQL"]);
  return (text.match(/\b[A-Z]{4,}\b/g) ?? []).filter((w) => !acronyms.has(w));
}

describe("healthcheck guidance", () => {
  test("every placeholder and guard tool resolves against the registered tools", () => {
    expect(buildGuidance().validate()).toEqual([]);
  });

  test("the onboarding section appears only when a setup tool is available", () => {
    const guidance = buildGuidance();
    const withSetup = guidance.buildGuidanceSections({
      principalTools: [{ id: "healthcheck_propose" }],
    });
    expect(withSetup.map((s) => s.title)).toEqual(["Setting up monitoring"]);
    expect(withSetup[0]?.body).toContain("healthcheck_propose");
    expect(withSetup[0]?.body).toContain("ai_probeUrl");
    expect(withSetup[0]?.body).not.toContain("{{tool:");

    const readOnly = guidance.buildGuidanceSections({
      principalTools: [{ id: "catalog_listSystems" }],
    });
    expect(readOnly).toEqual([]);
  });

  test("keeps the onboarding behaviour: prefer HTTP, assign in one step, environments", () => {
    expect(ONBOARDING_TOOLS).toContain("healthcheck.propose");
    expect(ONBOARDING_INSTRUCTION).toContain("Prefer the HTTP strategy");
    expect(ONBOARDING_INSTRUCTION).toContain("healthcheck-http.request");
    expect(ONBOARDING_INSTRUCTION).toContain("assignToSystemId");
    expect(ONBOARDING_INSTRUCTION).toContain("stateThresholds");
    expect(ONBOARDING_INSTRUCTION).toContain("instead of cloning the system");
    expect(ONBOARDING_INSTRUCTION).toContain("{{tool:healthcheck.testNow}}");
    // Rule authoring: groups, severity, optional rules, match modes, types.
    for (const phrase of [
      "All of",
      "Any of",
      "None of",
      '"degraded"',
      "optional",
      '"every", "any", "none" or "index"',
      "expectedType",
      "pick a value from the raw response",
      // Check-level defaults with per-system overrides.
      "assignmentDefaults",
      "inherit",
      "override",
    ]) {
      expect(ONBOARDING_INSTRUCTION).toContain(phrase);
    }
    expect(shoutedWords(ONBOARDING_INSTRUCTION)).toEqual([]);
  });
});

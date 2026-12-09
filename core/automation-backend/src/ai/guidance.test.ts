import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  createAiToolRegistry,
  createGuidanceRegistry,
} from "@checkstack/ai-backend";
import { buildAutomationAiTools } from "./register-ai-tools";
import {
  AUTOMATION_BUILDING_INSTRUCTION,
  AUTOMATION_DEBUGGING_INSTRUCTION,
  buildAutomationGuidance,
} from "./guidance";

/** All-caps words (4+ letters) that are emphasis rather than acronyms. */
function shoutedWords(text: string): string[] {
  const acronyms = new Set(["HTTP", "HTTPS", "JSON", "UUID", "IANA", "SQL"]);
  return (text.match(/\b[A-Z]{4,}\b/g) ?? []).filter((w) => !acronyms.has(w));
}

function buildGuidance() {
  const registry = createAiToolRegistry();
  for (const tool of buildAutomationAiTools()) registry.register(tool);
  // Procedure-projected tools (built from `meta.ai`, so not in the hand-authored
  // set); `check:ai-surface` validates these against the real projection.
  for (const name of [
    "automation.explainRun",
    "automation.checkEvent",
    "automation.getExampleScope",
    "automation.testStep",
  ]) {
    registry.register({
      name,
      description: "stub",
      effect: "read",
      input: z.object({}),
      output: z.object({}),
      requiredAccessRules: [],
      async execute() {
        return {};
      },
    });
  }
  const guidance = createGuidanceRegistry({
    resolveName: (name) => registry.resolveName(name),
  });
  for (const section of buildAutomationGuidance()) guidance.contribute(section);
  return guidance;
}

describe("automation guidance", () => {
  test("every placeholder and guard tool resolves against the automation tools", () => {
    expect(buildGuidance().validate()).toEqual([]);
  });

  test("appears only when an automation tool is available, with resolved names", () => {
    const guidance = buildGuidance();
    const sections = guidance.buildGuidanceSections({
      principalTools: [{ name: "automation_propose" }],
    });
    expect(sections.map((s) => s.title)).toEqual([
      "Building automations",
      "Automation field reference",
    ]);
    const body = sections[0]?.body ?? "";
    const reference = sections[1]?.body ?? "";
    // The same help text the editor's "i" buttons show.
    expect(reference).toContain("trigger.filter");
    expect(reference).toContain("automation_propose");
    expect(reference).not.toContain("{{tool:");
    expect(body).toContain("automation_listCapabilities");
    expect(body).toContain("automation_getCapabilitySchema");
    expect(body).toContain("automation_listServiceAccounts");
    expect(body).toContain("automation_listConnections");
    expect(body).toContain("automation_testScript");
    expect(body).not.toContain("{{tool:");

    expect(
      guidance.buildGuidanceSections({
        principalTools: [{ name: "healthcheck_propose" }],
      }),
    ).toEqual([]);
  });

  test("teaches explaining and testing with the new tools", () => {
    expect(AUTOMATION_DEBUGGING_INSTRUCTION).toContain("{{tool:automation.explainRun}}");
    expect(AUTOMATION_DEBUGGING_INSTRUCTION).toContain("{{tool:automation.checkEvent}}");
    expect(AUTOMATION_DEBUGGING_INSTRUCTION).toContain("{{tool:automation.testStep}}");
    expect(AUTOMATION_DEBUGGING_INSTRUCTION).toContain("confirm true");
    expect(shoutedWords(AUTOMATION_DEBUGGING_INSTRUCTION)).toEqual([]);
    expect(
      buildAutomationGuidance().some((section) => section.id === "debugging"),
    ).toBe(true);
  });

  test("keeps the automation-building rules", () => {
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain(
      "Do not invent a service account",
    );
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain("whose accessRules cover");
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain("ask which to use");
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain("hand-roll");
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain(
      "Do not hardcode a URL or token",
    );
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain("egress allowlisted");
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain(
      "{{ artifacts.<actionId>.<artifactType>.<field> }}",
    );
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain("script_result.result");
    expect(shoutedWords(AUTOMATION_BUILDING_INSTRUCTION)).toEqual([]);
  });
});

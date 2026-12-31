import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  createAiToolRegistry,
  createGuidanceRegistry,
} from "@checkstack/ai-backend";
import { buildAutomationAiTools } from "./register-ai-tools";
import {
  AUTOMATION_BUILDING_INSTRUCTION,
  AUTOMATION_CONTINUE_WORK_INSTRUCTION,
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
    "automation.listAutomationTemplates",
    "automation.getAutomationTemplate",
    "automation.searchTargetOptions",
    "automation.previewTarget",
    "automation.listArtifacts",
    "automation.listRuns",
    "automation.cancelRun",
  ]) {
    registry.register({
      id: name,
      label: "Test tool",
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
  for (const section of buildAutomationGuidance()) guidance.register(section);
  return guidance;
}

describe("automation guidance", () => {
  test("the problems section names both actions and the derived key", () => {
    const section = buildAutomationGuidance().find((s) => s.id === "problems");
    expect(section?.body).toContain("automation.open_problem");
    expect(section?.body).toContain("automation.close_problem");
    expect(section?.body).toContain("derived from the system and environment");
  });

  test("the problems section teaches the problem lifecycle triggers", () => {
    const body = buildAutomationGuidance().find((s) => s.id === "problems")?.body ?? "";
    for (const id of [
      "automation.problem_opened",
      "automation.problem_escalated",
      "automation.problem_flapping",
      "automation.problem_recovered",
      "automation.problem_unmuted",
      "automation.problem_resolved",
    ]) {
      expect(body).toContain(id);
    }
    expect(body).toContain("trigger.payload.severity == 'critical'");
  });

  test("every placeholder and guard tool resolves against the automation tools", () => {
    expect(buildGuidance().validate()).toEqual([]);
  });

  test("appears only when an automation tool is available, with resolved names", () => {
    const guidance = buildGuidance();
    const sections = guidance.buildGuidanceSections({
      principalTools: [{ id: "automation_propose" }],
    });
    expect(sections.map((s) => s.title)).toEqual([
      "Building automations",
      "Continue work across runs",
      "Automation field reference",
      "Targets and outcomes",
      "Opening and closing problems",
    ]);
    const body = sections[0]?.body ?? "";
    const reference = sections[2]?.body ?? "";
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
        principalTools: [{ id: "healthcheck_propose" }],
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
    // Templates are the suggested starting point when one fits.
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain(
      "{{tool:automation.listAutomationTemplates}}",
    );
    expect(AUTOMATION_BUILDING_INSTRUCTION).toContain(
      "{{tool:automation.getAutomationTemplate}}",
    );
    expect(shoutedWords(AUTOMATION_BUILDING_INSTRUCTION)).toEqual([]);
  });

  test("the outcomes section covers target, preview, behavior, maintenance and common mistakes", () => {
    const guidance = buildGuidance();
    const outcomes = guidance
      .buildGuidanceSections({ principalTools: [{ id: "automation_propose" }] })
      .find((s) => s.title === "Targets and outcomes");
    const body = outcomes?.body ?? "";
    expect(body).toContain("automation_searchTargetOptions");
    expect(body).toContain("automation_previewTarget");
    expect(body).toContain("prefer an outcome over a raw event plus a filter");
    expect(body).toContain("maintenance outcome");
    expect(body).toContain("behavior all over a large or changing group");
    expect(body).toContain("only an environment");
    expect(body).toContain("without a target");
    // This run's system: subject targets, set_subject, ifNoSubject.
    expect(body).toContain("prefer target { subject: true } over hard-coded systems");
    expect(body).toContain("set_subject");
    expect(body).toContain("ifNoSubject");
    expect(body).toContain("providesSubject");
    expect(shoutedWords(body)).toEqual([]);
  });

  test("continue-work section teaches find_artifact by subject, empty results and closing", () => {
    const section = buildAutomationGuidance().find((s) => s.id === "continue-work");
    expect(section?.label).toBe("Continue work across runs");
    expect(AUTOMATION_CONTINUE_WORK_INSTRUCTION).toContain('key: "subject"');
    expect(AUTOMATION_CONTINUE_WORK_INSTRUCTION).toContain("close_artifact");
    expect(AUTOMATION_CONTINUE_WORK_INSTRUCTION).toContain("can come back empty");
    expect(AUTOMATION_CONTINUE_WORK_INSTRUCTION).toContain("{{tool:automation.listArtifacts}}");
    expect(shoutedWords(AUTOMATION_CONTINUE_WORK_INSTRUCTION)).toEqual([]);
  });
});

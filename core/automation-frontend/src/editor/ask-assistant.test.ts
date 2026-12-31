import { describe, expect, it } from "bun:test";
import type { AutomationDefinition } from "@checkstack/automation-common";
import { buildAskAssistantRequest } from "./ask-assistant";

const definition = {
  name: "Notify",
  triggers: [],
  conditions: [],
  actions: [],
  mode: "single",
  concurrency_scope: "automation",
  max_runs: 10,
} as AutomationDefinition;

describe("buildAskAssistantRequest", () => {
  it("attaches the draft as yaml and names the automation", () => {
    const request = buildAskAssistantRequest({ definition, automationId: "a1" });
    expect(request.prompt).toContain('the automation "Notify"');
    expect(request.prompt).not.toContain("a1");
    expect(request.context?.[0]?.content).toContain("# Automation id: a1");
    expect(request.context?.[0]?.language).toBe("yaml");
    expect(request.context?.[0]?.content).toContain("name: Notify");
  });

  it("says so for an unsaved automation", () => {
    expect(buildAskAssistantRequest({ definition }).prompt).toContain(
      "not saved yet",
    );
  });
});

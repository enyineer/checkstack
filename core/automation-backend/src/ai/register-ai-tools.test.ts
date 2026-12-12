import { describe, expect, test } from "bun:test";
import { buildAutomationAiTools } from "./register-ai-tools";

describe("buildAutomationAiTools", () => {
  test("registers the propose/update workflows with the right effect + manage rule", () => {
    const tools = buildAutomationAiTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    expect(byName.get("automation.propose")?.effect).toBe("mutate");
    expect(byName.get("automation.update")?.effect).toBe("mutate");
    // Plain single-procedure writes (delete) are generated from the contract.
    expect(byName.has("automation.delete")).toBe(false);

    // The mutating tools are gated by the manage rule.
    for (const name of [
      "automation.propose",
      "automation.update",
    ]) {
      expect(byName.get(name)?.requiredAccessRules).toEqual([
        "automation.automation.manage",
      ]);
    }
  });

  test("registers the read-effect capability tools gated by the read rule", () => {
    const tools = buildAutomationAiTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    expect(byName.get("automation.listCapabilities")?.effect).toBe("read");
    expect(byName.get("automation.getCapabilitySchema")?.effect).toBe("read");

    for (const name of [
      "automation.listCapabilities",
      "automation.getCapabilitySchema",
    ]) {
      expect(byName.get(name)?.requiredAccessRules).toEqual([
        "automation.automation.read",
      ]);
    }
  });
});

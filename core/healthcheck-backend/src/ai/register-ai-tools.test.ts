import { describe, expect, test } from "bun:test";
import { buildHealthcheckAiTools } from "./register-ai-tools";

describe("buildHealthcheckAiTools", () => {
  test("registers the propose/update workflows with the right effect + manage rule", () => {
    const tools = buildHealthcheckAiTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    expect(byName.get("healthcheck.propose")?.effect).toBe("mutate");
    expect(byName.get("healthcheck.update")?.effect).toBe("mutate");
    // Plain single-procedure writes (delete) are generated from the contract.
    expect(byName.has("healthcheck.delete")).toBe(false);

    // The mutating tools are gated by the manage rule.
    for (const name of [
      "healthcheck.propose",
      "healthcheck.update",
    ] as const) {
      expect(byName.get(name)?.requiredAccessRules).toEqual([
        "healthcheck.healthcheck.manage",
      ]);
    }
  });

  test("registers the read-only capability tools gated by the read rule", () => {
    const tools = buildHealthcheckAiTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    for (const name of [
      "healthcheck.listCapabilities",
      "healthcheck.getCapabilitySchema",
    ] as const) {
      const tool = byName.get(name);
      expect(tool?.effect).toBe("read");
      expect(tool?.requiredAccessRules).toEqual([
        "healthcheck.healthcheck.read",
      ]);
    }
  });
});

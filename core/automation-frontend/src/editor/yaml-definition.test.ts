import { describe, expect, it } from "bun:test";
import { stringify as stringifyYaml } from "yaml";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import { parseYamlDefinition } from "./yaml-definition";

describe("parseYamlDefinition", () => {
  it("accepts a definition with a triggers list and defaults the other lists", () => {
    const result = parseYamlDefinition({
      yamlText: "name: A\ntriggers:\n  - type: automation.interval\n",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.definition.triggers).toHaveLength(1);
    expect(result.definition.conditions).toEqual([]);
    expect(result.definition.actions).toEqual([]);
  });

  it("rejects a syntax error", () => {
    expect(parseYamlDefinition({ yamlText: ": : :" }).ok).toBe(false);
  });

  it("rejects a half-typed key that parses to the wrong shape", () => {
    // `:` parses to { "": null } - the editor would crash on it.
    expect(parseYamlDefinition({ yamlText: ":" }).ok).toBe(false);
  });

  it("rejects an empty document and a scalar", () => {
    expect(parseYamlDefinition({ yamlText: "" }).ok).toBe(false);
    expect(parseYamlDefinition({ yamlText: "x" }).ok).toBe(false);
  });

  it("rejects a list section that is not a list", () => {
    expect(
      parseYamlDefinition({ yamlText: "triggers: []\nactions: nope\n" }).ok,
    ).toBe(false);
  });
});

describe("YAML round trip of outcome triggers and conditions", () => {
  const definition = {
    name: "Payments down",
    triggers: [
      {
        id: "unhealthy",
        event: "healthcheck.system_unhealthy",
        target: {
          groups: ["g-payments"],
          environments: ["env-prod"],
          exclude: { systems: ["s-legacy"], environments: ["env-dev"] },
        },
        behavior: "first",
        config: { minStatus: "degraded" },
        for: { minutes: 5 },
      },
      // A legacy trigger keeps its exact shape (no target / behaviour added).
      { id: "opened", event: "incident.created", filter: "trigger.payload.severity == 'high'" },
    ],
    conditions: [
      {
        outcome: {
          id: "maintenance.system_in_maintenance",
          target: { teams: ["t-sre"] },
          match: "all",
          for: { minutes: 10 },
        },
      },
      { not: { outcome: { id: "maintenance.system_in_maintenance", target: { systems: ["s1"] } } } },
    ],
    actions: [
      {
        condition: {
          outcome: { id: "healthcheck.system_unhealthy", target: { systems: ["s1"] }, config: { a: 1 } },
        },
      },
    ],
    mode: "single",
  };

  it("parses what it stringified, unchanged", () => {
    const yamlText = stringifyYaml(definition);
    const result = parseYamlDefinition({ yamlText });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.definition).toEqual(definition as unknown as typeof result.definition);
    // And again: a second pass changes nothing (key order aside).
    const again = parseYamlDefinition({ yamlText: stringifyYaml(result.definition) });
    expect(again.ok && again.definition).toEqual(result.definition);
    // The contract accepts it and keeps target / behaviour / match.
    const parsed = AutomationDefinitionSchema.safeParse(result.definition);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.triggers[0]?.target).toEqual(definition.triggers[0]!.target);
    expect(parsed.data.triggers[0]?.behavior).toBe("first");
  });

  it("keeps a hand-written outcome trigger readable as YAML", () => {
    const result = parseYamlDefinition({
      yamlText: [
        "name: A",
        "triggers:",
        "  - event: healthcheck.system_unhealthy",
        "    target:",
        "      groups: [g1]",
        "    behavior: all",
        "",
      ].join("\n"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.definition.triggers[0]).toEqual({
      event: "healthcheck.system_unhealthy",
      target: { groups: ["g1"] },
      behavior: "all",
    });
  });
});

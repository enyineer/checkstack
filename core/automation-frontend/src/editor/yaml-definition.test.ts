import { describe, expect, it } from "bun:test";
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

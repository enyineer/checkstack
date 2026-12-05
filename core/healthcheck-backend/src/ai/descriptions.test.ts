import { describe, expect, test } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { buildHealthcheckAiTools } from "./register-ai-tools";

/** Tools other plugins own that these descriptions may point at. */
const FOREIGN_TOOLS = new Set([
  "ai.probeUrl",
  "ai.askOperator",
  "catalog.listSystems",
  "catalog.listEnvironments",
  "catalog.createSystem",
  "catalog.createEnvironment",
  "catalog.setSystemEnvironments",
  "healthcheck.propose",
  "healthcheck.associateSystem",
  "healthcheck.listCapabilities",
  "healthcheck.getCapabilitySchema",
  "healthcheck.getScriptContext",
  "healthcheck.testScript",
  "automation.listCapabilities",
  "automation.getCapabilitySchema",
  "automation.getScriptContext",
  "automation.testScript",
  "automation.propose",
]);

describe("health-check tool descriptions", () => {
  test("refer to other tools by resolvable placeholders only", () => {
    const tools = buildHealthcheckAiTools();
    const own = new Set(tools.map((tool) => tool.name));
    for (const tool of tools) {
      for (const ref of extractAiToolPlaceholders({ text: tool.description })) {
        expect(own.has(ref) || FOREIGN_TOOLS.has(ref)).toBe(true);
      }
    }
  });

  test("are calm prose without all-caps emphasis", () => {
    for (const tool of buildHealthcheckAiTools()) {
      const acronyms = new Set(["HTTP", "HTTPS", "JSON", "UUID", "IANA", "SQL"]);
      const shouted = (tool.description.match(/\b[A-Z]{4,}\b/g) ?? []).filter(
        (word) => !acronyms.has(word),
      );
      expect(shouted).toEqual([]);
    }
  });
});

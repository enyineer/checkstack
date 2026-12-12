import { describe, expect, test } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { createGuidanceRegistry } from "@checkstack/ai-backend";
import { telemetryContract } from "@checkstack/telemetry-common";
import { buildTelemetryGuidance } from "./ai-guidance";

describe("telemetry source guidance", () => {
  const [section] = buildTelemetryGuidance();
  const placeholders = extractAiToolPlaceholders({ text: section.body });

  test("registers and is shown only to principals with the source tools", () => {
    const names = new Set([...placeholders, ...section.tools]);
    const guidance = createGuidanceRegistry({
      resolveName: (name) => (names.has(name) ? name.replace(".", "_") : undefined),
    });
    guidance.register(section);
    expect(guidance.validate()).toEqual([]);
    expect(guidance.getSections().map((s) => s.id)).toEqual(["sources"]);
    const [shown] = guidance.buildGuidanceSections({
      principalTools: [{ name: "telemetry_createSource" }],
    });
    expect(shown.body).toContain("telemetry_listSourceTypes");
    expect(
      guidance.buildGuidanceSections({ principalTools: [{ name: "telemetry_getSource" }] }),
    ).toEqual([]);
  });

  test("names only real telemetry procedures (a platform package names no domain tool)", () => {
    expect(placeholders.length).toBeGreaterThan(0);
    for (const name of placeholders) {
      expect(name.startsWith("telemetry.")).toBe(true);
      expect(name.slice("telemetry.".length) in telemetryContract).toBe(true);
    }
    for (const tool of [
      "telemetry.listSourceTypes",
      "telemetry.listBindableStreams",
      "telemetry.testSourceConfig",
      "telemetry.createSource",
    ]) {
      expect(placeholders).toContain(tool);
    }
  });
});

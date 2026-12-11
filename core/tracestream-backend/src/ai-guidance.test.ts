import { describe, expect, test } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { createGuidanceRegistry } from "@checkstack/ai-backend";
import { tracestreamContract } from "@checkstack/tracestream-common";
import { buildTracestreamGuidance } from "./ai-guidance";

/** Every tool name the trace contract exposes: procedure keys and `ai.name` overrides. */
function tracestreamToolNames(): Set<string> {
  const names = new Set<string>();
  for (const [key, procedure] of Object.entries(tracestreamContract)) {
    names.add(`tracestream.${key}`);
    const ai = (procedure as unknown as { "~orpc": { meta: { ai?: { name?: string } } } })[
      "~orpc"
    ].meta.ai;
    if (ai?.name) names.add(ai.name);
  }
  return names;
}

describe("trace stream guidance", () => {
  const [section] = buildTracestreamGuidance();
  const placeholders = extractAiToolPlaceholders({ text: section.body });

  test("registers and is shown only to principals with the trace tools", () => {
    const names = new Set([...placeholders, ...section.tools]);
    const guidance = createGuidanceRegistry({
      resolveName: (name) => (names.has(name) ? name.replace(".", "_") : undefined),
    });
    guidance.register(section);
    expect(guidance.validate()).toEqual([]);
    expect(guidance.getSections().map((s) => s.id)).toEqual(["traces"]);
    expect(
      guidance.buildGuidanceSections({ principalTools: [{ name: "tracestream_listStreams" }] }),
    ).toHaveLength(1);
    expect(
      guidance.buildGuidanceSections({ principalTools: [{ name: "catalog_listSystems" }] }),
    ).toEqual([]);
  });

  test("covers streams, searching, lookup by id and system links with real tools", () => {
    const real = tracestreamToolNames();
    for (const name of placeholders.filter((n) => n.startsWith("tracestream."))) {
      expect(real.has(name)).toBe(true);
    }
    for (const tool of [
      "tracestream.createStream",
      "tracestream.searchTraces",
      "tracestream.findTraceById",
      "tracestream.setSystemLinks",
      "tracestream.serviceStats",
      "telemetry.createSource",
    ]) {
      expect(placeholders).toContain(tool);
    }
  });
});

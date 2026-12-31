import { describe, expect, it } from "bun:test";
import type { CompiledCallFlow } from "@checkstack/voice-common";
import { announceMoreAlerts } from "./more-alerts";

const flow = {
  locale: "en",
  entryNodeId: "ask",
  nodes: [{ id: "ask", type: "voice.keypress", routes: {} }],
} as unknown as CompiledCallFlow;

describe("announceMoreAlerts", () => {
  it("says how many alerts there are, then runs the flow", () => {
    const announced = announceMoreAlerts({ flow, count: 2 });
    expect(announced.nodes[0]).toMatchObject({
      id: announced.entryNodeId,
      routes: { next: "ask" },
      text: expect.stringContaining("You have 3 new alerts."),
    });
    expect(announced.nodes[1]).toBe(flow.nodes[0]!);
  });

  it("replaces the sentence of the call before instead of adding one", () => {
    const first = announceMoreAlerts({ flow, count: 2 });
    const second = announceMoreAlerts({ flow: first, count: 1 });
    expect(second.nodes).toHaveLength(2);
    expect(second.nodes[0]?.text).toContain("You have 2 new alerts.");
    expect(announceMoreAlerts({ flow: first, count: 0 })).toEqual(flow);
  });

  it("announces in the language of the call", () => {
    const german = announceMoreAlerts({
      flow: { ...flow, locale: "de" },
      count: 2,
    });
    expect(german.nodes[0]?.text).toContain("Sie haben 3 neue Alarme.");
  });
});

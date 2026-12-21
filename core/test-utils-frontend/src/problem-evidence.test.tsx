import "./setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup } from "@testing-library/react";
import { assertNoDefinitionIdLeak, renderProblemEvidence } from "./problem-evidence";

afterEach(() => cleanup());

const leaking = {
  id: "demo.leaky",
  component: ({ evidence }: { evidence: Record<string, unknown> }) => (
    <p>Kind {String(evidence.kind)}</p>
  ),
};

describe("assertNoDefinitionIdLeak", () => {
  it("throws when an evidence renderer shows a plugin-defined id", () => {
    expect(() =>
      renderProblemEvidence({
        renderer: leaking as never,
        evidence: { kind: "metricstream.metric-window" },
      }),
    ).toThrow(/metricstream\.metric-window/);
  });

  it("passes a renderer that shows a display name", () => {
    expect(() =>
      renderProblemEvidence({
        renderer: leaking as never,
        evidence: { kind: "Metric window" },
      }),
    ).not.toThrow();
  });

  it("ignores ids shown on purpose inside data-id-display", () => {
    const container = document.createElement("div");
    container.innerHTML =
      '<span data-id-display="technical details">metricstream.metric-window</span> Metric window';
    expect(() => assertNoDefinitionIdLeak({ container, label: "x" })).not.toThrow();
  });
});

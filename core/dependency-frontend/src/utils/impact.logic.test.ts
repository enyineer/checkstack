import { describe, expect, it } from "bun:test";
import { presentDependencyImpact } from "./impact.logic";

describe("presentDependencyImpact", () => {
  const names = { systemName: "Checkout", neighborName: "Payments" };

  it("labels the edge as an impact classification, not a status", () => {
    expect(
      presentDependencyImpact({
        impactType: "critical",
        direction: "depends-on",
        ...names,
      }).label,
    ).toBe("On failure: stops working");
    expect(
      presentDependencyImpact({
        impactType: "degraded",
        direction: "depends-on",
        ...names,
      }).label,
    ).toBe("On failure: works worse");
    expect(
      presentDependencyImpact({
        impactType: "informational",
        direction: "depends-on",
        ...names,
      }).label,
    ).toBe("Only for information");
  });

  it("maps each impact type to its tone", () => {
    expect(
      presentDependencyImpact({
        impactType: "critical",
        direction: "depends-on",
        ...names,
      }).tone,
    ).toBe("critical");
    expect(
      presentDependencyImpact({
        impactType: "degraded",
        direction: "depends-on",
        ...names,
      }).tone,
    ).toBe("degraded");
    expect(
      presentDependencyImpact({
        impactType: "informational",
        direction: "depends-on",
        ...names,
      }).tone,
    ).toBe("informational");
  });

  it("for 'depends-on', the neighbor is the cause and this system suffers", () => {
    const { description } = presentDependencyImpact({
      impactType: "critical",
      direction: "depends-on",
      ...names,
    });
    // Payments (neighbor/upstream) going down takes Checkout (this system) down.
    expect(description).toBe(
      "When Payments is down, Checkout counts as down too.",
    );
  });

  it("for 'depended-on-by', this system is the cause and the neighbor suffers", () => {
    const { description } = presentDependencyImpact({
      impactType: "critical",
      direction: "depended-on-by",
      ...names,
    });
    // Checkout (this system/upstream) going down takes Payments (neighbor) down.
    expect(description).toBe(
      "When Checkout is down, Payments counts as down too.",
    );
  });

  it("degraded and informational descriptions are directional too", () => {
    expect(
      presentDependencyImpact({
        impactType: "degraded",
        direction: "depended-on-by",
        ...names,
      }).description,
    ).toBe("While Checkout has a problem, Payments counts as degraded.");
    expect(
      presentDependencyImpact({
        impactType: "informational",
        direction: "depends-on",
        ...names,
      }).description,
    ).toBe("Problems of Payments do not change the status of Checkout.");
  });
});

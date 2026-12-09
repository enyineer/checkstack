import { describe, expect, it } from "bun:test";
import { statusKindStyles } from "@checkstack/ui";
import { incidentStatusKind } from "./incidentStatusKind";

describe("incidentStatusKind", () => {
  it("maps each incident status to its status", () => {
    expect(incidentStatusKind("investigating")).toBe("degraded");
    expect(incidentStatusKind("identified")).toBe("degraded");
    expect(incidentStatusKind("fixing")).toBe("degraded");
    expect(incidentStatusKind("monitoring")).toBe("neutral");
    expect(incidentStatusKind("resolved")).toBe("up");
  });

  it("renders monitoring through the neutral status (the timeline dot is neutral grey)", () => {
    const kind = incidentStatusKind("monitoring");
    expect(kind).toBe("neutral");
    expect(statusKindStyles[kind].fill).toBe(statusKindStyles.neutral.fill);
  });
});

import { describe, expect, it } from "bun:test";
import { pillToneKind, statusKindStyles } from "@checkstack/ui";
import { incidentStatusTone } from "./incidentStatusTone";

describe("incidentStatusTone", () => {
  it("maps each incident status to its tone", () => {
    expect(incidentStatusTone("investigating")).toBe("warn");
    expect(incidentStatusTone("identified")).toBe("warn");
    expect(incidentStatusTone("fixing")).toBe("warn");
    expect(incidentStatusTone("monitoring")).toBe("info");
    expect(incidentStatusTone("resolved")).toBe("ok");
  });

  it("renders monitoring through the neutral status kind (the timeline dot is neutral grey)", () => {
    const kind = pillToneKind[incidentStatusTone("monitoring")];
    expect(kind).toBe("neutral");
    expect(statusKindStyles[kind].fill).toBe(statusKindStyles.neutral.fill);
  });
});

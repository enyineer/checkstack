import { describe, expect, it } from "bun:test";
import { HIDDEN_SYSTEM_LABEL, resolveSystemLabel } from "./system-label";

const systems = [{ id: "a", name: "Payments" }];

describe("resolveSystemLabel", () => {
  it("returns the name of a readable system", () => {
    expect(resolveSystemLabel({ systems, systemId: "a" })).toBe("Payments");
  });
  it("labels a system the caller cannot read instead of printing its id", () => {
    expect(resolveSystemLabel({ systems, systemId: "b" })).toBe(
      HIDDEN_SYSTEM_LABEL,
    );
  });
});

import { describe, expect, it } from "bun:test";
import { navDecoratorModel } from "./navDecorator.logic";

const statuses = {
  a: { status: "healthy" as const },
  b: { status: "unhealthy" as const },
  c: { status: "unknown" as const },
};

describe("navDecoratorModel", () => {
  it("maps health onto a status kind with its word", () => {
    expect(navDecoratorModel({ statuses, systemId: "a" })).toEqual({
      kind: "up",
      label: "Up",
    });
    expect(navDecoratorModel({ statuses, systemId: "b" })).toEqual({
      kind: "down",
      label: "Down",
    });
    expect(navDecoratorModel({ statuses, systemId: "c" })?.kind).toBe("nodata");
  });

  it("a down verdict wins over healthy checks, so the sidebar agrees with Home", () => {
    const verdicts = new Map<string, "down" | "degraded" | null>([
      ["a", "down"],
      ["c", "degraded"],
    ]);
    expect(navDecoratorModel({ statuses, verdicts, systemId: "a" })).toEqual({
      kind: "down",
      label: "Down",
    });
    expect(navDecoratorModel({ statuses, verdicts, systemId: "c" })?.kind).toBe(
      "degraded",
    );
  });

  it("never reads Up for a system nothing measured", () => {
    expect(navDecoratorModel({ statuses, systemId: "c" })?.kind).not.toBe("up");
  });

  it("draws nothing while loading or for a system missing from the read", () => {
    expect(navDecoratorModel({ statuses: undefined, systemId: "a" })).toBeUndefined();
    expect(navDecoratorModel({ statuses, systemId: "zzz" })).toBeUndefined();
  });
});

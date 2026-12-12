import { describe, expect, it } from "bun:test";
import { cn } from "./utils";

describe("cn with the Porcelain scale", () => {
  it("keeps a text colour next to the custom kpi size", () => {
    expect(cn("text-ink", "text-kpi")).toBe("text-ink text-kpi");
  });

  it("merges custom sizes against the standard ones", () => {
    expect(cn("text-sm", "text-kpi")).toBe("text-kpi");
    expect(cn("text-kpi", "text-wall")).toBe("text-wall");
  });

  it("treats shadow-float as a shadow", () => {
    expect(cn("shadow-lg", "shadow-float")).toBe("shadow-float");
  });
});

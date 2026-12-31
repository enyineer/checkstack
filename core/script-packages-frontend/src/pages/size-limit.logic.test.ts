import { describe, expect, it } from "bun:test";
import { sizeLimitProblem } from "./size-limit.logic";

describe("sizeLimitProblem", () => {
  it("needs both sizes, the warning first", () => {
    expect(sizeLimitProblem({ warnMb: null, blockMb: 300 })).toBe("Enter both sizes");
    expect(sizeLimitProblem({ warnMb: 300, blockMb: 300 })).toBe(
      "The warning has to come before the limit",
    );
    expect(sizeLimitProblem({ warnMb: 150, blockMb: 300 })).toBeUndefined();
  });
});

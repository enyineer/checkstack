import { describe, expect, it } from "bun:test";
import { viaLabelFor } from "./via-label";

describe("viaLabelFor", () => {
  it("labels nested steps by their branch", () => {
    expect(viaLabelFor({ slot: "choose-when", whenIndex: 1 })).toBe("Branch 2");
    expect(viaLabelFor({ slot: "choose-else" })).toBe("Else");
    expect(viaLabelFor({ slot: "sequence" })).toBeUndefined();
  });
});

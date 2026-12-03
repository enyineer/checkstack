import { describe, expect, it } from "bun:test";
import { safeSecretEquals } from "./secret-compare";

describe("safeSecretEquals", () => {
  it("accepts the exact secret", () => {
    expect(safeSecretEquals({ presented: "s3cret", expected: "s3cret" })).toBe(
      true,
    );
  });

  it("rejects a different secret of the same length", () => {
    expect(safeSecretEquals({ presented: "s3creT", expected: "s3cret" })).toBe(
      false,
    );
  });

  it("rejects a prefix / longer value", () => {
    expect(safeSecretEquals({ presented: "s3c", expected: "s3cret" })).toBe(
      false,
    );
    expect(
      safeSecretEquals({ presented: "s3cret-extra", expected: "s3cret" }),
    ).toBe(false);
  });

  it("rejects missing or empty values", () => {
    expect(safeSecretEquals({ presented: null, expected: "s3cret" })).toBe(
      false,
    );
    expect(safeSecretEquals({ presented: undefined, expected: "x" })).toBe(
      false,
    );
    expect(safeSecretEquals({ presented: "", expected: "" })).toBe(false);
  });
});

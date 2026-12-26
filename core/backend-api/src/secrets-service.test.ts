import { describe, expect, it } from "bun:test";
import { EMPTY_MASKING_CONTEXT } from "./secrets-service";

describe("EMPTY_MASKING_CONTEXT", () => {
  it("is a no-op when it holds no values", () => {
    expect(EMPTY_MASKING_CONTEXT.size).toBe(0);
    const text = "nothing to mask token-abc-123";
    expect(EMPTY_MASKING_CONTEXT.maskText(text)).toBe(text);
    const payload = { a: "token-abc-123" };
    expect(EMPTY_MASKING_CONTEXT.maskDeep(payload)).toBe(payload);
  });
});

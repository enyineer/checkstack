import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { validateToolInput } from "./tool-input";

describe("validateToolInput", () => {
  test("returns the parsed data on success", () => {
    const result = validateToolInput({
      schema: z.object({ id: z.string() }),
      input: { id: "a" },
    });
    expect(result).toEqual({ success: true, data: { id: "a" } });
  });

  test("coerces offset-bearing ISO strings to dates", () => {
    const result = validateToolInput({
      schema: z.object({ at: z.date() }),
      input: { at: "2026-07-01T22:00:00Z" },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect((result.data as { at: Date }).at).toBeInstanceOf(Date);
    }
  });

  test("rejects zone-less dates with a model-readable issue", () => {
    const result = validateToolInput({
      schema: z.object({ at: z.date() }),
      input: { at: "2026-07-01T22:00:00" },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues[0]?.message).toContain("timezone offset");
    }
  });

  test("maps zod issues to path + message", () => {
    const result = validateToolInput({
      schema: z.object({ items: z.array(z.object({ n: z.number() })) }),
      input: { items: [{ n: "x" }] },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues[0]?.path).toEqual(["items", 0, "n"]);
    }
  });
});

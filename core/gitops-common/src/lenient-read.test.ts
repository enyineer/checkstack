import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { readLenient, readLenientArray, readLenientRecord } from "./lenient-read";

describe("readLenient", () => {
  it("returns the parsed value when it matches", () => {
    expect(readLenient({ schema: z.number(), value: 3 })).toBe(3);
  });

  it("returns undefined instead of throwing when it does not", () => {
    expect(readLenient({ schema: z.number(), value: "3" })).toBeUndefined();
  });

  it("reads records and arrays with empty fallbacks", () => {
    expect(readLenientRecord({ a: 1 })).toEqual({ a: 1 });
    expect(readLenientRecord("x")).toEqual({});
    expect(readLenientRecord([1])).toEqual({});
    expect(readLenientArray([1, "a"])).toEqual([1, "a"]);
    expect(readLenientArray({ 0: 1 })).toEqual([]);
  });
});

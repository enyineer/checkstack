import { describe, expect, it } from "bun:test";
import { toRecord } from "./to-record";

interface Shape {
  id: string;
  nested: { n: number };
}

describe("toRecord", () => {
  it("copies an interface-typed object into a plain record", () => {
    const shape: Shape = { id: "a", nested: { n: 1 } };
    const record = toRecord(shape);
    expect(record).toEqual({ id: "a", nested: { n: 1 } });
    expect(record).not.toBe(shape);
    expect(record.nested).toBe(shape.nested);
  });

  it("rejects a non-object at compile time", () => {
    // @ts-expect-error - a string is not an object
    expect(toRecord("x")).toEqual({ 0: "x" });
  });
});

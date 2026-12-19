import { describe, expect, it } from "bun:test";
import { readFromSystemParam } from "./from-system";

const read = (query: string) =>
  readFromSystemParam({ params: new URLSearchParams(query) });

describe("readFromSystemParam", () => {
  it("reads fromSystem", () => {
    expect(read("fromSystem=s1")).toBe("s1");
  });

  it("prefers fromSystem over the legacy param", () => {
    expect(read("fromSystem=s1&from=s2")).toBe("s1");
  });

  it("still reads a legacy from=<systemId>", () => {
    expect(read("from=0b6c-uuid")).toBe("0b6c-uuid");
  });

  it("ignores a legacy from that is a time range", () => {
    expect(read("from=now-6h&to=now")).toBeUndefined();
    expect(read("from=2026-01-01T00:00:00Z")).toBeUndefined();
    expect(read("")).toBeUndefined();
  });
});

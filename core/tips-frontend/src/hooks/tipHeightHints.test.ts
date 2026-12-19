import { describe, expect, it } from "bun:test";
import {
  TIP_HEIGHT_HINTS_KEY,
  readTipHeightHint,
  writeTipHeightHint,
} from "./tipHeightHints";

function memoryStorage(initial?: string) {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(TIP_HEIGHT_HINTS_KEY, initial);
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

describe("tip height hints", () => {
  it("has no hint on a first visit", () => {
    expect(
      readTipHeightHint({ tipId: "incident.report", storage: memoryStorage() }),
    ).toBeUndefined();
  });

  it("remembers the height a banner took, and 0 for a hidden one", () => {
    const storage = memoryStorage();
    writeTipHeightHint({ tipId: "a.b", height: 121.6, storage });
    writeTipHeightHint({ tipId: "c.d", height: 0, storage });
    expect(readTipHeightHint({ tipId: "a.b", storage })).toBe(122);
    expect(readTipHeightHint({ tipId: "c.d", storage })).toBe(0);
  });

  it("ignores corrupt storage instead of throwing", () => {
    expect(
      readTipHeightHint({ tipId: "a.b", storage: memoryStorage("{not json") }),
    ).toBeUndefined();
    expect(
      readTipHeightHint({ tipId: "a.b", storage: memoryStorage('{"a.b":"x"}') }),
    ).toBeUndefined();
  });
});

import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { renderHook } from "@testing-library/react";
import { activeNowTickerCount, subscribeNow, useNow } from "./useNow";

describe("useNow", () => {
  it("shares one timer per interval across subscribers", () => {
    const before = activeNowTickerCount();
    const a = subscribeNow({ intervalMs: 12_345, listener: () => {} });
    const b = subscribeNow({ intervalMs: 12_345, listener: () => {} });
    expect(activeNowTickerCount()).toBe(before + 1);
    a();
    expect(activeNowTickerCount()).toBe(before + 1);
    b();
    expect(activeNowTickerCount()).toBe(before);
  });

  it("returns the current time and releases the timer on unmount", () => {
    const before = activeNowTickerCount();
    const { result, unmount } = renderHook(() => useNow({ intervalMs: 54_321 }));
    expect(result.current).toBeInstanceOf(Date);
    expect(Math.abs(result.current.getTime() - Date.now())).toBeLessThan(5000);
    expect(activeNowTickerCount()).toBe(before + 1);
    unmount();
    expect(activeNowTickerCount()).toBe(before);
  });

  it("notifies listeners on each tick", async () => {
    let calls = 0;
    const off = subscribeNow({ intervalMs: 5, listener: () => (calls += 1) });
    await new Promise((r) => setTimeout(r, 30));
    off();
    expect(calls).toBeGreaterThan(0);
  });
});

import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { subscribeNow } from "./useNow";

describe("useNow", () => {

  it("notifies listeners on each tick", async () => {
    let calls = 0;
    const off = subscribeNow({ intervalMs: 5, listener: () => (calls += 1) });
    await new Promise((r) => setTimeout(r, 30));
    off();
    expect(calls).toBeGreaterThan(0);
  });
});

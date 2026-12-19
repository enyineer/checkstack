import { describe, expect, test } from "bun:test";
import { serializeCalls } from "./serialize";

describe("serializeCalls", () => {
  test("never overlaps concurrent calls and keeps order", async () => {
    let active = 0;
    let maxActive = 0;
    const order: number[] = [];
    const fn = serializeCalls(async (n: number) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      order.push(n);
      active--;
    });
    await Promise.all([fn(1), fn(2), fn(3)]);
    expect(maxActive).toBe(1);
    expect(order).toEqual([1, 2, 3]);
  });

  test("a failing call rejects its caller but does not block later calls", async () => {
    const fn = serializeCalls(async (n: number) => {
      if (n === 1) throw new Error("boom");
      return n;
    });
    const first = fn(1);
    const second = fn(2);
    await expect(first).rejects.toThrow("boom");
    expect(await second).toBe(2);
  });
});

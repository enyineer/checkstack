import { describe, expect, it } from "bun:test";
import { BrowserCapacityError, Semaphore } from "./semaphore";

describe("Semaphore", () => {
  it("admits up to the limit at once", async () => {
    const semaphore = new Semaphore(2);
    const a = await semaphore.acquire({ maxWaitMs: 10 });
    const b = await semaphore.acquire({ maxWaitMs: 10 });
    expect(semaphore.active).toBe(2);
    a.release();
    b.release();
    expect(semaphore.active).toBe(0);
  });

  it("makes a third caller wait, then hands it the freed slot", async () => {
    const semaphore = new Semaphore(1);
    const first = await semaphore.acquire({ maxWaitMs: 10 });
    const second = semaphore.acquire({ maxWaitMs: 1000 });
    expect(semaphore.waiting).toBe(1);
    first.release();
    const got = await second;
    expect(got.waitedMs).toBeGreaterThanOrEqual(0);
    expect(semaphore.active).toBe(1);
    got.release();
    expect(semaphore.active).toBe(0);
  });

  it("a newcomer cannot steal a slot that was handed to a waiter", async () => {
    const semaphore = new Semaphore(1);
    const first = await semaphore.acquire({ maxWaitMs: 10 });
    const waiter = semaphore.acquire({ maxWaitMs: 1000 });
    first.release();
    // The slot already belongs to the waiter: a newcomer has to wait.
    const newcomer = semaphore.acquire({ maxWaitMs: 20 });
    await expect(newcomer).rejects.toBeInstanceOf(BrowserCapacityError);
    const held = await waiter;
    expect(semaphore.active).toBe(1);
    held.release();
    await newcomer.catch(() => {});
  });

  it("gives up with a capacity error that names the limit", async () => {
    const semaphore = new Semaphore(1);
    const first = await semaphore.acquire({ maxWaitMs: 10 });
    await expect(semaphore.acquire({ maxWaitMs: 30 })).rejects.toThrow(
      /already runs 1 browser check/,
    );
    expect(semaphore.waiting).toBe(0);
    first.release();
  });

  it("stops waiting when the signal aborts, and never leaks the slot", async () => {
    const semaphore = new Semaphore(1);
    const first = await semaphore.acquire({ maxWaitMs: 10 });
    const controller = new AbortController();
    const waiting = semaphore.acquire({ maxWaitMs: 1000, signal: controller.signal });
    controller.abort(new Error("run aborted"));
    await expect(waiting).rejects.toThrow("run aborted");
    first.release();
    expect(semaphore.active).toBe(0);
  });

  it("release is idempotent", async () => {
    const semaphore = new Semaphore(1);
    const slot = await semaphore.acquire({ maxWaitMs: 10 });
    slot.release();
    slot.release();
    expect(semaphore.active).toBe(0);
  });
});

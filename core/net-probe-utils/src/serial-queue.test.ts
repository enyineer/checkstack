import { describe, expect, it } from "bun:test";
import { createSerialQueue } from "./serial-queue";

describe("createSerialQueue", () => {
  it("starts a task only after the one before it settled", async () => {
    const enqueue = createSerialQueue();
    const log: string[] = [];
    const task = (name: string) => async () => {
      log.push(`${name} start`);
      await Bun.sleep(5);
      log.push(`${name} end`);
      return name;
    };
    expect(await Promise.all([enqueue(task("a")), enqueue(task("b"))])).toEqual(["a", "b"]);
    expect(log).toEqual(["a start", "a end", "b start", "b end"]);
  });

  it("keeps going after a task that failed", async () => {
    const enqueue = createSerialQueue();
    const failed = enqueue(async () => {
      throw new Error("no");
    });
    const next = enqueue(async () => "ok");
    await expect(failed).rejects.toThrow("no");
    expect(await next).toBe("ok");
  });
});

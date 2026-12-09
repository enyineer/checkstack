import { describe, expect, it } from "bun:test";
import { createStopAndFlush } from "./stop-and-flush";

describe("createStopAndFlush", () => {
  it("runs the steps newest first and only once across repeated runs", async () => {
    const calls: string[] = [];
    const stopAndFlush = createStopAndFlush();
    stopAndFlush.add(async () => void calls.push("first"));
    stopAndFlush.add(async () => void calls.push("second"));

    await stopAndFlush.run();
    await stopAndFlush.run();

    expect(calls).toEqual(["second", "first"]);
  });

  it("is a no-op when nothing was added (init never ran)", async () => {
    await createStopAndFlush().run();
  });
});

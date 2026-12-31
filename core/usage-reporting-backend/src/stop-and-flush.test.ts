import { describe, expect, it } from "bun:test";
import { createUsageRecorder } from "./recorder";
import { createStopAndFlush } from "./stop-and-flush";
import { createInMemoryUsageStore } from "./testing/in-memory-store";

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

  it("writes the buffered counters on shutdown, once", async () => {
    const store = createInMemoryUsageStore();
    const recorder = createUsageRecorder({
      store,
      readLevel: async () => "usage",
      now: () => new Date("2026-03-05T10:00:00.000Z"),
    });
    await recorder.flush(); // learns the level
    const stopRecorder = recorder.start();
    recorder.recordFeature({ key: "incident.incidents_opened", by: 3 });

    const stopAndFlush = createStopAndFlush();
    stopAndFlush.add(async () => {
      stopRecorder();
      await recorder.flush();
    });
    // The platform shutdown hook and the plugin cleanup both fire.
    await stopAndFlush.run();
    await stopAndFlush.run();

    expect(Object.fromEntries(store.counters)).toEqual({
      "2026-03-05|f:incident.incidents_opened": 3,
    });
  });
});

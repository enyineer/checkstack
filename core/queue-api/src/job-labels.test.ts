import { describe, expect, test } from "bun:test";
import { JobLabels, humanizeQueueName } from "./job-labels";

const labels = () => {
  const registry = new JobLabels();
  registry.add([
    { queue: "logs", consumerGroup: "logs", scheduleId: "logs-rollup", label: "Summarize logs" },
    { queue: "logs", consumerGroup: "logs", scheduleId: "logs-cleanup", label: "Delete old logs" },
    { queue: "checks", consumerGroup: "executor", label: "Run a health check" },
  ]);
  return registry;
};

describe("JobLabels", () => {
  test("tells scheduled jobs on one queue apart by their schedule", () => {
    expect(
      labels().labelOf({ queue: "logs", consumerGroup: "logs", scheduleId: "logs-cleanup" }),
    ).toBe("Delete old logs");
  });

  test("names a schedule per record after the worker that runs it", () => {
    expect(labels().labelOf({ queue: "checks", scheduleId: "check-1234" })).toBe(
      "Run a health check",
    );
  });

  test("a job from an older release without a schedule id still reads well", () => {
    expect(labels().labelOf({ queue: "checks", consumerGroup: "executor" })).toBe(
      "Run a health check",
    );
    // Two jobs share the queue: which one it is cannot be told.
    expect(labels().labelOf({ queue: "logs", consumerGroup: "logs" })).toBe("Logs");
  });

  test("a job nobody registers anymore gets words, never a raw id", () => {
    expect(labels().labelOf({ queue: "oncall-page-step" })).toBe("Oncall page step");
    expect(humanizeQueueName({ queue: undefined })).toBe("Unknown job");
  });

  // Regression (fin/9): two "Sync from Git" schedules looked the same.
  test("schedules of one worker say what they work on", async () => {
    const registry = labels();
    const asked: string[][] = [];
    registry.add([
      {
        queue: "sync",
        consumerGroup: "sync",
        label: "Sync from Git",
        nameSchedules: async ({ scheduleIds }) => {
          asked.push([...scheduleIds]);
          return new Map([["a", "acme/platform"], ["b", "acme/shop"]]);
        },
      },
    ]);
    const names = await registry.describe({
      jobs: [
        { queue: "sync", scheduleId: "a" },
        { queue: "sync", scheduleId: "b", consumerGroup: "sync" },
        { queue: "sync", scheduleId: "gone" },
        { queue: "sync", consumerGroup: "sync" },
        { queue: "checks", scheduleId: "a" },
      ],
      onError: () => {},
    });
    expect(names).toEqual([
      "Sync from Git: acme/platform",
      "Sync from Git: acme/shop",
      "Sync from Git",
      "Sync from Git",
      "Run a health check",
    ]);
    // One question for the whole page.
    expect(asked).toEqual([["a", "b", "gone"]]);
  });

  test("a worker that cannot name its schedules leaves the plain name", async () => {
    const registry = new JobLabels();
    registry.add([
      { queue: "sync", label: "Sync from Git", nameSchedules: async () => { throw new Error("db down"); } },
    ]);
    const failed: string[] = [];
    expect(
      await registry.describe({
        jobs: [{ queue: "sync", scheduleId: "a" }],
        onError: ({ label }) => failed.push(label),
      }),
    ).toEqual(["Sync from Git"]);
    expect(failed).toEqual(["Sync from Git"]);
  });

  test("a job registered again shows its new name", () => {
    const registry = labels();
    registry.add([{ queue: "checks", consumerGroup: "executor", label: "Check a system" }]);
    expect(registry.labelOf({ queue: "checks", consumerGroup: "executor" })).toBe("Check a system");
  });
});

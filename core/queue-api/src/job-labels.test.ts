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

  test("a job nobody registers any more gets words, never a raw id", () => {
    expect(labels().labelOf({ queue: "oncall-page-step" })).toBe("Oncall page step");
    expect(humanizeQueueName({ queue: undefined })).toBe("Unknown job");
  });

  test("a job registered again shows its new name", () => {
    const registry = labels();
    registry.add([{ queue: "checks", consumerGroup: "executor", label: "Check a system" }]);
    expect(registry.labelOf({ queue: "checks", consumerGroup: "executor" })).toBe("Check a system");
  });
});

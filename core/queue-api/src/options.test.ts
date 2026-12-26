import { describe, expect, it } from "bun:test";
import {
  QUEUE_MAX_PRIORITY,
  assertConsumeOptions,
  assertEnqueueOptions,
  assertRecurringOptions,
  retryDelaySeconds,
} from "./options";

describe("queue options", () => {
  it("accepts what the contract allows", () => {
    assertEnqueueOptions(undefined);
    assertEnqueueOptions({ priority: QUEUE_MAX_PRIORITY, startDelay: 0.5, jobId: "a:b" });
    assertConsumeOptions({ consumerGroup: "g", maxRetries: 0 });
    assertRecurringOptions({ jobId: "j", cronPattern: "* * * * *" });
  });

  for (const options of [
    { priority: -1 },
    { priority: QUEUE_MAX_PRIORITY + 1 },
    { priority: 0.5 },
    { startDelay: -1 },
    { jobId: "" },
  ]) {
    it(`refuses to enqueue with ${JSON.stringify(options)}`, () => {
      expect(() => assertEnqueueOptions(options)).toThrow(/Invalid enqueue options/);
    });
  }

  it("refuses a consumer without a group and a schedule without a time", () => {
    expect(() => assertConsumeOptions({ consumerGroup: "" })).toThrow(
      /Invalid consume options/,
    );
    expect(() =>
      assertRecurringOptions({ jobId: "j", intervalSeconds: 0 }),
    ).toThrow(/Invalid scheduleRecurring options/);
  });

  it("waits 2, 4, 8 seconds between the runs of a failing job", () => {
    expect([1, 2, 3].map((failedAttempts) => retryDelaySeconds({ failedAttempts }))).toEqual([2, 4, 8]);
  });
});

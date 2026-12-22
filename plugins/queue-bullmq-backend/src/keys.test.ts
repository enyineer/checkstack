import { describe, expect, test } from "bun:test";
import { QUEUE_MAX_PRIORITY } from "@checkstack/queue-api";
import {
  INBOX_JOB_NAME,
  deliveryJobId,
  fromBullPriority,
  groupQueueName,
  groupQueuePrefix,
  toBullPriority,
} from "./keys";

describe("priority mapping", () => {
  test("higher becomes lower, and never BullMQ's 0 (which runs first)", () => {
    expect(toBullPriority({ priority: QUEUE_MAX_PRIORITY })).toBe(1);
    expect(toBullPriority({ priority: 0 })).toBe(1001);
    expect(toBullPriority({ priority: undefined })).toBe(1001);
  });

  test("reads back what it wrote", () => {
    for (const priority of [0, 1, 500, QUEUE_MAX_PRIORITY]) {
      expect(
        fromBullPriority({
          bullPriority: toBullPriority({ priority }),
          jobName: INBOX_JOB_NAME,
        }),
      ).toBe(priority);
    }
  });

  test("an older release stored the caller's number, in any range", () => {
    const old = (bullPriority: number | undefined) =>
      fromBullPriority({ bullPriority, jobName: "emails" });
    expect([old(undefined), old(7), old(5000)]).toEqual([0, 7, 1000]);
  });
});

describe("names", () => {
  test("group queues have no colon and never collide", () => {
    const groups = ["a:b", "a%3Ab", "a.b", "a%b"];
    const names = groups.map((group) => groupQueueName({ group }));
    expect(new Set(names).size).toBe(groups.length);
    for (const name of names) expect(name).not.toContain(":");
  });

  test("group keys are below their queue's keys", () => {
    expect(groupQueuePrefix({ keyPrefix: "checkstack:", queueName: "q" })).toBe(
      "checkstack::q:group",
    );
  });

  test("a delivery id is valid for BullMQ whatever the inbox id was", () => {
    expect(deliveryJobId({ inboxJobId: "17" })).toBe("d-17");
    expect(deliveryJobId({ inboxJobId: "repeat:a:b:1" })).toBe(
      "d-repeat%3Aa%3Ab%3A1",
    );
  });
});

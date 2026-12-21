import { describe, expect, it } from "bun:test";
import { hasRetried, humanizeQueueName } from "./jobDisplay.logic";

describe("hasRetried", () => {
  it("is false for the first attempt", () => {
    expect(hasRetried(0)).toBe(false);
    expect(hasRetried(1)).toBe(false);
  });

  it("is true once a job has retried", () => {
    expect(hasRetried(2)).toBe(true);
    expect(hasRetried(5)).toBe(true);
  });
});

describe("humanizeQueueName", () => {
  it("turns a queue id into words", () => {
    expect(humanizeQueueName({ name: "oncall-page-step" })).toBe("Oncall page step");
    expect(humanizeQueueName({ name: undefined })).toBe("Unnamed queue");
  });
});

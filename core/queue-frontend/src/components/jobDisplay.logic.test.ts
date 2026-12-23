import { describe, expect, it } from "bun:test";
import {
  hasRetried,
  humanizeConsumerGroup,
  humanizeQueueName,
} from "./jobDisplay.logic";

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

describe("humanizeConsumerGroup", () => {
  it("names the plugin and what it does", () => {
    expect(humanizeConsumerGroup({ group: "healthcheck.system-cleanup" })).toBe(
      "Healthcheck: system cleanup",
    );
    expect(humanizeConsumerGroup({ group: "oncall-page-step-worker" })).toBe(
      "Oncall page step worker",
    );
    expect(humanizeConsumerGroup({ group: undefined })).toBe("Not assigned yet");
  });

  it("does not show the ids of a broadcast group", () => {
    const id = "0b5e5c0e-1111-2222-3333-444455556666";
    expect(
      humanizeConsumerGroup({
        group: `auth.auth.config-changed.broadcast.${id}.${id}`,
      }),
    ).toBe("Auth: one instance");
  });
});

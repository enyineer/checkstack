import { describe, expect, test } from "bun:test";
import type { ZodType } from "zod";
import { auditConfigBounds } from "@checkstack/backend-api";
import { JenkinsHealthCheckStrategy as StrategyJenkinsHealthCheckStrategy } from "./strategy";
import { BuildHistoryCollector as BuildHistoryBuildHistoryCollector } from "./collectors/build-history";
import { JobStatusCollector as JobStatusJobStatusCollector } from "./collectors/job-status";
import { NodeHealthCollector as NodeHealthNodeHealthCollector } from "./collectors/node-health";
import { QueueInfoCollector as QueueQueueInfoCollector } from "./collectors/queue-info";
import { ServerInfoCollector as ServerServerInfoCollector } from "./collectors/server-info";

/** Every strategy and collector config schema of this plugin, by role. */
const schemas: Record<string, ZodType> = {
  strategy: new StrategyJenkinsHealthCheckStrategy().config.schema,
  buildHistory: new BuildHistoryBuildHistoryCollector().config.schema,
  jobStatus: new JobStatusJobStatusCollector().config.schema,
  nodeHealth: new NodeHealthNodeHealthCollector().config.schema,
  queue: new QueueQueueInfoCollector().config.schema,
  server: new ServerServerInfoCollector().config.schema,
};

/** `patch` must be rejected on top of a `base` that is itself valid. */
function expectRejected({
  role,
  base,
  patch,
}: {
  role: string;
  base: Record<string, unknown>;
  patch: Record<string, unknown>;
}): void {
  const schema = schemas[role];
  if (!schema) throw new Error(`unknown role ${role}`);
  expect(schema.safeParse(base).success).toBe(true);
  expect(schema.safeParse({ ...base, ...patch }).success).toBe(false);
}

describe("Jenkins config bounds", () => {
  for (const [role, schema] of Object.entries(schemas)) {
    test(`${role}: every field is described and bounded`, () => {
      expect(auditConfigBounds({ schema })).toEqual([]);
    });
  }

  test("strategy: rejects a base URL longer than 2048 characters", () => {
    expectRejected({
      role: "strategy",
      base: { baseUrl: "https://j.example.com", username: "u", apiToken: "t" },
      patch: { baseUrl: "x".repeat(2049) },
    });
  });

  test("strategy: rejects a username above 255 characters", () => {
    expectRejected({
      role: "strategy",
      base: { baseUrl: "https://j.example.com", username: "u", apiToken: "t" },
      patch: { username: "x".repeat(256) },
    });
  });

  test("strategy: rejects an API token above 1024 characters", () => {
    expectRejected({
      role: "strategy",
      base: { baseUrl: "https://j.example.com", username: "u", apiToken: "t" },
      patch: { apiToken: "x".repeat(1025) },
    });
  });

  test("buildHistory: rejects a job path above 1024 characters", () => {
    expectRejected({
      role: "buildHistory",
      base: { jobName: "job" },
      patch: { jobName: "x".repeat(1025) },
    });
  });

  test("jobStatus: rejects a job path above 1024 characters", () => {
    expectRejected({
      role: "jobStatus",
      base: { jobName: "job" },
      patch: { jobName: "x".repeat(1025) },
    });
  });

  test("nodeHealth: rejects a node name above 255 characters", () => {
    expectRejected({
      role: "nodeHealth",
      base: {},
      patch: { nodeName: "x".repeat(256) },
    });
  });
});

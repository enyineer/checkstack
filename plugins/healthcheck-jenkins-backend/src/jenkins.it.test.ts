import { afterAll, beforeAll, expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import { describeItService, freePort, itServices, waitFor } from "@checkstack/test-utils-backend";
import {
  BuildHistoryCollector,
  JobStatusCollector,
  NodeHealthCollector,
  QueueInfoCollector,
  ServerInfoCollector,
} from "./collectors";
import { JenkinsHealthCheckStrategy } from "./strategy";

// Real Jenkins LTS (docker-compose-it.yml) driven through the REAL strategy
// (fetch with basic auth) and the REAL collectors.
//
// Contract decisions (healthcheck-collectors.md):
// - Everything Jenkins reports is a COMPLETED probe and an assertable metric:
//   offline nodes (>= 1 here), a FAILED build (lastBuildResult FAILURE), queue
//   depth, executor counts. None of these ever sets `error`.
// - A non-2xx HTTP answer (bad token -> 401, anonymous -> 403, unknown job ->
//   404) has no JSON body to read any metric from, so the transport client maps
//   it to `error` ("HTTP 401: ...") and every collector forwards it. This is
//   pinned as the CURRENT behaviour. An unreachable server sets `error` too.

const { url, user, apiToken, freestyleJob, offlineNode } = itServices.jenkins;
const FAILING_JOB = `it-failing-${process.pid}-${Date.now().toString(36)}`;
const authHeader = `Basic ${Buffer.from(`${user}:${apiToken}`).toString("base64")}`;

const baseConfig = { baseUrl: url, username: user, apiToken, timeout: 8000 };

async function withClient<T>({
  config = {},
  fn,
}: {
  config?: Record<string, unknown>;
  fn: (
    client: Awaited<ReturnType<JenkinsHealthCheckStrategy["createClient"]>>["client"],
  ) => Promise<T>;
}): Promise<T> {
  const connected = await new JenkinsHealthCheckStrategy().createClient({ config: {
    ...baseConfig,
    ...config,
  } });
  try {
    return await fn(connected.client);
  } finally {
    connected.close();
  }
}

function verdictOf({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

async function jenkins({ path, init }: { path: string; init?: RequestInit }) {
  return fetch(`${url}${path}`, {
    ...init,
    headers: { Authorization: authHeader, ...init?.headers },
  });
}

async function lastBuild({ job }: { job: string }) {
  const res = await jenkins({
    path: `/job/${job}/api/json?tree=lastBuild[number,result]`,
  });
  const body = (await res.json()) as { lastBuild: { number: number; result: string | null } | null };
  return body.lastBuild;
}

/** Trigger a build and wait until that build has FINISHED (result set). */
async function buildAndWait({ job }: { job: string }) {
  const before = (await lastBuild({ job }))?.number ?? 0;
  const res = await jenkins({ path: `/job/${job}/build`, init: { method: "POST" } });
  expect(res.status).toBe(201);
  return waitFor({
    check: async () => {
      const build = await lastBuild({ job });
      return build && build.number > before && build.result ? build : undefined;
    },
    timeoutMs: 50_000,
    intervalMs: 500,
    description: `a finished build of ${job}`,
  });
}

describeItService("jenkins", "jenkins strategy + collectors", () => {
  beforeAll(async () => {
    const config = `<project><builders><hudson.tasks.Shell><command>exit 1</command></hudson.tasks.Shell></builders></project>`;
    const res = await jenkins({
      path: `/createItem?name=${FAILING_JOB}`,
      init: { method: "POST", headers: { "Content-Type": "application/xml" }, body: config },
    });
    expect(res.status).toBe(200);
  });

  afterAll(async () => {
    await jenkins({ path: `/job/${FAILING_JOB}/doDelete`, init: { method: "POST" } });
  });

  it("server-info is reachable with the API token and exposes version, mode and executors", async () => {
    const out = await withClient({
      fn: (client) =>
        new ServerInfoCollector().execute({ config: {}, client, pluginId: "healthcheck-jenkins" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.jenkinsVersion).toMatch(/^\d+\.\d+/);
    expect(out.result.mode).toBe("NORMAL");
    expect(out.result.numExecutors).toBeGreaterThanOrEqual(1);
    expect(out.result.totalJobs).toBeGreaterThanOrEqual(1);
  });

  it("node-health: the offline agent is a METRIC (offlineNodes >= 1), not an error", async () => {
    const out = await withClient({
      fn: (client) =>
        new NodeHealthCollector().execute({ config: {}, client, pluginId: "healthcheck-jenkins" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.offlineNodes).toBeGreaterThanOrEqual(1);
    expect(out.result.onlineNodes).toBeGreaterThanOrEqual(1);
    expect(out.result.totalNodes).toBe(out.result.onlineNodes + out.result.offlineNodes);
    // The collector's default rule "offlineNodes equals 0" fails as an assertion, not a transport error.
    expect(
      verdictOf({
        rules: [{ field: "offlineNodes", operator: "equals", value: 0 }],
        result: out.result,
      }),
    ).not.toBe("healthy");
    expect(
      verdictOf({
        rules: [{ field: "offlineNodes", operator: "greaterThanOrEqual", value: 1 }],
        result: out.result,
      }),
    ).toBe("healthy");
  });

  it("node-health for the single offline node exposes nodeOffline true and its name", async () => {
    const out = await withClient({
      fn: (client) =>
        new NodeHealthCollector().execute({
          config: { nodeName: offlineNode },
          client,
          pluginId: "healthcheck-jenkins",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.nodeOffline).toBe(true);
    expect(out.result.nodeDisplayName).toBe(offlineNode);
    expect(out.result.offlineNodes).toBe(1);
  });

  it("job-status after a real build: SUCCESS result, build number and duration exposed", async () => {
    const build = await buildAndWait({ job: freestyleJob });
    expect(build.result).toBe("SUCCESS");
    const out = await withClient({
      fn: (client) =>
        new JobStatusCollector().execute({
          config: { jobName: freestyleJob, checkLastBuild: true },
          client,
          pluginId: "healthcheck-jenkins",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.jobName).toBe(freestyleJob);
    expect(out.result.buildable).toBe(true);
    expect(out.result.lastBuildNumber).toBeGreaterThanOrEqual(build.number);
    expect(out.result.lastBuildResult).toBe("SUCCESS");
    expect(out.result.lastBuildDurationMs).toBeGreaterThanOrEqual(0);
    expect(
      verdictOf({
        rules: [{ field: "lastBuildResult", operator: "equals", value: "SUCCESS" }],
        result: out.result,
      }),
    ).toBe("healthy");
  }, 60_000);

  it("job-status of a FAILED build is a COMPLETED probe: lastBuildResult FAILURE, no error", async () => {
    const build = await buildAndWait({ job: FAILING_JOB });
    expect(build.result).toBe("FAILURE");
    const out = await withClient({
      fn: (client) =>
        new JobStatusCollector().execute({
          config: { jobName: FAILING_JOB, checkLastBuild: true },
          client,
          pluginId: "healthcheck-jenkins",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.lastBuildResult).toBe("FAILURE");
    expect(
      verdictOf({
        rules: [{ field: "lastBuildResult", operator: "equals", value: "SUCCESS" }],
        result: out.result,
      }),
    ).not.toBe("healthy");
    expect(
      verdictOf({
        rules: [{ field: "lastBuildResult", operator: "equals", value: "FAILURE" }],
        result: out.result,
      }),
    ).toBe("healthy");
  }, 60_000);

  it("build-history counts the failed build as failureCount (metric), no error", async () => {
    const out = await withClient({
      fn: (client) =>
        new BuildHistoryCollector().execute({
          config: { jobName: FAILING_JOB, buildCount: 10 },
          client,
          pluginId: "healthcheck-jenkins",
        }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.totalBuilds).toBeGreaterThanOrEqual(1);
    expect(out.result.failureCount).toBeGreaterThanOrEqual(1);
    expect(out.result.successRate).toBe(0);
    expect(out.result.lastFailureBuildNumber).toBeGreaterThanOrEqual(1);
  });

  it("queue-info exposes queue depth as a metric", async () => {
    const out = await withClient({
      fn: (client) =>
        new QueueInfoCollector().execute({ config: {}, client, pluginId: "healthcheck-jenkins" }),
    });
    expect(out.error).toBeUndefined();
    expect(out.result.queueLength).toBeGreaterThanOrEqual(0);
    expect(out.result.stuckCount).toBe(0);
  });

  it("a bad API token: Jenkins answers 401, which the transport maps to error (pinned current behaviour)", async () => {
    const out = await withClient({
      config: { apiToken: "11bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
      fn: (client) =>
        new ServerInfoCollector().execute({ config: {}, client, pluginId: "healthcheck-jenkins" }),
    });
    expect(out.error).toMatch(/HTTP 401/);
  });

  it("a wrong username is rejected the same way (401)", async () => {
    const out = await withClient({
      config: { username: "nobody" },
      fn: (client) =>
        new ServerInfoCollector().execute({ config: {}, client, pluginId: "healthcheck-jenkins" }),
    });
    expect(out.error).toMatch(/HTTP 401/);
  });

  it("an unknown job (404) sets error from the transport", async () => {
    const out = await withClient({
      fn: (client) =>
        new JobStatusCollector().execute({
          config: { jobName: "it-no-such-job", checkLastBuild: true },
          client,
          pluginId: "healthcheck-jenkins",
        }),
    });
    expect(out.error).toMatch(/HTTP 404/);
  });

  it("an unreachable server sets error from the transport", async () => {
    const closedPort = await freePort();
    const started = Date.now();
    const out = await withClient({
      config: { baseUrl: `http://127.0.0.1:${closedPort}`, timeout: 2000 },
      fn: (client) =>
        new ServerInfoCollector().execute({ config: {}, client, pluginId: "healthcheck-jenkins" }),
    });
    expect(out.error).toBeDefined();
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("an invalid base URL rejects createClient (config error)", async () => {
    await expect(
      new JenkinsHealthCheckStrategy().createClient({ config: { ...baseConfig, baseUrl: "not a url" } }),
    ).rejects.toThrow(/baseUrl is invalid/);
  });
});

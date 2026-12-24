import { describe, expect, mock, test } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import type {
  CollectorDto,
  HealthCheckStrategyDto,
} from "@checkstack/healthcheck-common";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import {
  createHealthcheckProposeTool,
  draftTargetIssues,
  healthcheckProposeDetails,
} from "./healthcheck-propose";

/**
 * Critic regression: the confirm card for "Notifications worker health" showed
 * `strategyId`, a system UUID and `config: {}` while the summary said it calls
 * /healthz. The current HTTP strategy keeps the URL in the request collector,
 * and the strict validation migrates a draft as a v1 config, which DROPS a
 * `config.url`: the draft validated and the check probed nothing.
 */

/** The real (v3) HTTP strategy shape: no url in the strategy config. */
const httpStrategy: HealthCheckStrategyDto = {
  id: "healthcheck-http.http",
  displayName: "HTTP",
  category: "networking",
  categoryLabel: "Networking",
  connectionIsTheCheck: false,
  example: "a web address",
  categoryOrder: 0,
  configSchema: {
    type: "object",
    properties: {
      timeout: { type: "number", title: "Timeout" },
      authType: { type: "string" },
    },
  },
  templates: [
    {
      id: "website",
      label: "Website or API",
      collectors: [{ collectorId: "healthcheck-http.request" }],
    },
  ],
};

const requestCollector: CollectorDto = {
  id: "healthcheck-http.request",
  displayName: "HTTP request",
  configSchema: {
    type: "object",
    properties: {
      url: { type: "string", title: "URL" },
      method: {
        type: "string",
        title: "Method",
        "x-enum-labels": { GET: "GET" },
      },
    },
  },
  resultSchema: {},
  allowMultiple: true,
  result: { assertable: [], defaults: [] },
} as unknown as CollectorDto;

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["healthcheck.healthcheck.manage"],
};

function rpcClient() {
  return stubRpcClient({
    forPlugin: () => ({
      validateConfiguration: mock(() => Promise.resolve({ valid: true, errors: [] })),
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([requestCollector])),
      getSystem: mock(() =>
        Promise.resolve({ id: "0b1c2d3e", name: "Notifications worker" }),
      ),
    }),
  });
}

describe("draftTargetIssues", () => {
  test("a moved field in the strategy config is rejected, naming where it goes", () => {
    const issues = draftTargetIssues({
      input: { config: { url: "https://notify.example.test/healthz" }, collectors: [] },
      strategy: httpStrategy,
      collectors: [requestCollector],
    });
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "config.url",
      "collectors",
    ]);
    expect(issues[0]?.message).toContain("healthcheck-http.request");
  });

  test("an HTTP draft without a request collector probes nothing", () => {
    const issues = draftTargetIssues({
      input: { config: {}, collectors: [] },
      strategy: httpStrategy,
      collectors: [requestCollector],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toEqual(["collectors"]);
  });

  test("an unknown collector setting is rejected", () => {
    const issues = draftTargetIssues({
      input: {
        config: {},
        collectors: [
          { id: "c1", collectorId: "healthcheck-http.request", config: { url: "https://x.test", target: "y" } },
        ],
      },
      strategy: httpStrategy,
      collectors: [requestCollector],
    });
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "collectors.0.config.target",
    ]);
  });

  test("a correct draft has no issues", () => {
    expect(
      draftTargetIssues({
        input: {
          config: {},
          collectors: [
            { id: "c1", collectorId: "healthcheck-http.request", config: { url: "https://x.test/healthz" } },
          ],
        },
        strategy: httpStrategy,
        collectors: [requestCollector],
      }),
    ).toEqual([]);
  });

  test("a strategy whose templates start without a collector may have none", () => {
    expect(
      draftTargetIssues({
        input: { config: {}, collectors: [] },
        strategy: {
          ...httpStrategy,
          templates: [{ id: "port", label: "Port", collectors: [] }],
        },
        collectors: [],
      }),
    ).toEqual([]);
  });
});

describe("healthcheck.propose confirm card details", () => {
  const draft = {
    name: "Notifications worker health",
    strategyId: "healthcheck-http.http",
    config: {},
    intervalSeconds: 60,
    collectors: [
      {
        id: "c1",
        collectorId: "healthcheck-http.request",
        config: { url: "https://notify.example.test/healthz", method: "GET" },
      },
    ],
    assignToSystemId: "0b1c2d3e",
  };

  test("dryRun rejects the draft that only had the URL in the strategy config", async () => {
    const tool = createHealthcheckProposeTool();
    await expect(
      tool.dryRun!({
        input: { ...draft, config: { url: "https://notify.example.test/healthz" }, collectors: [] },
        principal,
        rpcClient: rpcClient(),
      }),
    ).rejects.toThrow(/config\.url/);
  });

  test("the card shows names and the real URL, never ids or an empty config", async () => {
    const tool = createHealthcheckProposeTool();
    const preview = await tool.dryRun!({ input: draft, principal, rpcClient: rpcClient() });
    const rows = Object.fromEntries(
      (preview.details ?? []).map((row) => [row.label, row.value]),
    );
    expect(rows["Type"]).toBe("HTTP");
    expect(rows["HTTP request > URL"]).toBe("https://notify.example.test/healthz");
    expect(rows["Assigned to"]).toBe("Notifications worker");
    const text = JSON.stringify(preview.details);
    expect(text).not.toContain("0b1c2d3e");
    expect(text).not.toContain("healthcheck-http.http");
  });

  test("healthcheckProposeDetails says an unassigned check will not run", () => {
    const rows = healthcheckProposeDetails({
      input: { ...draft, assignToSystemId: undefined },
      strategy: httpStrategy,
      collectors: [requestCollector],
      draftLines: [],
    });
    expect(rows.find((row) => row.label === "Assigned to")?.value).toContain(
      "will not run",
    );
  });
});

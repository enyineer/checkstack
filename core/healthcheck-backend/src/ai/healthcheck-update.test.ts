import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import { createHealthcheckUpdateTool } from "./healthcheck-update";
import { stubRpcClient } from "@checkstack/test-utils-backend";

const principal: AuthUser = {
  type: "user",
  id: "u1",
  accessRules: ["healthcheck.healthcheck.manage"],
};

const httpStrategy = {
  id: "healthcheck-http.http",
  displayName: "HTTP",
  description: "HTTP probe",
  category: "network",
  configSchema: { type: "object", properties: { url: { type: "string" } } },
};

const existing = {
  id: "hc1",
  name: "google-com-http",
  strategyId: "healthcheck-http.http",
  config: { url: "https://google.com" },
  intervalSeconds: 60,
  collectors: [],
  paused: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function fakeRpcClient(overrides: Record<string, ReturnType<typeof mock>>): {
  rpcClient: RpcClient;
  fns: Record<string, ReturnType<typeof mock>>;
} {
  const fns = {
    getConfiguration: mock(() => Promise.resolve(existing)),
    validateConfiguration: mock(() =>
      Promise.resolve({ valid: true, errors: [] }),
    ),
    getStrategies: mock(() => Promise.resolve([httpStrategy])),
    getCollectors: mock(() => Promise.resolve([])),
    updateConfiguration: mock(() =>
      Promise.resolve({ ...existing, intervalSeconds: 30 }),
    ),
    ...overrides,
  };
  return {
    rpcClient: stubRpcClient({ forPlugin: () => fns }),
    fns,
  };
}

describe("healthcheck.update tool", () => {
  test("declares mutate effect + the manage rule", () => {
    const tool = createHealthcheckUpdateTool();
    expect(tool.id).toBe("healthcheck.update");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual(["healthcheck.healthcheck.manage"]);
  });

  test("dryRun merges the partial body and deep-validates, NEVER updating", async () => {
    const { rpcClient, fns } = fakeRpcClient({});
    const tool = createHealthcheckUpdateTool();
    const preview = await tool.dryRun!({
      input: { id: "hc1", body: { intervalSeconds: 30 } },
      principal,
      rpcClient,
    });
    expect(fns.validateConfiguration).toHaveBeenCalledTimes(1);
    expect(fns.updateConfiguration).not.toHaveBeenCalled();
    expect(preview.summary).toContain("google-com-http");
    expect(preview.summary).toContain("every 30 seconds");
    expect(preview.payload).toEqual({ id: "hc1", body: { intervalSeconds: 30 } });
    // The before -> after diff captures exactly what changes.
    expect(preview.diff).toEqual([
      { path: "intervalSeconds", label: "Runs every", before: 60, after: 30 },
    ]);
  });

  test("a check item's setting is named after its own form", async () => {
    const collector = {
      id: "healthcheck-http.request",
      displayName: "HTTP request",
      configSchema: {
        type: "object",
        properties: { url: { type: "string", title: "Address" } },
      },
      result: { assertable: [], defaults: [] },
    };
    const item = (url: string) => [
      { id: "c1", collectorId: collector.id, config: { url } },
    ];
    const { rpcClient } = fakeRpcClient({
      getConfiguration: mock(() => Promise.resolve({ ...existing, collectors: item("https://a") })),
      getCollectors: mock(() => Promise.resolve([collector])),
    });
    const preview = await createHealthcheckUpdateTool().dryRun!({
      input: { id: "hc1", body: { collectors: item("https://b") } },
      principal,
      rpcClient,
    });
    expect(preview.diff).toMatchObject([
      { label: "HTTP request > Address", before: "https://a", after: "https://b" },
    ]);
  });

  test("dryRun throws when the id is unknown", async () => {
    const { rpcClient } = fakeRpcClient({
      getConfiguration: mock(() => Promise.resolve(undefined)),
    });
    const tool = createHealthcheckUpdateTool();
    await expect(
      tool.dryRun!({ input: { id: "nope", body: {} }, principal, rpcClient }),
    ).rejects.toThrow(/No health check found/);
  });

  test("dryRun surfaces a deep validation error from the merged config", async () => {
    const { rpcClient } = fakeRpcClient({
      validateConfiguration: mock(() =>
        Promise.resolve({
          valid: false,
          errors: [{ path: ["config", "url"], message: "Expected string" }],
        }),
      ),
    });
    const tool = createHealthcheckUpdateTool();
    await expect(
      tool.dryRun!({
        input: { id: "hc1", body: { config: { url: 1 } } },
        principal,
        rpcClient,
      }),
    ).rejects.toThrow(/invalid/i);
  });

  test("execute (apply) updates via updateConfiguration", async () => {
    const { rpcClient, fns } = fakeRpcClient({});
    const tool = createHealthcheckUpdateTool();
    const result = await tool.execute({
      input: { id: "hc1", body: { intervalSeconds: 30 } },
      principal,
      rpcClient,
    });
    expect(fns.updateConfiguration).toHaveBeenCalledWith({
      id: "hc1",
      body: { intervalSeconds: 30 },
    });
    expect(result.configuration.id).toBe("hc1");
  });
});

describe("healthcheck.update defaults and rule changes", () => {
  const requestCollector = {
    id: "healthcheck-http.request",
    displayName: "HTTP request",
    description: "HTTP request",
    configSchema: { type: "object", properties: {} },
    resultSchema: {},
    allowMultiple: false,
    result: {
      assertable: [{ field: "statusCode", label: "Status code", kind: "number" }],
      defaults: [],
    },
  };
  const withRule = (value: number) => [
    {
      id: "c1",
      collectorId: "healthcheck-http.request",
      config: {},
      assertions: [{ field: "statusCode", operator: "equals" as const, value }],
    },
  ];

  test("the diff shows an assignmentDefaults change and the summary says who follows it", async () => {
    const { rpcClient } = fakeRpcClient({
      getConfiguration: mock(() =>
        Promise.resolve({ ...existing, assignmentDefaults: { recoverySeconds: 300 } }),
      ),
    });
    const preview = await createHealthcheckUpdateTool().dryRun!({
      input: { id: "hc1", body: { assignmentDefaults: { recoverySeconds: 600 } } },
      principal,
      rpcClient,
    });
    expect(preview.diff).toEqual([
      { path: "assignmentDefaults.recoverySeconds", before: 300, after: 600 },
    ]);
    expect(preview.summary).toContain("follow the check's defaults");
  });

  test("a rule change is described in plain sentences, before and after", async () => {
    const { rpcClient } = fakeRpcClient({
      getConfiguration: mock(() => Promise.resolve({ ...existing, collectors: withRule(200) })),
      getCollectors: mock(() => Promise.resolve([requestCollector])),
    });
    const preview = await createHealthcheckUpdateTool().dryRun!({
      input: { id: "hc1", body: { collectors: withRule(204) } },
      principal,
      rpcClient,
    });
    const rules = preview.diff?.find((entry) => entry.path === "rules (HTTP request)");
    expect(String(rules?.before)).toContain("200");
    expect(String(rules?.after)).toContain("204");
    expect(String(rules?.after)).toContain("Status code");
    // The summary is the editor's review summary of the merged draft.
    expect(preview.summary).toContain("a run is Unhealthy unless");
  });

  test("unchanged rules add no rule line", async () => {
    const { rpcClient } = fakeRpcClient({
      getConfiguration: mock(() => Promise.resolve({ ...existing, collectors: withRule(200) })),
      getCollectors: mock(() => Promise.resolve([requestCollector])),
    });
    const preview = await createHealthcheckUpdateTool().dryRun!({
      input: { id: "hc1", body: { collectors: withRule(200), intervalSeconds: 30 } },
      principal,
      rpcClient,
    });
    expect(preview.diff?.some((entry) => entry.path.startsWith("rules"))).toBe(false);
  });
});

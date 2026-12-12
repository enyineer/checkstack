import { describe, expect, test, mock } from "bun:test";
import type { AuthUser, RpcClient } from "@checkstack/backend-api";
import {
  createHealthcheckProposeTool,
  extractCollectorScriptSource,
} from "./healthcheck-propose";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";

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
  configSchema: {
    type: "object",
    properties: { url: { type: "string" }, method: { type: "string" } },
    required: ["url"],
  },
};

const scriptCollector = {
  id: "script.inline",
  displayName: "Inline script",
  description: "Inline TS collector",
  configSchema: {
    type: "object",
    properties: { script: { type: "string" } },
    required: ["script"],
  },
  resultSchema: {},
  allowMultiple: true,
  result: { assertable: [], defaults: [] },
};

/** Default fake `validateConfiguration` that reports the draft as valid. */
const okValidate = () => mock(() => Promise.resolve({ valid: true, errors: [] }));

function fakeRpcClient({
  getStrategies,
  getCollectors,
  createConfiguration,
  createAndAssign,
  validateConfiguration,
}: {
  getStrategies: ReturnType<typeof mock>;
  getCollectors: ReturnType<typeof mock>;
  createConfiguration: ReturnType<typeof mock>;
  createAndAssign?: ReturnType<typeof mock>;
  validateConfiguration?: ReturnType<typeof mock>;
}): RpcClient {
  return stubRpcClient({
    forPlugin: () => ({
      getStrategies,
      getCollectors,
      createConfiguration,
      createAndAssign: createAndAssign ?? mock(() => Promise.resolve({})),
      validateConfiguration: validateConfiguration ?? okValidate(),
    }),
  });
}

const validInput = {
  name: "Probe foo status",
  strategyId: "healthcheck-http.http",
  config: { url: "https://foo.bar/status" },
  intervalSeconds: 60,
};

describe("extractCollectorScriptSource", () => {
  test("reads script or source string", () => {
    expect(extractCollectorScriptSource({ script: "code" })).toBe("code");
    expect(extractCollectorScriptSource({ source: "code2" })).toBe("code2");
    expect(extractCollectorScriptSource({ other: 1 })).toBeUndefined();
  });
});

describe("healthcheck.propose composite tool", () => {
  test("declares mutate effect + a SINGLE healthcheck manage rule", () => {
    const tool = createHealthcheckProposeTool();
    expect(tool.name).toBe("healthcheck.propose");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual([
      "healthcheck.healthcheck.manage",
    ]);
    // A single rule keeps the framework's AND-gate correct.
    expect(tool.requiredAccessRules).toHaveLength(1);
    expect(typeof tool.dryRun).toBe("function");
  });

  test("dryRun deep-validates via validateConfiguration and NEVER creates", async () => {
    const validateConfiguration = okValidate();
    const getStrategies = mock(() => Promise.resolve([httpStrategy]));
    const getCollectors = mock(() => Promise.resolve([]));
    const createConfiguration = mock(() => Promise.resolve({}));
    const rpcClient = fakeRpcClient({
      getStrategies,
      getCollectors,
      createConfiguration,
      validateConfiguration,
    });
    const tool = createHealthcheckProposeTool();

    const preview = await tool.dryRun!({
      input: validInput,
      principal,
      rpcClient,
    });

    // Deep validation runs against the live registry path, not a hand-rolled
    // presence check.
    expect(validateConfiguration).toHaveBeenCalledTimes(1);
    // The AI never silently creates a health check: create is NOT called at propose.
    expect(createConfiguration).not.toHaveBeenCalled();
    expect(preview.summary).toContain("Probe foo status");
    expect(preview.summary).toContain("HTTP");
    expect(preview.summary).toContain("60s");
    const payload = preview.payload as { name: string; yaml: string };
    expect(payload.name).toBe("Probe foo status");
    expect(payload.yaml).toContain("strategyId:");
  });

  test("dryRun describes a script collector on the confirm card", async () => {
    const getStrategies = mock(() => Promise.resolve([httpStrategy]));
    const getCollectors = mock(() => Promise.resolve([scriptCollector]));
    const rpcClient = fakeRpcClient({
      getStrategies,
      getCollectors,
      createConfiguration: mock(),
    });
    const tool = createHealthcheckProposeTool();

    const preview = await tool.dryRun!({
      input: {
        ...validInput,
        collectors: [
          {
            id: "c1",
            collectorId: "script.inline",
            config: { script: "export default defineHealthCheck(() => ({}))" },
          },
        ],
      },
      principal,
      rpcClient,
    });

    expect(getCollectors).toHaveBeenCalledTimes(1);
    expect(preview.summary).toContain("script collector");
    expect(preview.summary).toContain("1 collector");
  });

  test("dryRun surfaces an unknown-strategy error from validateConfiguration", async () => {
    const validateConfiguration = mock(() =>
      Promise.resolve({
        valid: false,
        errors: [
          {
            path: ["strategyId"],
            message: 'Unknown health-check strategy "nope.nope".',
          },
        ],
      }),
    );
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([])),
      createConfiguration: mock(),
      validateConfiguration,
    });
    const tool = createHealthcheckProposeTool();

    await expect(
      tool.dryRun!({
        input: { ...validInput, strategyId: "nope.nope" },
        principal,
        rpcClient,
      }),
    ).rejects.toThrow(/invalid/i);
  });

  // The deep-vs-lightweight proof at the propose layer: `url` IS present
  // (the old presence check would pass), but it holds the WRONG TYPE. The deep
  // validateConfiguration path rejects it, so dryRun surfaces the error.
  test("dryRun surfaces a deep type error the old presence check would miss", async () => {
    const validateConfiguration = mock(() =>
      Promise.resolve({
        valid: false,
        errors: [{ path: ["config", "url"], message: "Expected string" }],
      }),
    );
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([])),
      createConfiguration: mock(),
      validateConfiguration,
    });
    const tool = createHealthcheckProposeTool();

    await expect(
      tool.dryRun!({
        // `url` present but a number, not a string.
        input: { ...validInput, config: { url: 12345 } },
        principal,
        rpcClient,
      }),
    ).rejects.toThrow(/invalid/i);
    expect(validateConfiguration).toHaveBeenCalledTimes(1);
  });

  test("dryRun surfaces an unknown-collector error from validateConfiguration", async () => {
    const validateConfiguration = mock(() =>
      Promise.resolve({
        valid: false,
        errors: [
          {
            path: ["collectors", 0, "collectorId"],
            message: 'Unknown collector "does.not-exist".',
          },
        ],
      }),
    );
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([scriptCollector])),
      createConfiguration: mock(),
      validateConfiguration,
    });
    const tool = createHealthcheckProposeTool();

    await expect(
      tool.dryRun!({
        input: {
          ...validInput,
          collectors: [
            { id: "c1", collectorId: "does.not-exist", config: {} },
          ],
        },
        principal,
        rpcClient,
      }),
    ).rejects.toThrow(/invalid/i);
  });

  test("dryRun rejects a rule field the collector does not declare assertable, allowing JSONPath below a JSON field", async () => {
    const requestCollector = {
      id: "healthcheck-http.request",
      displayName: "HTTP request",
      description: "Request",
      configSchema: { type: "object", properties: {} },
      resultSchema: {
        type: "object",
        properties: {
          statusCode: { type: "number" },
          body: { type: "string", "x-jsonpath": true },
        },
      },
      allowMultiple: false,
      result: {
        assertable: [
          { field: "statusCode", label: "Status code", kind: "number" },
          { field: "body", label: "Response body", kind: "json" },
        ],
        defaults: [],
      },
    };
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([requestCollector])),
      createConfiguration: mock(),
    });
    const tool = createHealthcheckProposeTool();
    const draft = (assertions: NonNullable<CollectorConfigEntry["assertions"]>) => ({
      input: {
        ...validInput,
        collectors: [
          { id: "c1", collectorId: "healthcheck-http.request", config: {}, assertions },
        ],
      },
      principal,
      rpcClient,
    });

    await expect(
      tool.dryRun!(
        draft([
          { field: "statusCode", operator: "equals", value: 200 },
          { field: "body.$", jsonPath: "$.items[0].state", operator: "equals", value: "ok" },
        ]),
      ),
    ).resolves.toBeDefined();
    await expect(
      tool.dryRun!(draft([{ field: "status", operator: "equals", value: 200 }])),
    ).rejects.toThrow(/collectors\.0\.assertions\.0\.field.*Use one of: statusCode, body/s);
    await expect(
      tool.dryRun!(
        draft([{ field: "statusCode.$", jsonPath: "$.x", operator: "exists" }]),
      ),
    ).rejects.toThrow(/collectors\.0\.assertions\.0\.jsonPath.*is not JSON/s);
  });

  test("execute (apply) creates the configuration via createConfiguration", async () => {
    const created = {
      id: "hc1",
      name: "Probe foo status",
      strategyId: "healthcheck-http.http",
      config: { url: "https://foo.bar/status" },
      intervalSeconds: 60,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const createConfiguration = mock(() => Promise.resolve(created));
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([])),
      createConfiguration,
    });
    const tool = createHealthcheckProposeTool();

    const result = await tool.execute({ input: validInput, principal, rpcClient });
    expect(createConfiguration).toHaveBeenCalledTimes(1);
    expect(result.configuration.id).toBe("hc1");
  });

  test("description steers the model to HTTP, not script", () => {
    const tool = createHealthcheckProposeTool();
    // The model picked a script for a plain URL; the description must now make
    // HTTP the default and call out the assign-in-one-step flow.
    expect(tool.description).toContain("Prefer the HTTP strategy");
    expect(tool.description).toContain("healthcheck-http.request");
    expect(tool.description).toContain("assignToSystemId");
  });

  test("dryRun without a target system warns the check will not run yet", async () => {
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([])),
      createConfiguration: mock(),
    });
    const tool = createHealthcheckProposeTool();

    const preview = await tool.dryRun!({ input: validInput, principal, rpcClient });
    expect(preview.summary).toContain("not assigned");
  });

  test("dryRun with a target system says it will assign + start the check", async () => {
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([])),
      createConfiguration: mock(),
    });
    const tool = createHealthcheckProposeTool();

    const preview = await tool.dryRun!({
      input: { ...validInput, assignToSystemId: "sys1" },
      principal,
      rpcClient,
    });
    expect(preview.summary).toMatch(/assign/i);
    expect(preview.summary).not.toContain("not assigned");
  });

  test("execute (apply) with assignToSystemId atomically creates AND assigns", async () => {
    const created = {
      id: "hc2",
      name: "Probe foo status",
      strategyId: "healthcheck-http.http",
      config: { url: "https://foo.bar/status" },
      intervalSeconds: 60,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    let captured: {
      systemId?: string;
      configuration?: { name?: string; strategyId?: string };
    } = {};
    const createAndAssign = mock(
      (arg: {
        systemId: string;
        configuration: { name: string; strategyId: string };
      }) => {
        captured = arg;
        return Promise.resolve(created);
      },
    );
    const createConfiguration = mock(() => Promise.resolve(created));
    const rpcClient = fakeRpcClient({
      getStrategies: mock(() => Promise.resolve([httpStrategy])),
      getCollectors: mock(() => Promise.resolve([])),
      createConfiguration,
      createAndAssign,
    });
    const tool = createHealthcheckProposeTool();

    const result = await tool.execute({
      input: { ...validInput, assignToSystemId: "sys1" },
      principal,
      rpcClient,
    });

    // The atomic create+assign path is used; the create-only path is NOT.
    expect(createAndAssign).toHaveBeenCalledTimes(1);
    expect(createConfiguration).not.toHaveBeenCalled();
    expect(captured.systemId).toBe("sys1");
    expect(captured.configuration?.name).toBe("Probe foo status");
    expect(captured.configuration?.strategyId).toBe("healthcheck-http.http");
    expect(result.configuration.id).toBe("hc2");
  });

  describe("per-assignment stateThresholds + notificationPolicy", () => {
    const customThresholds = {
      mode: "consecutive" as const,
      degraded: { minFailureCount: 3 },
      unhealthy: { minFailureCount: 4 },
    };

    function okClient({
      createAndAssign,
      validateConfiguration,
    }: {
      createAndAssign?: ReturnType<typeof mock>;
      validateConfiguration?: ReturnType<typeof mock>;
    } = {}) {
      return fakeRpcClient({
        getStrategies: mock(() => Promise.resolve([httpStrategy])),
        getCollectors: mock(() => Promise.resolve([])),
        createConfiguration: mock(),
        createAndAssign,
        validateConfiguration,
      });
    }

    test("the input schema accepts thresholds + policy next to assignToSystemId", () => {
      const tool = createHealthcheckProposeTool();
      const parsed = tool.input.safeParse({
        ...validInput,
        assignToSystemId: "sys1",
        stateThresholds: customThresholds,
        notificationPolicy: { suppressDeEscalations: true },
      });
      expect(parsed.success).toBe(true);
    });

    test("dryRun shows the thresholds and policy on the confirm card", async () => {
      const tool = createHealthcheckProposeTool();
      const preview = await tool.dryRun!({
        input: {
          ...validInput,
          assignToSystemId: "sys1",
          stateThresholds: customThresholds,
          notificationPolicy: { suppressDeEscalations: true },
        },
        principal,
        rpcClient: okClient(),
      });
      expect(preview.summary).toContain("degraded after 3 failure(s)");
      expect(preview.summary).toContain("unhealthy after 4");
      expect(preview.summary).toContain("de-escalations");
      const payload = preview.payload as { yaml: string };
      expect(payload.yaml).toContain("assignment:");
      expect(payload.yaml).toContain("stateThresholds:");
      expect(payload.yaml).toContain("suppressDeEscalations: true");
    });

    test("execute (apply) passes the thresholds + policy to the new assignment", async () => {
      let captured: Record<string, unknown> = {};
      const createAndAssign = mock((arg: Record<string, unknown>) => {
        captured = arg;
        return Promise.resolve({ id: "hc3" });
      });
      const tool = createHealthcheckProposeTool();
      await tool.execute({
        input: {
          ...validInput,
          assignToSystemId: "sys1",
          stateThresholds: customThresholds,
          notificationPolicy: { suppressDeEscalations: true },
        },
        principal,
        rpcClient: okClient({ createAndAssign }),
      });
      expect(createAndAssign).toHaveBeenCalledTimes(1);
      expect(captured.systemId).toBe("sys1");
      expect(captured.stateThresholds).toEqual(customThresholds);
      expect(captured.notificationPolicy).toEqual({
        suppressDeEscalations: true,
      });
    });

    test("dryRun rejects unreachable thresholds with every issue, path and fix", async () => {
      const tool = createHealthcheckProposeTool();
      const run = tool.dryRun!({
        input: {
          ...validInput,
          assignToSystemId: "sys1",
          stateThresholds: {
            mode: "window",
            windowSize: 5,
            degraded: { minFailureCount: 8 },
            unhealthy: { minFailureCount: 6 },
          },
        },
        principal,
        rpcClient: okClient(),
      });
      await expect(run).rejects.toThrow(
        /stateThresholds\.degraded\.minFailureCount: .*above unhealthy/,
      );
      await expect(run).rejects.toThrow(
        /stateThresholds\.unhealthy\.minFailureCount: .*above windowSize .*Fix:/,
      );
    });

    test("dryRun rejects a malformed thresholds shape with its path", async () => {
      const tool = createHealthcheckProposeTool();
      const run = tool.dryRun!({
        input: {
          ...validInput,
          assignToSystemId: "sys1",
          stateThresholds: {
            mode: "consecutive",
            degraded: { minFailureCount: 0 },
            unhealthy: { minFailureCount: 5 },
          },
        },
        principal,
        rpcClient: okClient(),
      });
      await expect(run).rejects.toThrow(
        /stateThresholds\.degraded\.minFailureCount: .*Fix:/,
      );
    });

    test("dryRun rejects a malformed notification policy with its path", async () => {
      const tool = createHealthcheckProposeTool();
      const run = tool.dryRun!({
        input: {
          ...validInput,
          assignToSystemId: "sys1",
          notificationPolicy: { suppressDeEscalations: "sometimes" as unknown as boolean },
        },
        principal,
        rpcClient: okClient(),
      });
      await expect(run).rejects.toThrow(/notificationPolicy\.suppressDeEscalations: /);
    });

    test("dryRun rejects thresholds or policy without assignToSystemId", async () => {
      const createAndAssign = mock();
      const tool = createHealthcheckProposeTool();
      const run = tool.dryRun!({
        input: {
          ...validInput,
          stateThresholds: customThresholds,
          notificationPolicy: { suppressDeEscalations: true },
        },
        principal,
        rpcClient: okClient({ createAndAssign }),
      });
      await expect(run).rejects.toThrow(
        /stateThresholds: .*assignToSystemId is not set/,
      );
      await expect(run).rejects.toThrow(
        /notificationPolicy: .*assignToSystemId is not set/,
      );
      expect(createAndAssign).not.toHaveBeenCalled();
    });

    test("assignment issues are reported together with configuration issues", async () => {
      const validateConfiguration = mock(() =>
        Promise.resolve({
          valid: false,
          errors: [{ path: ["config", "url"], message: "Required" }],
        }),
      );
      const tool = createHealthcheckProposeTool();
      const run = tool.dryRun!({
        input: { ...validInput, stateThresholds: customThresholds },
        principal,
        rpcClient: okClient({ validateConfiguration }),
      });
      await expect(run).rejects.toThrow(/config\.url: Required/);
      await expect(run).rejects.toThrow(/stateThresholds: /);
    });
  });

  describe("per-assignment recoverySeconds", () => {
    function okClient({ createAndAssign }: { createAndAssign?: ReturnType<typeof mock> } = {}) {
      return fakeRpcClient({
        getStrategies: mock(() => Promise.resolve([httpStrategy])),
        getCollectors: mock(() => Promise.resolve([])),
        createConfiguration: mock(),
        createAndAssign,
      });
    }

    test("dryRun shows a custom recovery time on the confirm card", async () => {
      const tool = createHealthcheckProposeTool();
      const preview = await tool.dryRun!({
        input: { ...validInput, assignToSystemId: "sys1", recoverySeconds: 600 },
        principal,
        rpcClient: okClient(),
      });
      expect(preview.summary).toContain("Recovery time: 10 minute(s)");
      expect((preview.payload as { yaml: string }).yaml).toContain("recoverySeconds: 600");
    });

    test("dryRun shows Automatic when the recovery time is null", async () => {
      const tool = createHealthcheckProposeTool();
      const preview = await tool.dryRun!({
        input: { ...validInput, assignToSystemId: "sys1", recoverySeconds: null },
        principal,
        rpcClient: okClient(),
      });
      expect(preview.summary).toContain("Recovery time: Automatic");
    });

    test("execute passes the recovery time to the new assignment", async () => {
      let captured: Record<string, unknown> = {};
      const createAndAssign = mock((arg: Record<string, unknown>) => {
        captured = arg;
        return Promise.resolve({ id: "hc4" });
      });
      const tool = createHealthcheckProposeTool();
      await tool.execute({
        input: { ...validInput, assignToSystemId: "sys1", recoverySeconds: 900 },
        principal,
        rpcClient: okClient({ createAndAssign }),
      });
      expect(captured.recoverySeconds).toBe(900);
    });

    test("dryRun rejects an out-of-range recovery time with a fix", async () => {
      const tool = createHealthcheckProposeTool();
      const run = tool.dryRun!({
        input: { ...validInput, assignToSystemId: "sys1", recoverySeconds: 30 },
        principal,
        rpcClient: okClient(),
      });
      await expect(run).rejects.toThrow(/recoverySeconds: .*Fix: .*60 \(1 minute\) to 86400/);
    });

    test("dryRun rejects a recovery time without assignToSystemId", async () => {
      const tool = createHealthcheckProposeTool();
      const run = tool.dryRun!({
        input: { ...validInput, recoverySeconds: 600 },
        principal,
        rpcClient: okClient(),
      });
      await expect(run).rejects.toThrow(/recoverySeconds: .*assignToSystemId is not set/);
    });
  });
});

describe("healthcheck.propose check-level assignment defaults", () => {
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
  const defaults = {
    stateThresholds: {
      mode: "consecutive" as const,
      degraded: { minFailureCount: 3 },
      unhealthy: { minFailureCount: 6 },
    },
    recoverySeconds: 300,
  };

  function client({
    validateConfiguration = mock(() => Promise.resolve({ valid: true, errors: [] })),
    createConfiguration = mock(() => Promise.resolve({ id: "hc1" })),
    getSystem = mock(() => Promise.resolve({ id: "sys1", name: "Payments API" })),
  }: {
    validateConfiguration?: ReturnType<typeof mock>;
    createConfiguration?: ReturnType<typeof mock>;
    getSystem?: ReturnType<typeof mock>;
  } = {}): RpcClient {
    return stubRpcClient({
      forPlugin: () => ({
        getStrategies: mock(() => Promise.resolve([httpStrategy])),
        getCollectors: mock(() => Promise.resolve([requestCollector])),
        createConfiguration,
        createAndAssign: mock(() => Promise.resolve({ id: "hc1" })),
        validateConfiguration,
        getSystem,
      }),
    });
  }

  const draft = {
    ...validInput,
    collectors: [
      {
        id: "c1",
        collectorId: "healthcheck-http.request",
        config: {},
        assertions: [{ field: "statusCode", operator: "equals" as const, value: 200 }],
      },
    ],
    assignmentDefaults: defaults,
  };

  test("the input schema accepts assignmentDefaults", () => {
    expect(createHealthcheckProposeTool().input.safeParse(draft).success).toBe(true);
  });

  test("dryRun validates the defaults and summarises the draft in plain sentences", async () => {
    const validateConfiguration = mock(() => Promise.resolve({ valid: true, errors: [] }));
    const preview = await createHealthcheckProposeTool().dryRun!({
      input: { ...draft, assignToSystemId: "sys1" },
      principal,
      rpcClient: client({ validateConfiguration }),
    });
    expect(validateConfiguration).toHaveBeenCalledWith(
      expect.objectContaining({ assignmentDefaults: defaults }),
    );
    // describeHealthCheckDraft lines: the system name, the rule, the thresholds.
    expect(preview.summary).toContain("It runs on Payments API");
    expect(preview.summary).toContain("Status code");
    expect(preview.summary).toContain("Degraded after 3 failed runs in a row");
    expect((preview.payload as { yaml: string }).yaml).toContain("assignmentDefaults:");
  });

  test("dryRun without a system keeps the unassigned guidance", async () => {
    const preview = await createHealthcheckProposeTool().dryRun!({
      input: draft,
      principal,
      rpcClient: client(),
    });
    expect(preview.summary).toContain("It is not assigned to a system");
    expect(preview.summary).toContain("assignToSystemId");
  });

  test("dryRun falls back to the system id when the catalog cannot resolve it", async () => {
    const preview = await createHealthcheckProposeTool().dryRun!({
      input: { ...draft, assignToSystemId: "sys1" },
      principal,
      rpcClient: client({ getSystem: mock(() => Promise.reject(new Error("forbidden"))) }),
    });
    expect(preview.summary).toContain("It runs on sys1");
  });

  test("execute passes assignmentDefaults to createConfiguration", async () => {
    const createConfiguration = mock(() => Promise.resolve({ id: "hc1" }));
    await createHealthcheckProposeTool().execute({
      input: draft,
      principal,
      rpcClient: client({ createConfiguration }),
    });
    expect(createConfiguration).toHaveBeenCalledWith(
      expect.objectContaining({ assignmentDefaults: defaults }),
    );
  });
});

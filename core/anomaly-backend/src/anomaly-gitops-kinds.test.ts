import { describe, it, expect, mock, beforeEach } from "bun:test";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import type { AnomalyService } from "./service";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { createAnomalyConfigWriter } from "./config-writes";
import {
  buildHealthcheckAnomalyExtension,
  buildSystemAnomalyExtension,
} from "./anomaly-gitops-kinds";

/**
 * Reconcile-time tests for the anomaly-backend GitOps kind extensions.
 *
 * Exercises the `Healthcheck.anomaly` and `System.anomalyExceptions`
 * extensions in isolation against a stub AnomalyService.
 */

const noopLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

const buildContext = (
  overrides: Partial<ReconcileContext> = {},
): ReconcileContext =>
  ({
    logger: noopLogger,
    resolveEntityRef: async () => undefined,
    resolveSecretsBySchema: async ({ value }) => ({
      resolved: value,
      warnings: [],
    }),
    ...overrides,
  }) as ReconcileContext;

const stubService = ({ overridden = [] }: { overridden?: string[] } = {}) => {
  const updateAnomalyConfig = mock(async () => ({}));
  const updateAnomalyAssignmentConfig = mock(async () => ({}));
  return {
    updateAnomalyConfig,
    updateAnomalyAssignmentConfig,
    service: {
      updateAnomalyConfig,
      updateAnomalyAssignmentConfig,
      listOverriddenConfigurationIds: async () => overridden,
    } as unknown as AnomalyService,
  };
};

/** The REAL shared write path over the stub service. */
const writerOver = (stub: ReturnType<typeof stubService>) =>
  createAnomalyConfigWriter({
    service: stub.service,
    cache: {
      invalidateAnomalies: async () => 0,
      invalidateBaselines: async () => 0,
    },
    logger: createMockLogger(),
  });

describe("buildHealthcheckAnomalyExtension", () => {
  let stub: ReturnType<typeof stubService>;
  let extension: ReturnType<typeof buildHealthcheckAnomalyExtension>;

  beforeEach(() => {
    stub = stubService();
    extension = buildHealthcheckAnomalyExtension({
      getConfigWriter: () => writerOver(stub),
    });
  });

  it("registers under the right kind/namespace", () => {
    expect(extension.kind).toBe("Healthcheck");
    expect(extension.namespace).toBe("anomaly");
  });

  it("calls updateAnomalyConfig with the spec when present", async () => {
    await extension.reconcile({
      entity: {} as never,
      extensionSpec: {
        enabled: false,
        baselineWindow: "14d",
        notify: false,
      },
      entityId: "hc-1",
      context: buildContext(),
    });
    expect(stub.updateAnomalyConfig).toHaveBeenCalledTimes(1);
    expect(stub.updateAnomalyConfig).toHaveBeenCalledWith("hc-1", {
      enabled: false,
      baselineWindow: "14d",
      notify: false,
    });
  });

  it("is a no-op when extensionSpec is undefined", async () => {
    await extension.reconcile({
      entity: {} as never,
      extensionSpec: undefined,
      entityId: "hc-1",
      context: buildContext(),
    });
    expect(stub.updateAnomalyConfig).not.toHaveBeenCalled();
  });
});

describe("buildSystemAnomalyExtension", () => {
  let stub: ReturnType<typeof stubService>;
  let extension: ReturnType<typeof buildSystemAnomalyExtension>;

  beforeEach(() => {
    stub = stubService();
    extension = buildSystemAnomalyExtension({
      getConfigWriter: () => writerOver(stub),
    });
  });

  it("registers on the System kind under namespace 'anomaly'", () => {
    expect(extension.kind).toBe("System");
    expect(extension.namespace).toBe("anomaly");
  });

  it("accepts a sensitivity level and reads older YAML's multiplier as its level", () => {
    const parsed = extension.specSchema.parse([
      {
        healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "hc" },
        fieldOverrides: { latencyMs: { sensitivity: 3 }, cpu: { sensitivity: "high" } },
      },
    ]);
    expect(parsed?.[0]?.fieldOverrides).toEqual({
      latencyMs: { sensitivity: "minimal" },
      cpu: { sensitivity: "high" },
    });
    expect(
      extension.specSchema.safeParse([
        { healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "hc" }, fieldOverrides: { cpu: { sensitivity: "loud" } } },
      ]).success,
    ).toBe(false);
  });

  it("resolves each healthcheckRef and writes assignment overrides", async () => {
    const refMap: Record<string, string> = {
      "hc-cpu": "cfg-cpu",
      "hc-mem": "cfg-mem",
    };

    await extension.reconcile({
      entity: {} as never,
      extensionSpec: [
        {
          healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "hc-cpu" },
          enabled: false,
          fieldOverrides: {
            "cpu.usage": { sensitivity: "very-high" },
          },
        },
        {
          healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "hc-mem" },
          baselineWindow: "30d",
        },
      ],
      entityId: "sys-1",
      context: buildContext({
        resolveEntityRef: async ({ entityName }) => refMap[entityName],
      }),
    });

    expect(stub.updateAnomalyAssignmentConfig).toHaveBeenCalledTimes(2);
    expect(stub.updateAnomalyAssignmentConfig).toHaveBeenNthCalledWith(
      1,
      "sys-1",
      "cfg-cpu",
      {
        enabled: false,
        fieldOverrides: { "cpu.usage": { sensitivity: "very-high" } },
      },
    );
    expect(stub.updateAnomalyAssignmentConfig).toHaveBeenNthCalledWith(
      2,
      "sys-1",
      "cfg-mem",
      { baselineWindow: "30d" },
    );
  });

  it("throws when a healthcheck ref cannot be resolved", async () => {
    await expect(
      extension.reconcile({
        entity: {} as never,
        extensionSpec: [
          {
            healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "missing" },
            enabled: false,
          },
        ],
        entityId: "sys-1",
        context: buildContext({
          resolveEntityRef: async () => undefined,
        }),
      }),
    ).rejects.toThrow(/Cannot resolve Healthcheck ref "missing"/);
  });

  it("removes the overrides that are no longer listed, all of them for an empty list", async () => {
    const sync = async (extensionSpec: Parameters<typeof extension.reconcile>[0]["extensionSpec"]) => {
      const stored = stubService({ overridden: ["cfg-cpu", "cfg-old"] });
      await buildSystemAnomalyExtension({
        getConfigWriter: () => writerOver(stored),
      }).reconcile({
        entity: {} as never,
        extensionSpec,
        entityId: "sys-1",
        context: buildContext({ resolveEntityRef: async () => "cfg-cpu" }),
      });
      return stored.updateAnomalyAssignmentConfig.mock.calls as unknown[];
    };
    expect(
      await sync([{ healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "hc-cpu" }, enabled: false }]),
    ).toEqual([
      ["sys-1", "cfg-cpu", { enabled: false }],
      ["sys-1", "cfg-old", {}],
    ]);
    expect(await sync([])).toEqual([
      ["sys-1", "cfg-cpu", {}],
      ["sys-1", "cfg-old", {}],
    ]);
    expect(await sync(undefined)).toEqual([]);
  });
});

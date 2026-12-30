import { describe, it, expect, mock, beforeEach } from "bun:test";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import { createSloObjectiveWrites, type SloWriteService } from "./objective-writes";
import { createWriteSideEffectFakes } from "./objective-writes.test-fakes";
import type { HealthCheckExists } from "./check-assignment";
import type { SloObjective } from "@checkstack/slo-common";
import { sloObjectiveFormSchema } from "@checkstack/slo-common";
import { buildSloKind, fixedSloRefChanges, sloSpec } from "./slo-gitops-kinds";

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

const stubService = () => {
  const created: SloObjective = {
    id: "slo-1",
    systemId: "sys-1",
    healthCheckConfigurationId: null,
    target: 99.9,
    windowDays: 30,
    dependencyExclusion: "strict",
    excludedDependencyIds: [],
    excludeMaintenanceWindows: false,
    burnRateThresholds: {
      warningPercent: 50,
      criticalPercent: 80,
      fastBurnMultiplier: 5,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const createObjective = mock(async () => created);
  const updateObjective = mock(async () => created);
  const deleteObjective = mock(async () => true);
  const getObjective = mock(async () => created);
  const service: SloWriteService = {
    createObjective,
    updateObjective,
    deleteObjective,
    getObjective,
  };
  return {
    created,
    createObjective,
    updateObjective,
    deleteObjective,
    service,
  };
};

const refResolver =
  (table: Record<string, string>) =>
  async ({ entityName }: { kind: string; entityName: string }) =>
    table[entityName];

const mkEntity = <TSpec>(name: string, spec: TSpec) => ({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "SLO",
  metadata: { name },
  spec,
});

describe("buildSloKind", () => {
  let stub: ReturnType<typeof stubService>;
  let kind: ReturnType<typeof buildSloKind>;
  let healthCheckExists: ReturnType<typeof mock<HealthCheckExists>>;

  beforeEach(() => {
    stub = stubService();
    const writes = createSloObjectiveWrites({
      emitHook: async () => {},
      service: stub.service,
      ...createWriteSideEffectFakes(),
      listAssignedCheckIds: async ({ systemId }) => (systemId === "sys-1" ? ["hc-1"] : []),
    });
    healthCheckExists = mock<HealthCheckExists>(async () => true);
    kind = buildSloKind({ getWrites: () => writes, healthCheckExists });
  });

  it("registers under SLO kind", () => {
    expect(kind.kind).toBe("SLO");
  });

  it("creates an objective when no existing entity id is supplied", async () => {
    const result = await kind.reconcile({
      entity: mkEntity("payments-availability", {
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
        target: 99.9,
        windowDays: 30,
      }),
      context: buildContext({
        resolveEntityRef: refResolver({ "payments-api": "sys-1" }),
      }),
    });

    expect(result.entityId).toBe("slo-1");
    expect(stub.createObjective).toHaveBeenCalledTimes(1);
    expect(stub.createObjective).toHaveBeenCalledWith({
      // The lifecycle event is recorded in the write transaction via this hook.
      inTransaction: expect.any(Function),
      input: {
        systemId: "sys-1",
        healthCheckConfigurationId: undefined,
        target: 99.9,
        windowDays: 30,
        dependencyExclusion: "strict",
        excludedDependencyIds: [],
        excludeMaintenanceWindows: false,
        burnRateThresholds: {
          warningPercent: 50,
          criticalPercent: 80,
          fastBurnMultiplier: 5,
        },
      },
    });
  });

  it("resolves an optional healthcheck ref into healthCheckConfigurationId", async () => {
    await kind.reconcile({
      entity: mkEntity("payments-http-availability", {
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
        healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "payments-http" },
        target: 99.95,
        windowDays: 7,
      }),
      context: buildContext({
        resolveEntityRef: refResolver({
          "payments-api": "sys-1",
          "payments-http": "hc-1",
        }),
      }),
    });

    expect(stub.createObjective).toHaveBeenCalledWith({
      // The lifecycle event is recorded in the write transaction via this hook.
      inTransaction: expect.any(Function),
      input: expect.objectContaining({
        systemId: "sys-1",
        healthCheckConfigurationId: "hc-1",
      }),
    });
  });

  it("rejects an SLO on a health check that is not assigned to its system", async () => {
    await expect(
      kind.reconcile({
        entity: mkEntity("wrong-check", {
          systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
          healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "other-http" },
          target: 99.9,
          windowDays: 30,
        }),
        context: buildContext({
          resolveEntityRef: refResolver({ "payments-api": "sys-1", "other-http": "hc-2" }),
        }),
      }),
    ).rejects.toThrow(/not assigned to this system/);
    expect(stub.createObjective).not.toHaveBeenCalled();
  });

  it("resolves excluded dependency refs to system ids", async () => {
    await kind.reconcile({
      entity: mkEntity("core", {
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "core" },
        target: 99.9,
        windowDays: 30,
        dependencyExclusion: "self-only",
        excludedDependencyRefs: [
          { apiVersion: "checkstack.dev/v1", kind: "System", name: "third-party-payments" },
          { apiVersion: "checkstack.dev/v1", kind: "System", name: "third-party-email" },
        ],
      }),
      context: buildContext({
        resolveEntityRef: refResolver({
          core: "sys-core",
          "third-party-payments": "sys-pay",
          "third-party-email": "sys-mail",
        }),
      }),
    });

    expect(stub.createObjective).toHaveBeenCalledWith({
      // The lifecycle event is recorded in the write transaction via this hook.
      inTransaction: expect.any(Function),
      input: expect.objectContaining({
        excludedDependencyIds: ["sys-pay", "sys-mail"],
        dependencyExclusion: "self-only",
      }),
    });
  });

  it("updates an existing objective when existingEntityId is supplied", async () => {
    await kind.reconcile({
      entity: mkEntity("payments", {
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
        target: 99.95,
        windowDays: 30,
      }),
      existingEntityId: "slo-existing",
      context: buildContext({
        resolveEntityRef: refResolver({ "payments-api": "sys-1" }),
      }),
    });

    expect(stub.createObjective).not.toHaveBeenCalled();
    expect(stub.updateObjective).toHaveBeenCalledWith({
      // The lifecycle event is recorded in the write transaction via this hook.
      inTransaction: expect.any(Function),
      input: expect.objectContaining({
        id: "slo-existing",
        target: 99.95,
        windowDays: 30,
      }),
    });
  });

  it("rejects a changed systemRef on update like the API (which cannot move an SLO)", async () => {
    await expect(
      kind.reconcile({
        entity: mkEntity("payments", {
          systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "other-api" },
          target: 99.9,
          windowDays: 30,
        }),
        existingEntityId: "slo-existing",
        context: buildContext({
          resolveEntityRef: refResolver({ "other-api": "sys-2" }),
        }),
      }),
    ).rejects.toThrow(/systemRef cannot change after the SLO is created/);
    expect(stub.updateObjective).not.toHaveBeenCalled();
    expect(stub.createObjective).not.toHaveBeenCalled();
  });

  it("rejects a changed healthcheckRef on update", async () => {
    await expect(
      kind.reconcile({
        entity: mkEntity("payments", {
          systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
          healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "db" },
          target: 99.9,
          windowDays: 30,
        }),
        existingEntityId: "slo-existing",
        context: buildContext({
          resolveEntityRef: refResolver({ "payments-api": "sys-1", db: "hc-1" }),
        }),
      }),
    ).rejects.toThrow(/healthcheckRef cannot change after the SLO is created/);
    expect(stub.updateObjective).not.toHaveBeenCalled();
  });

  describe("when the reference resolves to another check than the stored one", () => {
    const reconcile = (refs: Record<string, string> = { "payments-api": "sys-1", http: "hc-1" }) =>
      kind.reconcile({
        entity: mkEntity("payments", {
          systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
          healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "http" },
          target: 99.9,
          windowDays: 30,
        }),
        existingEntityId: "slo-1",
        context: buildContext({ resolveEntityRef: refResolver(refs) }),
      });
    beforeEach(() => {
      stub.created.healthCheckConfigurationId = "hc-old";
    });

    it("measures the new check when the old one was deleted", async () => {
      healthCheckExists.mockResolvedValue(false);
      expect(await reconcile()).toEqual({ entityId: "slo-1" });
      expect(healthCheckExists).toHaveBeenCalledWith({ id: "hc-old" });
      expect(stub.updateObjective).toHaveBeenCalledWith(
        expect.objectContaining({ healthCheckConfigurationId: "hc-1" }),
      );
      expect(stub.createObjective).not.toHaveBeenCalled();
    });

    it("refuses while the old check exists", async () => {
      await expect(reconcile()).rejects.toThrow(/healthcheckRef cannot change/);
      expect(stub.updateObjective).not.toHaveBeenCalled();
    });

    it("changes nothing when it cannot tell whether the old check exists", async () => {
      healthCheckExists.mockRejectedValue(new Error("health checks are unreachable"));
      await expect(reconcile()).rejects.toThrow(/unreachable/);
      expect(stub.updateObjective).not.toHaveBeenCalled();
    });

    it("refuses a new check that is not on the system", async () => {
      healthCheckExists.mockResolvedValue(false);
      await expect(reconcile({ "payments-api": "sys-1", http: "hc-2" })).rejects.toThrow(
        /not assigned to this system/,
      );
      expect(stub.updateObjective).not.toHaveBeenCalled();
    });
  });

  it("treats pending-* entityIds as fresh creates", async () => {
    await kind.reconcile({
      entity: mkEntity("payments", {
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
        target: 99.9,
        windowDays: 30,
      }),
      existingEntityId: "pending-abc",
      context: buildContext({
        resolveEntityRef: refResolver({ "payments-api": "sys-1" }),
      }),
    });

    expect(stub.createObjective).toHaveBeenCalledTimes(1);
    expect(stub.updateObjective).not.toHaveBeenCalled();
  });

  it("throws when systemRef cannot be resolved", async () => {
    await expect(
      kind.reconcile({
        entity: mkEntity("broken", {
          systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "nope" },
          target: 99.9,
          windowDays: 30,
        }),
        context: buildContext({ resolveEntityRef: async () => undefined }),
      }),
    ).rejects.toThrow(/Cannot resolve system ref "nope"/);
  });

  it("re-creates the objective when the tracked one no longer exists", async () => {
    stub.updateObjective.mockImplementationOnce(async () => undefined as never);
    const result = await kind.reconcile({
      entity: mkEntity("payments", {
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "payments-api" },
        target: 99.9,
        windowDays: 30,
      }),
      existingEntityId: "slo-gone",
      context: buildContext({
        resolveEntityRef: refResolver({ "payments-api": "sys-1" }),
      }),
    });
    expect(stub.createObjective).toHaveBeenCalledTimes(1);
    expect(result.entityId).toBe("slo-1");
  });

  it("delegates delete to the service", async () => {
    await kind.delete!({
      entityName: "payments",
      entityId: "slo-1",
      context: buildContext(),
    });
    expect(stub.deleteObjective).toHaveBeenCalledWith({
      id: "slo-1",
      inTransaction: expect.any(Function),
    });
  });

  it("delete is a no-op when entityId is missing", async () => {
    await kind.delete!({ entityName: "x", context: buildContext() });
    expect(stub.deleteObjective).not.toHaveBeenCalled();
  });
});

describe("SLO spec is derived from the editor form", () => {
  const refKeys: Record<string, string> = {
    systemId: "systemRef",
    healthCheckConfigurationId: "healthcheckRef",
    excludedDependencyIds: "excludedDependencyRefs",
  };

  it("carries every form field, resource pickers as entity references", () => {
    const expected = Object.keys(sloObjectiveFormSchema.shape)
      .map((key) => refKeys[key] ?? key)
      .toSorted();
    expect(Object.keys(sloSpec.specSchema.shape).toSorted()).toEqual(expected);
  });

  it("uses the form's bounds (a form change reaches GitOps)", () => {
    const base = { systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "api" }, windowDays: 30 };
    expect(sloSpec.specSchema.safeParse({ ...base, target: 101 }).success).toBe(false);
    expect(sloSpec.specSchema.safeParse({ ...base, target: 99.9, windowDays: 4000 }).success).toBe(false);
    expect(
      sloSpec.specSchema.safeParse({ ...base, target: 99.9, dependencyExclusion: "loose" }).success,
    ).toBe(false);
  });

  it("still accepts the pre-derivation spec shape", () => {
    expect(
      sloSpec.specSchema.safeParse({
        systemRef: { apiVersion: "checkstack.dev/v1", kind: "System", name: "api" },
        healthcheckRef: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "api-http" },
        target: 99.9,
        windowDays: 30,
        dependencyExclusion: "self-only",
        excludedDependencyRefs: [{ apiVersion: "checkstack.dev/v1", kind: "System", name: "db" }],
        excludeMaintenanceWindows: true,
        burnRateThresholds: { warningPercent: 60 },
      }).success,
    ).toBe(true);
  });
});

describe("fixedSloRefChanges", () => {
  const current = { systemId: "sys-1", healthCheckConfigurationId: null };

  it("is empty when the manifest names the same system and check", () => {
    expect(fixedSloRefChanges({ name: "s", current, desired: { systemId: "sys-1" } })).toEqual([]);
    expect(
      fixedSloRefChanges({
        name: "s",
        current: { systemId: "sys-1", healthCheckConfigurationId: "hc-1" },
        desired: { systemId: "sys-1", healthCheckConfigurationId: "hc-1" },
      }),
    ).toEqual([]);
  });

  it("names each changed field with the fix", () => {
    const changes = fixedSloRefChanges({
      name: "s",
      current: { systemId: "sys-1", healthCheckConfigurationId: "hc-1" },
      desired: { systemId: "sys-2" },
    });
    expect(changes).toHaveLength(2);
    expect(changes[0]).toContain("systemRef");
    expect(changes[1]).toContain("healthcheckRef");
    expect(changes[0]).toContain("Create a new SLO");
  });
});

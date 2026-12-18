import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { coreHooks, type EmitHookFn } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  secretsChangedHook,
  secretsResourceTypes,
} from "@checkstack/secrets-common";
import {
  createSecretAdminService,
  type SecretWriteLifecycle,
} from "./admin-service";
import { createSecretsRouter } from "./router";
import { createSecretBackendRegistry } from "./secret-backend-registry";
import { emitSecretChanged, emitSecretLifecycle } from "./secret-lifecycle";
import {
  createFakeSecretBackend,
  TEST_PLUGIN_ID,
  testBackendId,
} from "./testing/fake-backend";

const admin = {
  type: "user" as const,
  id: "u",
  accessRules: ["*"],
  roles: ["admin"],
};
const LOCAL = testBackendId("local");

function recorder() {
  const emitted: Array<{ id: string; payload: unknown; tx: unknown }> = [];
  const emitHook = mock(
    async ({
      hook,
      payload,
      tx,
    }: {
      hook: { id: string };
      payload: unknown;
      tx?: unknown;
    }) => {
      emitted.push({ id: hook.id, payload, tx });
    },
  ) as unknown as EmitHookFn;
  const lifecycle = () => emitted.filter((e) => e.id.startsWith("core.resource."));
  return { emitted, emitHook, lifecycle };
}

describe("emitSecretChanged", () => {
  it("announces secrets.secret.changed only (no lifecycle event, not an outbox hook)", async () => {
    const r = recorder();
    await emitSecretChanged({ emitHook: r.emitHook, name: "API_KEY", change: "created" });
    expect(r.emitted.map((e) => e.id)).toEqual([secretsChangedHook.id]);
    expect(r.emitted[0]!.tx).toBeUndefined();
  });
});

describe("emitSecretLifecycle", () => {
  const tx = { execute: async () => undefined };

  it("created -> core.resource.created (name as id) through tx", async () => {
    const r = recorder();
    await emitSecretLifecycle({ emitHook: r.emitHook, name: "API_KEY", change: "created", tx });
    expect(r.emitted.map((e) => e.id)).toEqual([coreHooks.resourceCreated.id]);
    expect(r.lifecycle()[0]!.payload).toEqual({
      resourceType: secretsResourceTypes.secret,
      ids: ["API_KEY"],
    });
    expect(r.emitted[0]!.tx).toBe(tx);
  });

  it("rotated -> updated with changedFields [value], never the value", async () => {
    const r = recorder();
    await emitSecretLifecycle({ emitHook: r.emitHook, name: "API_KEY", change: "rotated", tx });
    expect(r.lifecycle()).toEqual([
      {
        id: coreHooks.resourceUpdated.id,
        payload: {
          resourceType: secretsResourceTypes.secret,
          ids: ["API_KEY"],
          changedFields: ["value"],
        },
        tx,
      },
    ]);
  });

  it("deleted -> core.resource.deleted", async () => {
    const r = recorder();
    await emitSecretLifecycle({ emitHook: r.emitHook, name: "API_KEY", change: "deleted", tx });
    expect(r.lifecycle()[0]!.id).toBe(coreHooks.resourceDeleted.id);
    expect(r.lifecycle()[0]!.tx).toBe(tx);
  });

  it("an unknown change kind emits no lifecycle event", async () => {
    const r = recorder();
    await emitSecretLifecycle({
      emitHook: r.emitHook,
      name: "X",
      change: "expired" as never,
      tx,
    });
    expect(r.lifecycle()).toEqual([]);
  });
});

describe("secret write paths emit exactly once through the admin service", () => {
  function makeAdmin({
    failWrites,
    failPolicyWrite = false,
  }: {
    failWrites: boolean;
    failPolicyWrite?: boolean;
  }) {
    const r = recorder();
    const backend = createFakeSecretBackend({ localId: "local", isDefault: true });
    if (failWrites) {
      backend.set = async () => {
        throw new Error("disk full");
      };
    }
    const txs: unknown[] = [];
    const policyWrites: Array<{ op: string; tx: unknown }> = [];
    const order: string[] = [];
    const lifecycle: SecretWriteLifecycle = {
      transaction: async (run) => {
        const tx = { execute: async () => undefined } as never;
        txs.push(tx);
        order.push("begin");
        const out = await run(tx);
        order.push("commit");
        return out;
      },
      afterSet: async ({ tx }) => {
        policyWrites.push({ op: "set", tx });
        if (failPolicyWrite) throw new Error("policy write failed");
      },
      afterDelete: async ({ tx }) => {
        policyWrites.push({ op: "delete", tx });
        if (failPolicyWrite) throw new Error("policy write failed");
      },
      afterDeleteCommitted: async () => {
        order.push("grants");
      },
    };
    const service = createSecretAdminService({
      getActiveBackend: async () => backend,
      getLifecycle: () => lifecycle,
      onChanged: ({ name, change }) => {
        order.push("changed");
        return emitSecretChanged({ emitHook: r.emitHook, name, change });
      },
      recordLifecycle: ({ name, change, tx }) =>
        emitSecretLifecycle({ emitHook: r.emitHook, name, change, tx }),
    });
    return { r, service, txs, policyWrites, order };
  }

  it("create, rotate and delete emit created, updated, deleted", async () => {
    const { r, service } = makeAdmin({ failWrites: false });
    await service.setSecret({ name: "A", value: "value-one-long" });
    await service.setSecret({ name: "A", value: "value-two-long" });
    await service.deleteSecret({ name: "A" });
    expect(r.lifecycle().map((e) => e.id)).toEqual([
      coreHooks.resourceCreated.id,
      coreHooks.resourceUpdated.id,
      coreHooks.resourceDeleted.id,
    ]);
  });

  it("the lifecycle event uses the SAME tx as the policy-row write", async () => {
    const { r, service, txs, policyWrites } = makeAdmin({ failWrites: false });
    await service.setSecret({ name: "A", value: "value-one-long" });
    await service.deleteSecret({ name: "A" });
    expect(txs).toHaveLength(2);
    expect(policyWrites.map((w) => w.tx)).toEqual(txs);
    expect(r.lifecycle().map((e) => e.tx)).toEqual(txs);
  });

  it("non-outbox announce and grant cleanup run AFTER the transaction commits", async () => {
    const { service, order } = makeAdmin({ failWrites: false });
    await service.deleteSecret({ name: "A" });
    expect(order).toEqual(["begin", "commit", "grants", "changed"]);
  });

  it("a failing policy write inside the transaction emits nothing", async () => {
    const { r, service } = makeAdmin({ failWrites: false, failPolicyWrite: true });
    await expect(
      service.setSecret({ name: "A", value: "value-one-long" }),
    ).rejects.toThrow("policy write failed");
    expect(r.emitted).toEqual([]);
  });

  it("a failing write emits nothing", async () => {
    const { r, service } = makeAdmin({ failWrites: true });
    await expect(
      service.setSecret({ name: "A", value: "value-one-long" }),
    ).rejects.toThrow();
    expect(r.emitted).toEqual([]);
  });
});

describe("policy updates emit updated", () => {
  function routerWithPolicy({ existing }: { existing: boolean }) {
    const policyTx = { execute: async () => undefined };
    const policyWrites: unknown[] = [];
    const registry = createSecretBackendRegistry();
    const backend = createFakeSecretBackend({ localId: "local", isDefault: true });
    registry.register({ backend, owner: { pluginId: TEST_PLUGIN_ID } });
    const router = createSecretsRouter({
      backends: registry,
      getActiveBackendId: async () => LOCAL,
      setActiveBackendId: async () => {},
      emitChanged: async () => {},
      recordLifecycle: async () => {},
      policyStore: {
        list: async () => [],
        transaction: async (run: (tx: unknown) => Promise<unknown>) =>
          run(policyTx),
        setRotateEveryDays: async (input: { tx?: unknown }) => {
          policyWrites.push(input.tx);
        },
        recordRotation: async (input: { tx?: unknown }) => {
          policyWrites.push(input.tx);
        },
        delete: async () => {},
      } as never,
    });
    return { router, backend, existing, policyTx, policyWrites };
  }

  it("updateSecretPolicy and markSecretRotated emit core.resource.updated", async () => {
    const { router, backend, policyTx, policyWrites } = routerWithPolicy({ existing: true });
    await backend.set!({ name: "P", value: "value-one-long" });
    const context = createMockRpcContext({ user: admin });
    const r = recorder();
    (context as { emitHook: EmitHookFn }).emitHook = r.emitHook;
    await call(router.updateSecretPolicy, { name: "P", rotateEveryDays: 30 }, { context });
    await call(router.markSecretRotated, { name: "P" }, { context });
    expect(r.lifecycle().map((e) => e.payload)).toEqual([
      { resourceType: secretsResourceTypes.secret, ids: ["P"], changedFields: ["rotateEveryDays"] },
      { resourceType: secretsResourceTypes.secret, ids: ["P"], changedFields: ["rotatedAt"] },
    ]);
    // The row write and the event share the transaction handle.
    expect(policyWrites).toEqual([policyTx, policyTx]);
    expect(r.lifecycle().map((e) => e.tx)).toEqual([policyTx, policyTx]);
  });

  it("a policy update for a missing secret emits nothing", async () => {
    const { router } = routerWithPolicy({ existing: false });
    const context = createMockRpcContext({ user: admin });
    const r = recorder();
    (context as { emitHook: EmitHookFn }).emitHook = r.emitHook;
    await expect(
      call(router.updateSecretPolicy, { name: "NOPE", rotateEveryDays: 30 }, { context }),
    ).rejects.toThrow();
    expect(r.emitted).toEqual([]);
  });
});

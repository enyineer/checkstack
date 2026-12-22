import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { call } from "@orpc/server";
import { secret, validateSecretIds, Versioned } from "@checkstack/backend-api";
import {
  createMockRpcContext,
  createMockSignalService,
} from "@checkstack/test-utils-backend";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  AutomationDefinitionSchema,
  type AutomationDefinition,
} from "@checkstack/automation-common";
import type { InternalSecretsService } from "@checkstack/secrets-backend";

import { createActionRegistry } from "./action-registry";
import { defineAction } from "@checkstack/automation-backend-api";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import { createTriggerRegistry } from "./trigger-registry";
import { createAutomationTemplateRegistry } from "./template-registry";
import {
  createActionConfigSecrets,
  withActionConfigSecrets,
} from "./action-config-secret-store";
import { collectProviderActions } from "./action-config-secrets";
import type { AutomationStore } from "./automation-store";
import { createAutomationRouter } from "./router";
import { buildAutomationKind, GITOPS_RUNAS_LABEL } from "./gitops-kinds";
import { makeDispatchDeps } from "./dispatch/test-fixtures";
import {
  createRecordingAutomationStore,
  createTestWrites,
  permissiveRegistries,
} from "./automation-writes.test-fakes";

/**
 * Parity: the RPC router and the GitOps `Automation` kind write through the
 * SAME write path, so validation (action configs against the registry, run-as
 * application existence) and side effects (action-config secret extraction /
 * pruning, the store's delete hooks) are identical. Each scenario runs once
 * through the router and once through the kind against identical fakes.
 */

const hookConfig = z.object({
  url: z.string().max(500).describe("Where to post"),
  token: secret({ id: "token" }).max(500).optional().describe("Bearer token"),
});
validateSecretIds({ schema: hookConfig, label: "test.hook" });

const hookAction = defineAction({
  id: "hook",
  label: "Hook",
  category: "Test",
  config: new Versioned({ version: 1, schema: hookConfig }),
  execute: async () => ({ success: true }),
});

function definition({
  url = "https://example.test",
  token,
}: {
  url?: unknown;
  token?: string;
}): AutomationDefinition {
  return AutomationDefinitionSchema.parse({
    name: "Hook",
    triggers: [{ event: "test.event" }],
    conditions: [],
    actions: [
      {
        id: "post",
        action: "test.hook",
        config: { url, ...(token === undefined ? {} : { token }) },
      },
    ],
  });
}

const tokenOf = (def: AutomationDefinition | undefined): unknown =>
  def ? collectProviderActions(def.actions)[0]?.node.config.token : undefined;

function harness() {
  const actionRegistry = createActionRegistry();
  actionRegistry.register(hookAction, testPluginMetadata({ pluginId: "test" }));

  const internalValues = new Map<string, string>();
  const internal: InternalSecretsService = {
    async set({ parts, value }) {
      internalValues.set(parts.join(":"), value);
    },
    async get({ parts }) {
      return internalValues.get(parts.join(":"));
    },
    async delete({ parts }) {
      internalValues.delete(parts.join(":"));
    },
  };
  const secrets = createActionConfigSecrets({
    getActionSchema: (id) => actionRegistry.getAction(id)?.config.schema,
    getInternalSecrets: async () => internal,
  });

  // The decorated store as index.ts builds it: secrets channel + a delete hook
  // standing in for the problem cleanup.
  const inner = createRecordingAutomationStore();
  const withSecrets = withActionConfigSecrets({ store: inner, secrets });
  const deletedHook: string[] = [];
  const automationStore: AutomationStore = {
    ...withSecrets,
    delete: async (id) => {
      await withSecrets.delete(id);
      deletedHook.push(id);
    },
  };

  const writes = createTestWrites({
    automationStore,
    registries: permissiveRegistries({ actionRegistry }),
    applications: ["app-1"],
  });
  const { deps: dispatchDeps } = makeDispatchDeps();
  const router = createAutomationRouter({
    db: {} as never,
    automationStore,
    writes,
    triggerRegistry: createTriggerRegistry(),
    actionRegistry,
    artifactTypeRegistry: createArtifactTypeRegistry(),
    templateRegistry: createAutomationTemplateRegistry(),
    connectionDirectory: {
      providerNames: async () => new Map(),
      hasConnection: async () => false,
    },
    dispatchDeps,
    signalService: createMockSignalService(),
    logger: dispatchDeps.logger,
    authClient: {
      enrichApplicationPrincipal: async () => null,
    } as never,
  });
  const kind = buildAutomationKind({ getWrites: () => writes, secrets });
  return { router, kind, inner, internalValues, deletedHook };
}

type Harness = ReturnType<typeof harness>;

const rpcContext = () => createMockRpcContext();

const gitopsContext = (): ReconcileContext =>
  ({
    logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
    resolveEntityRef: async () => undefined,
    resolveSecretsBySchema: async ({ value }: { value: unknown }) => ({
      resolved: value,
      warnings: [],
    }),
    addWarning: () => {},
  }) as unknown as ReconcileContext;

const manifest = ({
  def,
  runAs = "app-1",
}: {
  def: AutomationDefinition;
  runAs?: string;
}) => ({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Automation",
  metadata: { name: "hook", title: "Hook", labels: { [GITOPS_RUNAS_LABEL]: runAs } },
  spec: def,
});

type Via = "router" | "gitops";

async function createVia({
  h,
  via,
  def,
  runAs = "app-1",
}: {
  h: Harness;
  via: Via;
  def: AutomationDefinition;
  runAs?: string;
}): Promise<string> {
  if (via === "router") {
    const created = await call(
      h.router.createAutomation,
      { name: "Hook", status: "enabled", definition: def, runAs },
      { context: rpcContext() },
    );
    return created.id;
  }
  const { entityId } = await h.kind.reconcile({
    entity: manifest({ def, runAs }),
    context: gitopsContext(),
  });
  return entityId;
}

async function updateVia({
  h,
  via,
  id,
  def,
}: {
  h: Harness;
  via: Via;
  id: string;
  def: AutomationDefinition;
}): Promise<void> {
  if (via === "router") {
    await call(
      h.router.updateAutomation,
      { id, definition: def },
      { context: rpcContext() },
    );
    return;
  }
  await h.kind.reconcile({
    entity: manifest({ def }),
    existingEntityId: id,
    context: gitopsContext(),
  });
}

async function deleteVia({ h, via, id }: { h: Harness; via: Via; id: string }) {
  if (via === "router") {
    await call(h.router.deleteAutomation, { id }, { context: rpcContext() });
    return;
  }
  await h.kind.delete!({ entityName: "hook", entityId: id, context: gitopsContext() });
}

/** What a lifecycle (create -> update -> delete) left behind, ids normalised. */
async function lifecycle(via: Via) {
  const h = harness();
  const id = await createVia({ h, via, def: definition({ token: "first" }) });
  const afterCreate = {
    secrets: [...h.internalValues.values()],
    storedToken: String(tokenOf(h.inner.rows.get(id)?.definition)),
    runAs: h.inner.rows.get(id)?.runAs,
  };
  await updateVia({ h, via, id, def: definition({ token: "second" }) });
  const afterUpdate = {
    secrets: [...h.internalValues.values()],
    storedToken: String(tokenOf(h.inner.rows.get(id)?.definition)),
  };
  await deleteVia({ h, via, id });
  return {
    ops: h.inner.calls.map((c) => c.op),
    afterCreate,
    afterUpdate,
    afterDelete: {
      secrets: [...h.internalValues.values()],
      rowGone: !h.inner.rows.has(id),
      deletedHookRan: h.deletedHook.includes(id),
    },
  };
}

describe("Automation writes: router and GitOps share one path", () => {
  it("create, update and delete have the same side effects", async () => {
    const viaRouter = await lifecycle("router");
    // Secret extracted on create, rotated (old one pruned) on update, removed
    // with the row on delete; the store's delete hook ran.
    expect(viaRouter.ops).toEqual(["create", "update", "delete"]);
    expect(viaRouter.afterCreate.secrets).toEqual(["first"]);
    expect(viaRouter.afterCreate.storedToken).toStartWith("__autosecret__:");
    expect(viaRouter.afterCreate.runAs).toBe("app-1");
    expect(viaRouter.afterUpdate.secrets).toEqual(["second"]);
    expect(viaRouter.afterDelete).toEqual({
      secrets: [],
      rowGone: true,
      deletedHookRan: true,
    });

    const viaGitOps = await lifecycle("gitops");
    // Marker ids embed the row id; compare their shape, not the id.
    const normalise = (r: typeof viaRouter) => ({
      ...r,
      afterCreate: { ...r.afterCreate, storedToken: r.afterCreate.storedToken.split(":")[0] },
      afterUpdate: { ...r.afterUpdate, storedToken: r.afterUpdate.storedToken.split(":")[0] },
    });
    expect(normalise(viaGitOps)).toEqual(normalise(viaRouter));
  });

  for (const via of ["router", "gitops"] as const) {
    it(`${via}: rejects a step config that breaks the action's schema`, async () => {
      const h = harness();
      await expect(
        createVia({ h, via, def: definition({ url: ["not", "a", "string"] }) }),
      ).rejects.toThrow(/actions\.0\.config\.url/);
      expect(h.inner.calls).toEqual([]);
      expect(h.internalValues.size).toBe(0);
    });

    it(`${via}: rejects an unknown run-as application`, async () => {
      const h = harness();
      await expect(
        createVia({ h, via, def: definition({}), runAs: "ghost" }),
      ).rejects.toThrow('Service account "ghost" does not exist.');
      expect(h.inner.calls).toEqual([]);
    });

    it(`${via}: rejects an invalid step config on update`, async () => {
      const h = harness();
      const id = await createVia({ h, via, def: definition({}) });
      await expect(
        updateVia({ h, via, id, def: definition({ url: 42 }) }),
      ).rejects.toThrow(/actions\.0\.config\.url/);
      expect(h.inner.calls.map((c) => c.op)).toEqual(["create"]);
    });
  }

  it("the kind's validate hook reports what the write path rejects", async () => {
    const h = harness();
    const issues = await h.kind.validate!({
      entity: manifest({ def: definition({ url: 42 }), runAs: "ghost" }),
    });
    expect(issues).toEqual([
      expect.objectContaining({ path: "actions.0.config.url" }),
      expect.objectContaining({ message: 'Service account "ghost" does not exist.' }),
    ]);
    expect(
      await h.kind.validate!({ entity: manifest({ def: definition({}) }) }),
    ).toEqual([]);
  });

  it("GitOps never deletes a row it does not manage", async () => {
    const h = harness();
    const id = await createVia({ h, via: "router", def: definition({}) });
    await deleteVia({ h, via: "gitops", id });
    expect(h.inner.rows.has(id)).toBe(true);
    expect(h.deletedHook).toEqual([]);
  });
});

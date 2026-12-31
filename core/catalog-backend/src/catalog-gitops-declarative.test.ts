import { describe, expect, it, mock } from "bun:test";
import { createEntityKindRegistry } from "@checkstack/gitops-backend";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import { registerCatalogGitOpsKinds } from "./catalog-gitops-register";
import type { CatalogWriteService } from "./services/catalog-writes";

/**
 * GitOps is DECLARATIVE: the manifest is the whole truth, so an optional field
 * that is absent from it must CLEAR the stored value on update, never leave
 * the previous one in place. (An absent field reaching the write layer as
 * `undefined` means "leave unchanged" there, which is the right semantics for
 * a PATCH but the wrong one for a sync.) These tests run the REAL kind
 * reconcilers against a recording write service.
 */

const context: ReconcileContext = {
  logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
  resolveEntityRef: async ({ entityName }) => `id-of-${entityName}`,
  resolveSecretsBySchema: async ({ value }) => ({ resolved: value, warnings: [] }),
};

function setup() {
  const updateSystem = mock(async (_args: unknown) => ({ id: "sys-1" }));
  const createSystem = mock(async (_args: unknown) => ({ id: "sys-new" }));
  const updateEnvironment = mock(async (_args: unknown) => ({ id: "env-1" }));
  const createEnvironment = mock(async (_args: unknown) => ({ id: "env-new" }));
  const addSystemToGroup = mock(async (_args: unknown) => {});
  const removeSystemFromGroup = mock(async (_args: unknown) => {});
  const setSystemEnvironments = mock(async (_args: unknown) => {});
  let currentGroups: Array<{ groupId: string }> = [{ groupId: "g-old" }];

  const writes = {
    updateSystem,
    createSystem,
    updateEnvironment,
    createEnvironment,
    addSystemToGroup,
    removeSystemFromGroup,
    setSystemEnvironments,
  } as unknown as CatalogWriteService;

  const kindRegistry = createEntityKindRegistry();
  registerCatalogGitOpsKinds({
    kindRegistry,
    getWrites: () => writes,
    getReads: () => ({ getGroupsForSystem: async () => currentGroups }),
  });
  const kind = (name: string) => {
    const found = kindRegistry.getKind({ apiVersion: CHECKSTACK_API_VERSION, kind: name });
    if (!found) throw new Error(`no kind ${name}`);
    return found;
  };
  const extension = (namespace: string) => {
    const found = kindRegistry
      .getExtensions({ apiVersion: CHECKSTACK_API_VERSION, kind: "System" })
      .find((ext) => ext.namespace === namespace);
    if (!found) throw new Error(`no extension ${namespace}`);
    return found;
  };
  return {
    kind,
    extension,
    updateSystem,
    createSystem,
    updateEnvironment,
    createEnvironment,
    addSystemToGroup,
    removeSystemFromGroup,
    setSystemEnvironments,
    setGroups: (groups: Array<{ groupId: string }>) => {
      currentGroups = groups;
    },
  };
}

const envelope = ({
  kind,
  metadata,
  spec = {},
}: {
  kind: string;
  metadata: Record<string, unknown>;
  spec?: Record<string, unknown>;
}) =>
  ({ apiVersion: CHECKSTACK_API_VERSION, kind, metadata, spec }) as never;

describe("GitOps System: an absent description clears the stored one", () => {
  it("passes description: null on update when metadata.description is gone", async () => {
    const t = setup();
    await t.kind("System").reconcile({
      entity: envelope({ kind: "System", metadata: { name: "api" } }),
      existingEntityId: "sys-1",
      context,
    });
    expect(t.updateSystem).toHaveBeenCalledWith({
      id: "sys-1",
      data: { name: "api", description: null, metadata: {} },
    });
  });

  it("keeps a present description on update", async () => {
    const t = setup();
    await t.kind("System").reconcile({
      entity: envelope({ kind: "System", metadata: { name: "api", description: "d" } }),
      existingEntityId: "sys-1",
      context,
    });
    expect(t.updateSystem).toHaveBeenCalledWith({
      id: "sys-1",
      data: { name: "api", description: "d", metadata: {} },
    });
  });

  it("creates without a description when none is authored (no null on create)", async () => {
    const t = setup();
    await t.kind("System").reconcile({
      entity: envelope({ kind: "System", metadata: { name: "api" } }),
      context,
    });
    expect(t.createSystem).toHaveBeenCalledWith({
      data: { name: "api", description: undefined, metadata: {} },
    });
  });
});

describe("GitOps Environment: an absent description clears the stored one", () => {
  it("passes description: null on update when metadata.description is gone", async () => {
    const t = setup();
    await t.kind("Environment").reconcile({
      entity: envelope({ kind: "Environment", metadata: { name: "prod" } }),
      existingEntityId: "env-1",
      context,
    });
    expect(t.updateEnvironment).toHaveBeenCalledWith({
      id: "env-1",
      data: { name: "prod", description: null, metadata: {} },
    });
  });
});

describe("GitOps System memberships: an explicit empty list is the desired (empty) set", () => {
  it("groups: [] removes every membership", async () => {
    const t = setup();
    await t.extension("groups").reconcile({
      entity: envelope({ kind: "System", metadata: { name: "api" } }),
      extensionSpec: [],
      entityId: "sys-1",
      context,
    } as never);
    expect(t.removeSystemFromGroup).toHaveBeenCalledWith({ groupId: "g-old", systemId: "sys-1" });
    expect(t.addSystemToGroup).not.toHaveBeenCalled();
  });

  it("environments: [] detaches every environment", async () => {
    const t = setup();
    await t.extension("environments").reconcile({
      entity: envelope({ kind: "System", metadata: { name: "api" } }),
      extensionSpec: [],
      entityId: "sys-1",
      context,
    } as never);
    expect(t.setSystemEnvironments).toHaveBeenCalledWith({
      systemId: "sys-1",
      environmentIds: [],
    });
  });
});

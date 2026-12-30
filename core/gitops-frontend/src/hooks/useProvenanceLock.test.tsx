import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { createRoutes, IaNodes, testPluginMetadata } from "@checkstack/common";
import { GitOpsApi, gitopsAccess, type Provenance } from "@checkstack/gitops-common";
import {
  cleanup,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { useProvenanceLock } from "./useProvenanceLock";
import { useProvenanceLocks } from "./useProvenanceLocks";

afterEach(() => cleanup());

const routes = createRoutes({
  plugin: { pluginId: "lockprobe" },
  mount: "/lockprobe",
  routes: { page: { path: "/", ia: { parent: IaNodes.settings, label: "Lock probe", icon: "Lock" } } },
});

function LockProbe() {
  const single = useProvenanceLock({ kind: "System", entityId: "sys-1" });
  const bulk = useProvenanceLocks();
  return (
    <p>
      {single.isLoading || bulk.isLoading
        ? "loading"
        : `single:${single.isLocked} bulk:${bulk.getLock({ kind: "System", entityId: "sys-1" }).isLocked}`}
    </p>
  );
}

/** A create page: no entity id yet, so nothing to look up. */
function NewEntityProbe() {
  const single = useProvenanceLock({ kind: "System", entityId: undefined });
  return <p>{single.isLoading ? "loading" : `new:${single.isLocked}`}</p>;
}

const probePlugin = createFrontendPlugin({
  metadata: testPluginMetadata({ pluginId: "lockprobe" }),
  routes: [{ route: routes.routes.page, gate: { signedIn: true }, element: <LockProbe /> }],
});

const newEntityPlugin = createFrontendPlugin({
  metadata: testPluginMetadata({ pluginId: "lockprobe" }),
  routes: [{ route: routes.routes.page, gate: { signedIn: true }, element: <NewEntityProbe /> }],
});

const synced: Provenance = {
  id: "prov-1",
  apiVersion: "checkstack.dev/v1",
  namespace: "checkstack.dev",
  kind: "System",
  entityName: "payments",
  entityId: "sys-1",
  providerId: "provider-1",
  repository: "acme/infra",
  filePath: "systems/payments.yaml",
  sourceUrl: null,
  lastSyncHash: "abc",
  status: "synced",
  errorMessage: null,
  warnings: [],
  lastSyncedAt: new Date(0),
  createdAt: new Date(0),
};

const gitopsApi = mockApi(GitOpsApi, {
  getProvenance: async () => synced,
  listSyncedProvenance: async () => ({ items: [synced], truncated: false }),
});

describe("provenance lock hooks", () => {
  it("never call the provenance lookups for a caller without the rule (team-only user)", async () => {
    const view = await renderPlugin({
      plugin: probePlugin,
      route: routes.routes.page,
      as: teamPersona({ manager: true }),
      apis: [gitopsApi],
    });
    expect(await view.findByText("single:false bulk:false")).toBeTruthy();
    const procedures = view.calls.map((call) => `${call.pluginId}.${call.procedure}`);
    expect(procedures).not.toContain("gitops.getProvenance");
    expect(procedures).not.toContain("gitops.listSyncedProvenance");
  });

  it("show the lock to a caller with the rule", async () => {
    const view = await renderPlugin({
      plugin: probePlugin,
      route: routes.routes.page,
      as: userPersona({ rules: [gitopsAccess.provenance.read.qualifiedId] }),
      apis: [gitopsApi],
    });
    expect(await view.findByText("single:true bulk:true")).toBeTruthy();
  });

  it("is not loading on a create page with no entity id, and never looks one up", async () => {
    const view = await renderPlugin({
      plugin: newEntityPlugin,
      route: routes.routes.page,
      as: userPersona({ rules: [gitopsAccess.provenance.read.qualifiedId] }),
      apis: [gitopsApi],
    });
    expect(await view.findByText("new:false")).toBeTruthy();
    const procedures = view.calls.map((call) => `${call.pluginId}.${call.procedure}`);
    expect(procedures).not.toContain("gitops.getProvenance");
  });

  it("lock a managed thing whatever its last sync did", async () => {
    const orphaned: Provenance = { ...synced, status: "orphaned" };
    const view = await renderPlugin({
      plugin: probePlugin,
      route: routes.routes.page,
      as: userPersona({ rules: [gitopsAccess.provenance.read.qualifiedId] }),
      apis: [
        mockApi(GitOpsApi, {
          getProvenance: async () => orphaned,
          listSyncedProvenance: async () => ({ items: [orphaned], truncated: false }),
        }),
      ],
    });
    expect(await view.findByText("single:true bulk:true")).toBeTruthy();
  });
});

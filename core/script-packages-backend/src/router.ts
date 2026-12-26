import { ORPCError } from "@orpc/server";
import {
  resolveActor,
  type SafeDatabase,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import type { RegistryTokenStore } from "./registry-token";
import {
  scriptPackagesContract,
  type AuditRunSummary,
} from "@checkstack/script-packages-common";
import type { ArchiveStorage } from "./blob-storage";
import type { SandboxPolicyService } from "./sandbox-policy";
import type { SandboxPolicy } from "@checkstack/common";
import {
  createPackageStore,
  createRegistryConfigStore,
  createSizeCapStore,
  createSatelliteStateStore,
  createAuditStore,
} from "./stores";
import { createInstallStateStore } from "./install-state-store";
import { resolveRegistryRequestConfig } from "./registry-request-config";
import {
  searchPackages as registrySearchPackages,
  getPackageVersions as registryGetPackageVersions,
  RegistryClientError,
} from "./registry-client";
import * as schema from "./schema";
import { withSatelliteNames } from "./satellite-sync-names";

export interface ScriptPackagesRouterDeps {
  db: SafeDatabase<typeof schema>;
  /** Reads archives out of the Storage platform (the satellite download path). */
  archives: Pick<ArchiveStorage, "findBlob">;
  logger: Logger;
  /** Trigger an install (elected). Provided by the plugin (wires the resolver). */
  triggerInstall(): Promise<{ started: boolean; reason?: string }>;
  /**
   * Run a vulnerability-audit pass on demand (elected via the installer
   * advisory lock; refuses while an install / migration / GC is in flight).
   * Provided by the plugin (wires the scanner + notification path).
   */
  triggerAudit(): Promise<AuditRunSummary>;
  /**
   * Registry auth-token store, backed by the secrets platform's internal
   * secrets. Provided by the plugin (which injects `internalSecretsRef`).
   */
  registryToken: RegistryTokenStore;
  /**
   * The GLOBAL script-sandbox policy service (single owning row). Powers the
   * admin `getSandboxPolicy` / `setSandboxPolicy` endpoints.
   */
  sandboxPolicy: SandboxPolicyService;
  /**
   * Called after a successful `setSandboxPolicy` with the resolved policy, so
   * the plugin can broadcast it to all connected satellites (push-on-change).
   * Provided by the plugin (wires the broadcast hook).
   */
  onSandboxPolicyChanged(policy: SandboxPolicy): Promise<void>;
  /**
   * Satellite id -> display name, fetched in one call through the satellite
   * plugin's API. Provided by the plugin (wires the satellite client).
   */
  listSatelliteNames(): Promise<ReadonlyMap<string, string>>;
}

export function createScriptPackagesRouter({
  db,
  archives,
  logger,
  triggerInstall,
  triggerAudit,
  registryToken,
  sandboxPolicy,
  onSandboxPolicyChanged,
  listSatelliteNames,
}: ScriptPackagesRouterDeps) {
  const packages = createPackageStore(db);
  const registry = createRegistryConfigStore(db);
  const sizeCap = createSizeCapStore(db);
  const satellites = createSatelliteStateStore(db);
  const installState = createInstallStateStore(db);
  const auditStore = createAuditStore(db);

  const os = implementContract(scriptPackagesContract);

  return os.router({
    // ─── Allowlist ────────────────────────────────────────────────────────
    listPackages: os.listPackages.handler(async () => ({
      items: await packages.list(),
    })),

    addPackage: os.addPackage.handler(async ({ input, context }) =>
      packages.upsert({
        name: input.name,
        version: input.version,
        addedBy: resolveActor(context.user).id ?? null,
      }),
    ),

    removePackage: os.removePackage.handler(async ({ input }) => {
      await packages.remove(input.name);
      return { success: true };
    }),

    setPackageEnabled: os.setPackageEnabled.handler(async ({ input }) =>
      packages.setEnabled({ name: input.name, enabled: input.enabled }),
    ),

    // ─── Registry autocomplete ────────────────────────────────────────────
    searchPackages: os.searchPackages.handler(async ({ input }) => {
      const reqConfig = await resolveRegistryRequestConfig({
        registry,
        registryToken,
        logger,
      });
      try {
        const items = await registrySearchPackages({
          registry: reqConfig,
          text: input.text,
        });
        return { items };
      } catch (error) {
        if (error instanceof RegistryClientError) {
          throw new ORPCError("BAD_GATEWAY", { message: error.message });
        }
        throw error;
      }
    }),

    getPackageVersions: os.getPackageVersions.handler(async ({ input }) => {
      const reqConfig = await resolveRegistryRequestConfig({
        registry,
        registryToken,
        logger,
      });
      try {
        return await registryGetPackageVersions({
          registry: reqConfig,
          name: input.name,
        });
      } catch (error) {
        if (error instanceof RegistryClientError) {
          throw new ORPCError("BAD_GATEWAY", { message: error.message });
        }
        throw error;
      }
    }),

    // ─── Registry config ──────────────────────────────────────────────────
    getRegistryConfig: os.getRegistryConfig.handler(async () => registry.get()),

    setRegistryConfig: os.setRegistryConfig.handler(async ({ input }) => {
      // Store the token (if provided) in the secrets platform's internal
      // secrets and persist the stable marker as the "secret ref".
      // `undefined` leaves the existing token; "" clears it.
      let authSecretRef: string | null | undefined;
      if (input.authToken !== undefined) {
        if (input.authToken.length > 0) {
          authSecretRef = await registryToken.store(input.authToken);
        } else {
          await registryToken.clear();
          authSecretRef = null;
        }
      }
      await registry.set({
        registryUrl: input.registryUrl,
        scopedRegistries: input.scopedRegistries,
        ignoreScripts: input.ignoreScripts,
        authSecretRef,
      });
      return registry.get();
    }),

    // ─── Install ──────────────────────────────────────────────────────────
    installNow: os.installNow.handler(async () => triggerInstall()),

    getSizeCapConfig: os.getSizeCapConfig.handler(async () => sizeCap.get()),
    setSizeCapConfig: os.setSizeCapConfig.handler(async ({ input }) => {
      await sizeCap.set(input);
      return sizeCap.get();
    }),

    // ─── Vulnerability audit ──────────────────────────────────────────────
    getAuditState: os.getAuditState.handler(async () => {
      const state = await auditStore.getState();
      const advisories = state.lockfileHash
        ? await auditStore.advisoriesForHash(state.lockfileHash)
        : [];
      return { state, advisories };
    }),

    auditNow: os.auditNow.handler(async () => triggerAudit()),

    // ─── Per-host status ──────────────────────────────────────────────────
    listSatelliteSyncState: os.listSatelliteSyncState.handler(async () => ({
      items: await withSatelliteNames({
        items: await satellites.list(),
        listSatelliteNames,
      }),
    })),

    reportSatelliteSyncState: os.reportSatelliteSyncState.handler(
      async ({ input }) => {
        await satellites.report(input);
        return { success: true };
      },
    ),

    // ─── Global sandbox policy (admin-only) ───────────────────────────────
    getSandboxPolicy: os.getSandboxPolicy.handler(async () =>
      sandboxPolicy.read(),
    ),

    setSandboxPolicy: os.setSandboxPolicy.handler(async ({ input }) => {
      const resolved = await sandboxPolicy.write(input);
      // Push-on-change: relay the new policy to all connected satellites. The
      // broadcast is best-effort liveness; satellites re-pull on (re)connect.
      await onSandboxPolicyChanged(resolved);
      return resolved;
    }),

    // ─── Authoring / runtime ──────────────────────────────────────────────
    getInstallState: os.getInstallState.handler(async () => installState.load()),

    getManifest: os.getManifest.handler(async ({ input }) => {
      const state = await installState.load();
      if (state.lockfileHash !== input.lockfileHash) {
        // We only retain the current desired manifest; an older hash isn't
        // reconstructable. Return empty so the caller falls back to a full
        // pull against the current manifest.
        return { entries: [] };
      }
      return { entries: state.manifest };
    }),

    downloadBlob: os.downloadBlob.handler(async ({ input }) => {
      const bytes = await archives.findBlob({ integrity: input.integrity });
      if (!bytes) {
        throw notFound({
          what: "Blob",
          message: `Blob ${input.integrity} not found in storage.`,
        });
      }
      return {
        integrity: input.integrity,
        data: Buffer.from(bytes).toString("base64"),
        sizeBytes: bytes.byteLength,
      };
    }),
  });
}

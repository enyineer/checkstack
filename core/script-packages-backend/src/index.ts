import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";
import { storageRoutes } from "@checkstack/storage-common";
import { legacyApi } from "./legacy-api";
import { notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend-api";
import path from "node:path";
import {
  runUpgradeStep, createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import { SatelliteApi } from "@checkstack/satellite-common";
import { createScriptPackagesNotificationAccessResolver } from "./notification-access";
import {
  createRegistryTokenStore,
  migrateRegistryTokenToPlatform,
} from "./registry-token";
import {
  pluginMetadata,
  scriptPackagesAccess,
  scriptPackagesCapabilities,
  scriptSandboxAccess,
  scriptPackagesRoutes,
  scriptPackagesContract,
  SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL,
  scriptPackagesSettingsPage,
} from "@checkstack/script-packages-common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute } from "@checkstack/common";
import type { SandboxPolicy } from "@checkstack/common";
import {
  alertTypeToRecord,
  NotificationApi,
  targetToRegistration,
} from "@checkstack/notification-common";
import type { InferClient } from "@checkstack/common";
import { deferProblemKind, problemKindExtensionPoint } from "@checkstack/problems-backend-api";
import {
  scriptPackagesTarget,
  scriptPackageVulnerabilityAlertType,
  scriptPackageVulnerabilityProblem,
} from "@checkstack/script-packages-common";
import { buildVulnerabilityProblemDispatch, reportVulnerabilityProblems } from "./problems";
import { extractErrorMessage } from "@checkstack/common";
import { auditJob } from "./jobs";
import { storageServiceRef } from "@checkstack/storage-backend-api";
import {
  createArchiveStorage,
  SCRIPT_PACKAGES_NAMESPACE,
} from "./blob-storage";
import {
  createLegacyPostgresReader,
  createLegacyS3Reader,
  importLegacyBlobs,
  importLegacyBlobsOnce,
} from "./legacy-blob-import";
import { resolveScriptPackagesDir, storePaths } from "./data-dir";
import {
  createPackageStore,
  createRegistryConfigStore,
  createSizeCapStore,
  createBlobIndexStore,
  createLockfileHistoryStore,
  createAuditStore,
} from "./stores";
import { createAuditRunner } from "./audit-runner";
import { createAuditScanner } from "./audit-scanner";
import {
  createInstallStateStore,
  createInstallerLock,
} from "./install-state-store";
import { runInstallNow } from "./install-controller";
import { createCentralResolver } from "./resolver";
import { resolveRegistryRequestConfig } from "./registry-request-config";
import { createReconcileFsDeps } from "./reconcile-fs";
import { packageSync } from "./package-sync";
import { reconcileToHash } from "./reconciler";
import { createScriptPackageRootService } from "./resolution-root";
import { scriptPackageRootRef } from "@checkstack/script-packages-backend-api";
import { serializeCalls } from "./serialize";
import { convergeOnStartup } from "./reconcile-self-heal";
import {
  DEFAULT_BLOB_GC_RETAIN_PREVIOUS,
  scriptPackagesChangedHook,
  sandboxPolicyChangedHook,
} from "@checkstack/script-packages-common";
import {
  createSandboxPolicyService,
  registerScriptPackagesSandboxProvider,
} from "./sandbox-policy";
import { logSandboxStartupReadiness } from "./sandbox-startup-log";
import { createScriptPackagesRouter } from "./router";
import { createTypeClosureHttpHandler } from "./type-acquisition-route";
import { createSdkTypesHttpHandler } from "./sdk-types-route";
import {
  TYPE_ACQUISITION_PATH_PREFIX,
  SDK_TYPES_PATH_PREFIX,
} from "@checkstack/script-packages-common";
import {
  SDK_EDITOR_BUNDLE_DTS,
  SDK_RELEASE_VERSION,
} from "@checkstack/sdk/editor-bundle";
import * as schema from "./schema";

// Late-bound hook emitters. `emitHook` only exists from afterPluginsReady on,
// while the installer / policy handler are wired earlier in init. Pod-local
// closures, never queryable current state, so they are scale-safe (mirrors
// healthcheck-backend's `storedEmitHook`).
//
// Set in `afterPluginsReady` (the only phase where `emitHook` exists) and
// called by the installer (wired in `init`) after a successful install.
let storedEmitChanged: ((lockfileHash: string) => Promise<void>) | undefined;
// Set in `afterPluginsReady` (where `emitHook` exists) and called by the
// `setSandboxPolicy` handler (wired in `init`) after a successful policy write,
// so core instances broadcast the new policy to their satellites. A write
// before then still persists durably; satellites pick it up on next connect.
let storedEmitSandboxPolicyChanged:
  | ((policy: SandboxPolicy) => Promise<void>)
  | undefined;

// Scripts wait for the packages from init until the sync below has ended.
let finishStartupSync: (() => void) | undefined;

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // ─── Problems: "Script package vulnerability" ───────────────────────────
    // Every audit pass reports its findings; the problems platform owns the
    // lifecycle and the de-dup, and calls `notify` from its outbox (managers
    // hear about it without a follow). notification-backend depends on this
    // plugin, so the follow target and alert type are registered over RPC.
    let problemNotifications: InferClient<typeof NotificationApi> | undefined;
    const vulnerabilityProblems = deferProblemKind({ kind: scriptPackageVulnerabilityProblem,
        notify: async (context) => {
          if (!problemNotifications) {
            throw new Error("Notification client not ready yet; the outbox retries");
          }
          await problemNotifications.notifyFollowers(
            buildVulnerabilityProblemDispatch({ context }),
          );
        },
      });

    env.registerCapabilities(Object.values(scriptPackagesCapabilities));

    env.registerInit({
      clients: {
        notification: NotificationApi,
        auth: AuthApi,
        satellite: SatelliteApi,
      },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        signalService: coreServices.signalService,
        auth: coreServices.auth,
        advisoryLock: coreServices.advisoryLock,
        settings: coreServices.settings,
        secrets: coreServices.secrets,
        storage: storageServiceRef,
      },
      init: async ({
        clients: { auth: authClient, satellite: satelliteClient },
        logger,
        database,
        rpc,
        signalService,
        auth,
        advisoryLock,
        settings,
        secrets,
        storage,
      }) => {
        finishStartupSync = packageSync.begin();
        // Problem kinds are contributed from init (register() only declares).
        vulnerabilityProblems.registerOn({ extensionPoint: env.getExtensionPoint(problemKindExtensionPoint), logger });
        // The installed tree is one resource with no per-object grants: a
        // person hears about it with the script-packages read rule (audit
        // findings are read-level), a team channel while a current manager of
        // the team holds it.
        env.getExtensionPoint(notificationResourceAccessExtensionPoint).register(
          createScriptPackagesNotificationAccessResolver({ authClient }),
        );
        env.getExtensionPoint(upgradeNoticeExtensionPoint).register({
          id: "s3-variables-unused",
          since: "1.0.0",
          kind: "changed",
          label: "Script package archives moved out of your S3 bucket",
          body:
            "The archives were copied into Checkstack's own file storage, and the CHECKSTACK_SCRIPT_PACKAGES_S3_* variables are only read to do that. You can remove them. To keep files in S3, connect the bucket under Storage and move them there.",
          link: { label: "Storage", href: resolveRoute(storageRoutes.routes.home) },
          applies: async () => createLegacyS3Reader() !== undefined,
        });
        const { internal: internalSecrets } = secrets;
        logger.debug("📦 Initializing Script Packages Backend...");

        const storeRoot = resolveScriptPackagesDir();
        const packages = createPackageStore(database);
        const registry = createRegistryConfigStore(database);
        const registryToken = createRegistryTokenStore({ internalSecrets });
        const sizeCap = createSizeCapStore(database);
        const blobIndex = createBlobIndexStore(database);
        const lockfileHistory = createLockfileHistoryStore(database);
        const installState = createInstallStateStore(database);
        const installerLock = createInstallerLock(advisoryLock);

        env.registerService({
          ref: scriptPackageRootRef,
          impl: createScriptPackageRootService({
            storeRoot,
            hostLabel: "central backend",
            configuredHash: async () => {
              const state = await installState.load();
              return state.lockfileHash;
            },
          }),
        });

        // Package archives live in the Storage platform (namespace
        // `script-packages`, small class). The platform's clean-up asks which
        // archives are still referenced: those of the current install and the
        // previous N (kept for rollback). When in doubt it retains.
        const archives = createArchiveStorage({ storage, blobIndex });
        storage.registerNamespace({
          id: SCRIPT_PACKAGES_NAMESPACE,
          sizeClass: "small",
          label: "Script packages",
          description: "Package archives that scripts import (one per package version).",
          listReferenced: async () => {
            const current = await installState.load();
            const history = await lockfileHistory.recent(
              DEFAULT_BLOB_GC_RETAIN_PREVIOUS + 1,
            );
            const manifests = [...history];
            if (current.lockfileHash && current.manifest.length > 0) {
              manifests.push(current.manifest);
            }
            return archives.referencedSha256({ manifests });
          },
        });

        // Vulnerability-audit trigger: shared by the admin `auditNow` RPC and
        // the scheduled recurring job. Holds the installer lock for the pass
        // (mutually exclusive with installs). Reuses the
        // installer's registry/`.npmrc` resolution so audit + install never
        // drift, and records advisories to the plugin's own Postgres tables
        // (cluster-wide source of truth; the on-disk tree is pod-local).
        const auditStore = createAuditStore(database);
        const triggerAudit = createAuditRunner({
          installerLock,
          auditStore,
          loadCurrent: async () => {
            const state = await installState.load();
            const reg = await registry.get();
            const list = await packages.list();
            return {
              lockfileHash: state.lockfileHash,
              packages: list.map((p) => ({
                name: p.name,
                version: p.version,
                enabled: p.enabled,
              })),
              ignoreScripts: reg.ignoreScripts,
            };
          },
          scan: async ({ packages: pkgs, ignoreScripts }) => {
            const reqConfig = await resolveRegistryRequestConfig({
              registry,
              registryToken,
              logger,
            });
            const paths = storePaths(storeRoot);
            const scanner = createAuditScanner({
              scratchDir: path.join(paths.root, ".audit-scratch"),
              // Same shared cache the installer's resolver uses, so the audit
              // reuses already-fetched packages instead of re-downloading.
              cacheDir: paths.cache,
              registry: {
                registryUrl: reqConfig.registryUrl,
                scopedRegistries: reqConfig.scopedRegistries,
                authToken: reqConfig.authToken,
              },
            });
            return scanner.scan({
              packages: pkgs.map((p) => ({
                name: p.name,
                version: p.version,
                enabled: p.enabled,
              })),
              ignoreScripts,
            });
          },
          reportFindings: (input) =>
            reportVulnerabilityProblems({ handle: vulnerabilityProblems, ...input }),
          emitCompleted: async ({ lockfileHash, total }) => {
            await signalService.broadcast({
              signal: SCRIPT_PACKAGES_AUDIT_COMPLETED_SIGNAL,
              payload: { lockfileHash, total },
            });
          },
          logger,
        });

        // Build the install orchestration. The resolver + active blob store
        // are resolved lazily at install time so config/registry changes
        // and store-plugin registration order don't matter.
        const triggerInstall = async () => {
          // Same registry + token resolution the live registry-client RPCs
          // use (shared helper) so the install and autocomplete paths can
          // never drift on how they talk to the registry.
          const reqConfig = await resolveRegistryRequestConfig({
            registry,
            registryToken,
            logger,
          });
          const reg = await registry.get();
          const paths = storePaths(storeRoot);
          const resolver = createCentralResolver({
            scratchDir: path.join(paths.root, ".install-scratch"),
            cacheDir: paths.cache,
            registry: {
              registryUrl: reqConfig.registryUrl,
              scopedRegistries: reqConfig.scopedRegistries,
              authToken: reqConfig.authToken,
            },
          });
          return runInstallNow({
            installState,
            installerLock,
            resolver,
            blobStore: archives.publisher,
            blobIndex,
            loadInstallInputs: async () => ({
              packages: await packages.list(),
              ignoreScripts: reg.ignoreScripts,
            }),
            sizeCap: () => sizeCap.get(),
            recordHistory: async ({ lockfileHash, manifest }) => {
              await lockfileHistory.record({ lockfileHash, manifest });
              // Keep only the window the clean-up retains (current + previous N).
              await lockfileHistory.pruneOlderThan(DEFAULT_BLOB_GC_RETAIN_PREVIOUS + 1);
            },
            emitChanged: async ({ lockfileHash }) => {
              await storedEmitChanged?.(lockfileHash);
            },
            logger,
          });
        };

        // GLOBAL sandbox policy: the single owning row lives in THIS plugin's
        // settings store (shared Postgres, NOT pod-local). script-packages is
        // the single source of truth — it registers the one process-wide policy
        // provider that every script runner on this pod resolves through, so
        // both script plugins read the identical value (no more last-writer-wins
        // across two plugin-scoped rows). The runners FAIL CLOSED if this read
        // throws, so a transient DB error never widens the sandbox.
        const sandboxPolicy = createSandboxPolicyService({
          settings,
        });
        registerScriptPackagesSandboxProvider({ service: sandboxPolicy });

        // One-time, per-pod startup observability for the script sandbox: the
        // host readiness banner AND the capability/effective-enforcement line
        // for the configured global default. Both surfaces are emitted here, in
        // process, by the single policy owner — the policy is read through the
        // in-process `sandboxPolicy.read()` closure with NO RPC. This replaces
        // the old per-script-plugin `getSandboxPolicy` RPC log, which 404'd when
        // a script plugin's init ran before this plugin had mounted its router.
        // Best-effort: never throws, never relaxes enforcement.
        await logSandboxStartupReadiness({
          logger,
          readPolicy: () => sandboxPolicy.read(),
        });

        const router = createScriptPackagesRouter({
          db: database,
          archives,
          logger,
          triggerInstall,
          triggerAudit,
          registryToken,
          sandboxPolicy,
          // Push-on-change: broadcast the new policy to all connected
          // satellites via the cluster-wide hook (each pod fans it out to its
          // own satellites). No-op until `afterPluginsReady` wires `emitHook`;
          // the durable row + connect-time relay are the backstop.
          onSandboxPolicyChanged: async (policy) => {
            await storedEmitSandboxPolicyChanged?.(policy);
          },
          // One list call resolves every row's name (no per-row lookup).
          listSatelliteNames: async () => {
            const { satellites } = await satelliteClient.listSatellites();
            return new Map(satellites.map((s) => [s.id, s.name]));
          },
        });
        rpc.registerRouter({ router, contract: scriptPackagesContract, legacyApi });

        // Raw, HTTP-cacheable route for editor lazy ATA (package `.d.ts`
        // closures). Served outside oRPC so the response can carry
        // `Cache-Control` (oRPC procedures here can't set response headers).
        // Mounted at `/api/script-packages/types/:hash/:specifier`.
        rpc.registerHttpHandler({
          handler: createTypeClosureHttpHandler({
            auth,
            getLockfileHash: async () => {
              const state = await installState.load();
              return state.lockfileHash;
            },
            storeRoot,
            logger,
          }),
          path: TYPE_ACQUISITION_PATH_PREFIX,
        }
        );

        // Raw, HTTP-cacheable route serving the running release's generated
        // @checkstack/sdk editor bundle for the in-app script editor. Keyed by
        // the running release version so a deployment upgrade refreshes the
        // editor's SDK types (never stale); mismatched version -> 409.
        // Mounted at `/api/script-packages/sdk-types/:releaseVersion`.
        rpc.registerHttpHandler({
          handler: createSdkTypesHttpHandler({
            auth,
            getReleaseVersion: () => SDK_RELEASE_VERSION,
            getSdkBundle: () => SDK_EDITOR_BUNDLE_DTS,
            logger,
          }),
          path: SDK_TYPES_PATH_PREFIX,
        }
        );

        // Register the "Script packages" and "Script safety" navigation
        // commands in the command palette so both sidebar destinations are
        // reachable from Cmd+K.
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          settings: { pages: [scriptPackagesSettingsPage] },
          commands: [
            {
              id: "settings",
              label: "Script packages",
              subtitle: "Choose the npm packages scripts may import and install them",
              icon: "Package",
              route: resolveRoute(scriptPackagesRoutes.routes.settings),
              gate: { anyRule: [scriptPackagesAccess.manage] },
            },
            {
              id: "sandbox",
              label: "Script safety",
              subtitle: "What scripts may reach, see and use on the server",
              icon: "ShieldCheck",
              route: resolveRoute(scriptPackagesRoutes.routes.sandbox),
              gate: { anyRule: [scriptSandboxAccess.manage] },
            },
          ],
        });

        logger.debug("✅ Script Packages Backend initialized.");
        return { registryToken, archives, storage, triggerInstall, triggerAudit };
      },

      afterPluginsReady: async ({
        clients: { notification },
        logger,
        database,
        onHook,
        emitHook,
        advisoryLock,
        initResult,
      }) => {
        const { registryToken, archives, triggerInstall, triggerAudit } =
          initResult;
        problemNotifications = notification;
        try {
          await notification.registerNotificationTarget(
            targetToRegistration(scriptPackagesTarget),
          );
          await notification.registerAlertType(
            alertTypeToRecord(scriptPackageVulnerabilityAlertType),
          );
        } catch (error) {
          logger.warn(
            `Script packages: registering the vulnerability alert type failed: ${extractErrorMessage(error)}`,
          );
        }
        const storeRoot = resolveScriptPackagesDir();
        const installState = createInstallStateStore(database);
        const installerLock = createInstallerLock(advisoryLock);
        const blobIndex = createBlobIndexStore(database);

        // One-time, idempotent, parity-verified migration of a legacy
        // inline-ciphertext registry token onto the secrets platform's
        // internal secrets. No-op once migrated (column holds the marker)
        // or when no token is set. Never drops the legacy value until the
        // platform copy reads back identically.
        if (registryToken) {
          await runUpgradeStep({
            name: "Moving the script package registry token into the secret store",
            logger,
            run: async () => {
              const registry = createRegistryConfigStore(database);
              const currentRef = await registry.authSecretRef();
              const reg = await registry.get();
              const outcome = await migrateRegistryTokenToPlatform({
                currentRef,
                tokenStore: registryToken,
                rewrite: async (marker) => {
                  await registry.set({
                    registryUrl: reg.registryUrl,
                    scopedRegistries: reg.scopedRegistries,
                    ignoreScripts: reg.ignoreScripts,
                    authSecretRef: marker,
                  });
                },
              });
              if (outcome === "migrated") {
                logger.debug(
                  "🔐 Migrated script-package registry token onto the secrets platform.",
                );
              }
            },
          });
        }

        // One-time import of package archives stored before the Storage
        // platform (Postgres or env-configured S3). Elected under the installer
        // lock so one pod does it while the others wait; idempotent, never deletes the old data. It
        // runs BEFORE the startup converge below so an imported archive is
        // used instead of a needless reinstall.
        await runUpgradeStep({
          name: "Moving script package archives into Storage",
          logger,
          run: async ({ isRetry }) => {
            await importLegacyBlobsOnce({
              listLegacy: () => blobIndex.listLegacy(),
              tryLock: () => installerLock.tryInstallerLock(),
              importRows: ({ rows }) =>
                importLegacyBlobs({
                  rows,
                  readers: {
                    postgres: createLegacyPostgresReader({ db: database }),
                    s3: createLegacyS3Reader(),
                  },
                  storage: initResult.storage,
                  markImported: (args) => blobIndex.markImported(args),
                  logger: {
                    debug: (message) => logger.debug(message),
                    warn: (message) => logger.warn(message),
                  },
                }),
            });
            // The start below has gone on without them: converge again.
            if (!isRetry) return;
            const { lockfileHash, manifest } = await installState.load();
            if (lockfileHash) await reconcileLocal({ lockfileHash, manifest });
          },
        });

        // Let the installer (in init's triggerInstall) emit the hook.
        storedEmitChanged = async (lockfileHash: string) => {
          await emitHook({
            hook: scriptPackagesChangedHook,
            payload: { lockfileHash },
          });
        };

        // Let the `setSandboxPolicy` handler (in init's router) broadcast the
        // new global policy cluster-wide; each core pod's broadcast subscriber
        // (in satellite-backend) pushes it to its own connected satellites.
        storedEmitSandboxPolicyChanged = async (policy) => {
          await emitHook({
            hook: sandboxPolicyChangedHook,
            payload: { policy },
          });
        };

        // Reconcile this instance to a desired hash using the shared blob
        // store (delta pull from whichever backend holds each blob).
        const reconcileLocal = serializeCalls(async (input: {
          lockfileHash: string;
          manifest: Awaited<ReturnType<typeof installState.load>>["manifest"];
        }) => {
          const deps = createReconcileFsDeps({
            storeRoot,
            logger,
            fetchBlob: (input) => archives.fetchBlob(input),
          });
          await packageSync.track({
            work: reconcileToHash({
              lockfileHash: input.lockfileHash,
              manifest: input.manifest,
              deps,
            }),
          });
        });

        // Broadcast subscription: EVERY core instance reconciles on change
        // (the deliberate inverse of installer-election). Best-effort
        // liveness; the startup backstop below guarantees convergence.
        onHook({
          hook: scriptPackagesChangedHook,
          listener: async ({ lockfileHash }) => {
            const state = await installState.load();
            if (state.lockfileHash === lockfileHash) {
              await reconcileLocal({ lockfileHash, manifest: state.manifest });
            }
          },
          options: { mode: "broadcast" },
        });

        // Startup backstop: converge to the durable desired hash regardless
        // of whether this pod ever saw the broadcast. Idempotent (no-op when
        // already at the hash).
        try {
          const reconcileFromState = async () => {
            const state = await installState.load();
            if (state.lockfileHash && state.status === "ready") {
              await reconcileLocal({
                lockfileHash: state.lockfileHash,
                manifest: state.manifest,
              });
            }
          };
          await convergeOnStartup({
            loadStatus: async () => {
              const state = await installState.load();
              return {
                status: state.status,
                hasLockfile: Boolean(state.lockfileHash),
              };
            },
            reconcile: reconcileFromState,
            reinstall: async () =>
              await triggerInstall(),
            logger,
          });
        } catch (error) {
          logger.error(
            `Startup script-package reconcile failed: ${extractErrorMessage(error)}`,
          );
        } finally {
          finishStartupSync?.();
        }

        // Scheduled recurring vulnerability audit: run `bun audit` against the
        // installed tree, persist advisories (cluster-wide source of truth),
        // and notify `script-packages.manage` holders about newly-appeared /
        // escalated advisories. The trigger (built in `init`) holds the
        // installer advisory lock for the pass, so exactly one pod audits at a
        // time and it is mutually exclusive with installs.
        // Runs daily (an admin-configurable interval is a follow-up).
        if (triggerAudit) {
          env.registerJob({
            ...auditJob,
            run: async ({ logger: jobLogger }) => {
              const summary = await triggerAudit();
              if (summary.ran) {
                jobLogger.debug(
                  `Scheduled audit: ${summary.total} advisor(ies), ${summary.notified} notified.`,
                );
              } else {
                jobLogger.debug(
                  `Scheduled audit skipped: ${summary.reason ?? "unknown"}.`,
                );
              }
            },
          });
        }

        logger.debug("✅ Script Packages Backend afterPluginsReady complete.");
      },
    });
  },
});

// ─── Public surface ──────────────────────────────────────────────────────

export {
  resolveDataDir,
  resolveScriptPackagesDir,
  storePaths,
} from "./data-dir";
export {
  buildDependencies,
  buildStorePackageJson,
  computeLockfileHash,
  sortManifest,
} from "./lockfile";
export { renderNpmrc, type NpmrcInput } from "./npmrc";
export {
  resolveRegistryRequestConfig,
  type RegistryRequestConfig,
} from "./registry-request-config";
export {
  searchPackages,
  getPackageVersions,
  registryUrlForName,
  RegistryClientError,
  type PackageSearchResult,
} from "./registry-client";
export { parseBunLock, splitSpec } from "./parse-bun-lock";
export {
  createInstallStateStore,
  createInstallerLock,
  type InstallStateStore,
  type InstallerLock,
} from "./install-state-store";
export {
  performInstall,
  type BlobIndex,
  type BlobPublisher,
  type InstallResult,
  type Resolver,
  type ResolvedPackage,
} from "./install-service";
export { evaluateSizeCap, type SizeCapVerdict } from "./size-cap";
export { packDir, unpackInto } from "./cache-archive";
export {
  blobSha256,
  verifyBlobSha256,
  BlobIntegrityError,
  BlobUnavailableError,
} from "./blob-hash";
export { packageSync } from "./package-sync";
export { computeMissingBlobs } from "./reconcile-diff";
export { atomicSymlinkSwap, readCurrentTarget } from "./atomic-symlink";
export {
  reconcileToHash,
  type ReconcileDeps,
  type ReconcileResult,
} from "./reconciler";
export {
  createSandboxPolicyService,
  registerScriptPackagesSandboxProvider,
  type SandboxPolicyService,
} from "./sandbox-policy";
export {
  logSandboxStartupReadiness,
  type SandboxStartupLogger,
} from "./sandbox-startup-log";
export {
  createCentralResolver,
  type CentralResolverOptions,
} from "./resolver";
export { createReconcileFsDeps } from "./reconcile-fs";
export { findCacheEntry, type CacheEntryLocation } from "./cache-layout";
export {
  resolvePackageTypeClosure,
  typesPackageDirName,
  extractReferences,
} from "./package-types";
export { createTypeClosureHttpHandler } from "./type-acquisition-route";
export {
  createSdkTypesHttpHandler,
  SDK_BUNDLE_VIRTUAL_PATH,
} from "./sdk-types-route";
export {
  resolveResolutionRoot,
  resolveResolutionRootFromStore,
  createScriptPackageRootService,
} from "./resolution-root";
export {
  runInstallNow,
  type InstallControllerDeps,
  type InstallOutcome,
} from "./install-controller";
export { sweepTreeGc, type TreeGcResult } from "./tree-gc";
export {
  createLockfileHistoryStore,
  createAuditStore,
  type AuditStore,
} from "./stores";
export {
  parseBunAudit,
  countBySeverity,
  meetsThreshold,
  type ParseAuditResult,
} from "./audit-parse";
export {
  advisoryKey,
  reportVulnerabilityProblems,
  type VulnerabilityReportSummary,
} from "./problems";
export {
  createAuditScanner,
  type AuditScanner,
  type AuditScannerOptions,
  type AuditScanResult,
  type SpawnFn,
} from "./audit-scanner";
export { createAuditRunner, type AuditRunnerDeps } from "./audit-runner";
export * as schema from "./schema";

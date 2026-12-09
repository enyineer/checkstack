import { z } from "zod";
import {
  createClientDefinition,
  proc,
  sandboxPolicySchema,
  ResourceIdSchema,
} from "@checkstack/common";
import { scriptPackagesAccess, scriptSandboxAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  AuditReportSchema,
  AuditRunSummarySchema,
  BlobGcStateSchema,
  BlobGcSummarySchema,
  GetPackageVersionsInputSchema,
  GetPackageVersionsOutputSchema,
  InstallStateSchema,
  ManifestEntrySchema,
  PackageNameSchema,
  PackageSpecSchema,
  PackageVersionSchema,
  RegistryConfigSchema,
  SatelliteSyncStateSchema,
  SearchPackagesInputSchema,
  SearchPackagesOutputSchema,
  SetRegistryConfigInputSchema,
  SizeCapConfigSchema,
  StorageConfigSchema,
} from "./schemas";

/**
 * Script-packages RPC contract.
 *
 * Changing endpoints (and the registry-facing search) are gated by the
 * dedicated `script-packages.manage` permission (install-time RCE /
 * supply-chain vector). Everything that only reads state (the allowlist,
 * install state, registry and storage settings WITHOUT any token, audit
 * findings, satellite sync) is gated by `script-packages.read`, so a viewer
 * sees the settings page read-only and editors and reconcilers can use the
 * manifest and blobs.
 *
 * NOTE: package-type IntelliSense is NOT an RPC procedure. It is served as
 * a raw, HTTP-cacheable route (`GET /api/script-packages/types/:hash/:spec`)
 * so the browser can cache each closure per-install via `Cache-Control`;
 * see `createTypeClosureHttpHandler` in `script-packages-backend`.
 */
export const scriptPackagesContract = {
  // ─── Allowlist (manage) ────────────────────────────────────────────────

  listPackages: proc({
    ai: {
      effect: "read",
      description:
        "List the npm packages allowed for use in scripts, with pinned versions and enabled state.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(z.object({ items: z.array(PackageSpecSchema) })),

  addPackage: proc({
    ai: {
      effect: "mutate",
      description:
        "Add an npm package at a pinned version to the script allowlist. It becomes available to scripts after {{tool:script-packages.installNow}} runs.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(
      z.object({
        name: PackageNameSchema.describe("npm package name."),
        version: PackageVersionSchema.describe("Exact version to pin, e.g. 4.17.21."),
      }),
    )
    .output(PackageSpecSchema),

  removePackage: proc({
    ai: {
      effect: "destructive",
      description:
        "Remove a package from the script allowlist. Scripts that import it will fail. Find names with {{tool:script-packages.listPackages}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .route({ method: "DELETE" })
    .input(z.object({ name: PackageNameSchema }))
    .output(z.object({ success: z.boolean() })),

  setPackageEnabled: proc({
    ai: {
      effect: "mutate",
      description:
        "Enable or disable an allowlisted package without removing it. Find names with {{tool:script-packages.listPackages}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(
      z.object({
        name: PackageNameSchema.describe("npm package name."),
        enabled: z.boolean().describe("true enables the package, false disables it."),
      }),
    )
    .output(PackageSpecSchema),

  // ─── Registry autocomplete (manage) ────────────────────────────────────

  /**
   * Live package-name search against the configured registry, backend-proxied
   * (the registry may be private with a server-side-only token, and browsers
   * can't reach arbitrary registries due to CORS). Gated by `manage` like the
   * other registry endpoints.
   */
  searchPackages: proc({
    ai: {
      effect: "read",
      description:
        "Search the configured npm registry for package names to add to the allowlist.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(SearchPackagesInputSchema)
    .output(SearchPackagesOutputSchema),

  /**
   * Fetch published versions (newest-first) + dist-tags for a package from
   * the configured registry. Backend-proxied for the same reasons as
   * `searchPackages`. The version list feeds the version field's suggestions.
   */
  getPackageVersions: proc({
    ai: {
      effect: "read",
      description:
        "List the published versions and dist-tags of a package from the configured registry, newest first. Use this to choose a version for {{tool:script-packages.addPackage}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(GetPackageVersionsInputSchema)
    .output(GetPackageVersionsOutputSchema),

  // ─── Registry config (manage) ──────────────────────────────────────────

  getRegistryConfig: proc({
    ai: {
      effect: "read",
      description:
        "Get the npm registry settings (URL, scoped registries, ignore-scripts). Reports only whether an auth token is set, never its value.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(RegistryConfigSchema),

  setRegistryConfig: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the npm registry URL, scoped registries, ignore-scripts toggle or auth token (write-only). Read {{tool:script-packages.getRegistryConfig}} first.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(SetRegistryConfigInputSchema)
    .output(RegistryConfigSchema),

  // ─── Install (manage) ──────────────────────────────────────────────────

  /**
   * Elect the installer (advisory lock), resolve the pinned allowlist,
   * publish new blobs, record the manifest, emit `script-packages.changed`.
   * Blocked while a storage migration is in flight.
   */
  installNow: proc({
    ai: {
      effect: "mutate",
      description:
        "Install the pinned allowlist now and publish the result to all hosts. Runs package resolution on the server and is refused while a storage migration is running.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  }).output(
    z.object({
      started: z.boolean(),
      /** Populated when the install was refused (e.g. migration in flight). */
      reason: z.string().optional(),
    }),
  ),

  getSizeCapConfig: proc({
    ai: {
      effect: "read",
      description:
        "Get the size limits applied to installed script packages.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(SizeCapConfigSchema),

  setSizeCapConfig: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the size limits applied to installed script packages. Read {{tool:script-packages.getSizeCapConfig}} first.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(SizeCapConfigSchema)
    .output(SizeCapConfigSchema),

  // ─── Storage (manage) ──────────────────────────────────────────────────

  getStorageConfig: proc({
    ai: {
      effect: "read",
      description:
        "Get which blob storage backend holds installed packages and its migration state.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(StorageConfigSchema),

  /** Registered blob-store backend ids available as migration targets. */
  listStorageBackends: proc({
    ai: {
      effect: "read",
      description:
        "List the blob storage backends available as migration targets.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(z.object({ backends: z.array(z.string()) })),

  setStorageBackend: proc({
    ai: {
      effect: "mutate",
      description:
        "Select the blob storage backend for installed packages without migrating existing blobs. Use {{tool:script-packages.migrateStorage}} to move existing data.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(
      z.object({
        backend: z
          .string()
          .min(1)
          .max(100)
          .describe("Storage backend id, from script-packages.listStorageBackends."),
      }),
    )
    .output(StorageConfigSchema),

  migrateStorage: proc({
    ai: {
      effect: "mutate",
      description:
        "Start migrating stored package blobs to another backend. Find target ids with {{tool:script-packages.listStorageBackends}}; check progress with {{tool:script-packages.getStorageMigrationState}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  })
    .input(
      z.object({
        target: z
          .string()
          .min(1)
          .max(100)
          .describe("Storage backend id to migrate to, from script-packages.listStorageBackends."),
      }),
    )
    .output(z.object({ started: z.boolean(), reason: z.string().optional() })),

  getStorageMigrationState: proc({
    ai: {
      effect: "read",
      description:
        "Get the progress and state of the package storage migration.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(StorageConfigSchema),

  // ─── Garbage collection (manage) ───────────────────────────────────────

  /**
   * Admin-triggered blob GC: prune content-addressed blobs no longer
   * referenced by any RETAINED lockfile manifest (current + the previous N),
   * older than the grace window. Refuses while an install or storage
   * migration is in flight (takes the installer-election advisory lock).
   * Returns a summary (candidates, deleted, bytes reclaimed).
   */
  gcBlobs: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete package blobs that no retained install references and that are older than the grace window, and report what was reclaimed. Refused while an install or migration is running.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  }).output(BlobGcSummarySchema),

  /** Last blob-GC run state (for the settings UI). */
  getBlobGcState: proc({
    ai: {
      effect: "read",
      description:
        "Get the result of the last package blob garbage collection run.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(BlobGcStateSchema),

  // ─── Vulnerability audit (manage) ──────────────────────────────────────

  /**
   * Current audit findings (all severities) plus the last-run summary, for
   * the settings UI. Reads from the plugin's own Postgres tables, so every
   * pod returns the same advisories regardless of which pod ran the audit.
   */
  getAuditState: proc({
    ai: {
      effect: "read",
      description:
        "Get the current vulnerability findings for installed script packages and the last audit summary.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(AuditReportSchema),

  /**
   * Run a vulnerability audit on demand: `bun audit --json` against the
   * current resolved tree, persist the advisories, and notify
   * `script-packages.manage` holders about newly-appeared / escalated
   * advisories at or above the notify threshold. Elected via the installer
   * advisory lock (refuses while an install / migration / GC holds it), so
   * `ran: false` with a `reason` means "retry later".
   */
  auditNow: proc({
    ai: {
      effect: "mutate",
      description:
        "Run a vulnerability audit of the installed packages now. Stores the findings and may notify admins about new or escalated advisories.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.manage],
  }).output(AuditRunSummarySchema),

  // ─── Per-host status (manage) ──────────────────────────────────────────

  listSatelliteSyncState: proc({
    ai: {
      effect: "read",
      description:
        "List which package lockfile each satellite has synced and whether it is pending, syncing, ready or in error.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  }).output(z.object({ items: z.array(SatelliteSyncStateSchema) })),

  /**
   * Persist a satellite's reconcile state. Called by satellite-backend
   * (server-side, on a `script_package_sync_state` WS report) so the admin
   * UI can show per-satellite sync status. Read-gated because it's an
   * internal server-to-server call, not a user mutation of managed config.
   */
  reportSatelliteSyncState: proc({
    docs: {
      summary: "Persist a satellite's package sync state (service callback)",
      description: "Called by the satellite backend when a satellite reports its reconcile state, so the admin UI can show per-satellite sync status.",
      sideEffects: [
        "Stores the reported lockfile hash and status for that satellite.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Internal server-to-server callback satellites use to report their reconcile state; it is not an operator action.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  })
    .input(
      z.object({
        satelliteId: ResourceIdSchema,
        lockfileHash: z.string().max(200).nullable(),
        status: z.enum(["pending", "syncing", "ready", "error"]),
        errorMessage: z.string().max(5000).optional(),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ─── Global sandbox policy (admin-only, dedicated permission) ───────────

  /**
   * Read the resolved, durable GLOBAL script-sandbox policy. This is the
   * SINGLE cluster-wide source of truth that every script runner (core +
   * satellite) enforces. Admin-only (`script-sandbox.manage`): the policy
   * reveals the cluster's exact egress / filesystem / privilege posture.
   *
   * Also called server-to-server by the script plugins' policy provider (so
   * every runner resolves the identical row) and by satellite-backend to relay
   * the policy to connected satellites - both authenticate as services with
   * the necessary access.
   */
  getSandboxPolicy: proc({
    ai: {
      effect: "read",
      description:
        "Get the global script sandbox policy (network egress, filesystem and privilege rules) that every script runner enforces.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptSandboxAccess.manage],
  }).output(sandboxPolicySchema),

  /**
   * Persist the GLOBAL script-sandbox policy. The input is treated as a PARTIAL
   * override merged over the shipped safe default, so loosening a single layer
   * does not silently reset the others. Returns the fully-resolved policy that
   * was stored. Admin-only (`script-sandbox.manage`). On success the backend
   * broadcasts the new policy to all connected satellites.
   */
  setSandboxPolicy: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the global script sandbox policy. The input is merged over the safe default and the resolved policy is returned. Loosening it widens what scripts may do; read {{tool:script-packages.getSandboxPolicy}} first.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [scriptSandboxAccess.manage],
  })
    .input(sandboxPolicySchema)
    .output(sandboxPolicySchema),

  // ─── Authoring / runtime (read) ────────────────────────────────────────

  getInstallState: proc({
    ai: {
      effect: "read",
      description:
        "Get the installed script package inventory (names, versions and lockfile hash).",
    },
    operationType: "query",
    userType: "authenticated",
    // Authoring utility: the script-collector editor reads the install state to
    // offer SDK IntelliSense. It exposes only the installed package inventory
    // (names/versions/lockfile hash), no secrets, and is needed by any script
    // author - including a team-scoped healthcheck manager who has no separate
    // `script-packages.read` global grant. So gate on authentication only; the
    // install/registry MANAGE endpoints stay restricted.
    access: [],
  }).output(InstallStateSchema),

  /** Manifest for a given lockfile hash - used by reconcilers for delta diffing. */
  getManifest: proc({
    ai: {
      effect: "read",
      description:
        "Get the package manifest entries for a lockfile hash. Mostly used by hosts reconciling their installed packages.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  })
    .input(
      z.object({
        lockfileHash: z
          .string()
          .min(1)
          .max(200)
          .describe("Lockfile hash from script-packages.getInstallState."),
      }),
    )
    .output(z.object({ entries: z.array(ManifestEntrySchema) })),

  /**
   * Download one content-addressed blob (zstd-compressed) by integrity hash.
   * The payload is base64 so it survives the JSON transport; satellites and
   * cold core pods pull missing blobs this way.
   */
  downloadBlob: proc({
    docs: {
      summary: "Download a package blob by its integrity hash (host sync)",
      description: "Binary transport for hosts that sync installed packages. Returns the compressed bytes as base64.",
      notes: [
        "Addressed by integrity hash, never by name.",
      ],
    },
    ai: {
      exclude:
        "Returns raw base64 compressed package bytes used by hosts to sync; binary transport plumbing.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [scriptPackagesAccess.read],
  })
    .input(z.object({ integrity: z.string().min(1).max(500) }))
    .output(
      z.object({
        integrity: z.string(),
        /** base64-encoded compressed blob bytes. */
        data: z.string(),
        sizeBytes: z.number().int().nonnegative(),
      }),
    ),
};

export type ScriptPackagesContract = typeof scriptPackagesContract;

export const ScriptPackagesApi = createClientDefinition(
  scriptPackagesContract,
  pluginMetadata,
);

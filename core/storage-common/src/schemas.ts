import { z } from "zod";
import {
  connectionTestResultSchema,
  qualifiedIdSchema,
} from "@checkstack/common";

/**
 * How big a feature's objects get.
 *
 * - `small`: kilobytes to a few megabytes (script package archives, cached
 *   documents). Every adapter may hold it, including the Postgres adapter.
 * - `large`: tens of megabytes to gigabytes (speech models, engine binaries,
 *   offline bundles). Never stored in Postgres: only an adapter built for
 *   large blobs (S3-compatible storage, a local folder) can hold it.
 */
export const StorageSizeClassSchema = z.enum(["small", "large"]);
export type StorageSizeClass = z.infer<typeof StorageSizeClassSchema>;

/** Every size class, in the order the settings page lists them. */
export const STORAGE_SIZE_CLASSES: readonly StorageSizeClass[] = [
  "small",
  "large",
];

/** Hard cap of one object in the Postgres adapter (it holds the SMALL class only). */
export const STORAGE_POSTGRES_MAX_OBJECT_BYTES = 25 * 1024 * 1024;

/** How long an unreferenced object is kept before the clean-up may delete it. */
export const DEFAULT_STORAGE_GC_GRACE_MS = 24 * 60 * 60 * 1000;

/** A feature's namespace: lower-case letters, digits and hyphens. PERSISTED, never rename. */
export const StorageNamespaceIdSchema = z
  .string()
  .max(63)
  .regex(/^[a-z][a-z0-9-]{0,62}$/, "Use lower-case letters, digits and hyphens")
  .describe("Storage namespace id of a feature, e.g. script-packages.");

/** Lower-case hex SHA-256 of an object's bytes: its identity inside a namespace. */
export const Sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "Expected a lower-case hex SHA-256")
  .describe("SHA-256 of the object, lower-case hex.");

/**
 * An adapter id is qualified with the plugin that contributes the adapter
 * (`<pluginId>.<localId>`), so two plugins can both ship an `s3` and none can
 * claim another's id.
 */
export const StorageAdapterIdSchema = qualifiedIdSchema.describe(
  "Storage adapter id, qualified with the contributing plugin, e.g. storage-s3.s3.",
);

/** Whether every pod reaches the same bytes through the adapter. */
export const SharedAcrossPodsSchema = z.enum(["yes", "verify", "no"]);
export type SharedAcrossPods = z.infer<typeof SharedAcrossPodsSchema>;

export const AdapterCapabilitiesSchema = z.object({
  /** Largest object the adapter holds, or null when it has no limit of its own. */
  maxObjectBytes: z.number().int().positive().nullable(),
  /** Whether large objects are written in parts (a failed part does not restart the object). */
  supportsMultipart: z.boolean(),
  /**
   * `yes`: every pod reads what any pod wrote (S3, Postgres). `verify`: it
   * depends on how it is mounted (a local folder), so the pods report what they
   * can see. `no`: one pod only.
   */
  sharedAcrossPods: SharedAcrossPodsSchema,
  /**
   * The size classes this adapter is the platform default for: the class stores
   * on it until an administrator chooses another adapter. At most one adapter
   * may declare a class (the registry rejects a second, naming both plugins).
   * The platform never picks a default by adapter id.
   */
  defaultFor: z.array(StorageSizeClassSchema).max(2),
});
export type AdapterCapabilities = z.infer<typeof AdapterCapabilitiesSchema>;

/** One adapter as the Storage settings page lists it (the library entry). */
export const AdapterInfoSchema = z.object({
  id: StorageAdapterIdSchema,
  displayName: z.string().max(100),
  description: z.string().max(500),
  /** The size classes this adapter may hold. */
  sizeClasses: z.array(StorageSizeClassSchema).max(2),
  capabilities: AdapterCapabilitiesSchema,
  /** What the adapter needs from the environment, one line each. */
  requirements: z.array(z.string().max(300)).max(10),
  pros: z.array(z.string().max(300)).max(10),
  cons: z.array(z.string().max(300)).max(10),
  /** JSON schema of the adapter's settings (secret fields are marked). */
  configSchema: z.record(z.string(), z.unknown()),
  /** The saved settings with every secret removed, when any are saved. */
  config: z.record(z.string(), z.unknown()).optional(),
  /** The secret settings that hold a saved value (a form says "stored" only for these). */
  storedSecretFields: z.array(z.string()),
  /** Whether the adapter has saved settings or needs none. */
  configured: z.boolean(),
});
export type AdapterInfo = z.infer<typeof AdapterInfoSchema>;

/** Per-adapter object count and bytes inside a namespace. */
export const AdapterUsageSchema = z.object({
  adapterId: StorageAdapterIdSchema,
  objects: z.number().int().nonnegative(),
  bytes: z.number().nonnegative(),
});
export type AdapterUsage = z.infer<typeof AdapterUsageSchema>;

/** The result of the last clean-up of one namespace. */
export const NamespaceGcStateSchema = z.object({
  lastRunAt: z.date().nullable(),
  lastDeleted: z.number().int().nonnegative(),
  lastBytesReclaimed: z.number().nonnegative(),
  totalBytesReclaimed: z.number().nonnegative(),
});
export type NamespaceGcState = z.infer<typeof NamespaceGcStateSchema>;

/** One feature's namespace with what it stores. */
export const NamespaceInfoSchema = z.object({
  id: StorageNamespaceIdSchema,
  /** The feature's display name (declared at registration, else the humanized id). */
  title: z.string().min(1).max(200),
  sizeClass: StorageSizeClassSchema,
  description: z.string().max(500),
  /** The adapter new objects of this namespace go to, or null when its class has none. */
  activeAdapterId: StorageAdapterIdSchema.nullable(),
  objects: z.number().int().nonnegative(),
  bytes: z.number().nonnegative(),
  byAdapter: z.array(AdapterUsageSchema).max(50),
  gc: NamespaceGcStateSchema,
  /** False when no pod registered a way to list what the feature still uses: clean-up skips it. */
  gcAvailable: z.boolean(),
});
export type NamespaceInfo = z.infer<typeof NamespaceInfoSchema>;

/** Where one size class stores new objects. */
export const ClassSelectionSchema = z.object({
  sizeClass: StorageSizeClassSchema,
  /** The chosen adapter, or null when none is chosen (large files then have nowhere to go). */
  adapterId: StorageAdapterIdSchema.nullable(),
  /** True when the adapter is the built-in default and nobody chose it. */
  isDefault: z.boolean(),
  /** Ready to store, or why it is not. */
  state: z.enum(["ready", "unconfigured", "missing-adapter"]),
  message: z.string().max(500).optional(),
});
export type ClassSelection = z.infer<typeof ClassSelectionSchema>;

export const MoveStatusSchema = z.enum([
  "idle",
  "running",
  "completed",
  "error",
]);
export type MoveStatus = z.infer<typeof MoveStatusSchema>;

/** Progress of moving one size class's objects onto its active adapter. */
export const MoveStateSchema = z.object({
  sizeClass: StorageSizeClassSchema,
  status: MoveStatusSchema,
  target: StorageAdapterIdSchema.nullable(),
  total: z.number().int().nonnegative(),
  moved: z.number().int().nonnegative(),
  bytesMoved: z.number().nonnegative(),
  error: z.string().max(2000).nullable(),
  startedAt: z.date().nullable(),
  finishedAt: z.date().nullable(),
});
export type MoveState = z.infer<typeof MoveStateSchema>;

/** One pod's view of a shared folder. */
export const PodVisibilityEntrySchema = z.object({
  podId: z.string().max(200),
  thisPod: z.boolean(),
  lastSeenAt: z.date(),
  /** The pods whose marker this pod found in the shared location. */
  seesPodIds: z.array(z.string().max(200)).max(500),
  /** The pods this one cannot see (empty when it sees every running pod). */
  missingPodIds: z.array(z.string().max(200)).max(500),
});
export type PodVisibilityEntry = z.infer<typeof PodVisibilityEntrySchema>;

/** Whether every running pod reaches the same files through a `verify` adapter. */
export const PodVisibilitySchema = z.object({
  adapterId: StorageAdapterIdSchema,
  /** The size classes that use this adapter. */
  sizeClasses: z.array(StorageSizeClassSchema).max(2),
  pods: z.array(PodVisibilityEntrySchema).max(500),
  /** True when every running pod sees every other running pod. */
  allVisible: z.boolean(),
  warning: z.string().max(1000).optional(),
});
export type PodVisibility = z.infer<typeof PodVisibilitySchema>;

/** One step of the connection test. */
export const ProbeStepSchema = z.object({
  name: z.enum(["connect", "write", "read", "verify", "delete", "visibility"]),
  ok: z.boolean(),
  durationMs: z.number().nonnegative(),
  message: z.string().max(1000).optional(),
});
export type ProbeStep = z.infer<typeof ProbeStepSchema>;

/**
 * The connection test: the platform-wide connection-test result (`ok`,
 * `message`, `details` = the failed step, `durationMs` = the whole run) plus the
 * per-step breakdown the setup page lists.
 */
export const ProbeResultSchema = connectionTestResultSchema.extend({
  steps: z.array(ProbeStepSchema).max(10),
});
export type ProbeResult = z.infer<typeof ProbeResultSchema>;

/** What the Storage settings page loads in one read. */
export const StorageOverviewSchema = z.object({
  classes: z.array(ClassSelectionSchema).max(2),
  adapters: z.array(AdapterInfoSchema).max(50),
  namespaces: z.array(NamespaceInfoSchema).max(200),
  moves: z.array(MoveStateSchema).max(2),
  visibility: z.array(PodVisibilitySchema).max(10),
});
export type StorageOverview = z.infer<typeof StorageOverviewSchema>;

export const GcSummarySchema = z.object({
  ran: z.boolean(),
  reason: z.string().max(1000).optional(),
  namespace: StorageNamespaceIdSchema.optional(),
  candidates: z.number().int().nonnegative(),
  deleted: z.number().int().nonnegative(),
  keptWithinGrace: z.number().int().nonnegative(),
  bytesReclaimed: z.number().nonnegative(),
});
export type GcSummary = z.infer<typeof GcSummarySchema>;

/**
 * A readable title for a namespace id when its registration declares none:
 * `script-packages` becomes "Script packages". The id stays visible as small
 * secondary text; it is never the title.
 */
export function humanizeNamespaceId({ id }: { id: string }): string {
  const words = id.split("-").filter((word) => word !== "");
  const text = words.join(" ");
  return text === "" ? id : text.charAt(0).toUpperCase() + text.slice(1);
}

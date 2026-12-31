import { z } from "zod";
import {
  pluginSourceSchema,
  installPackageMetadataSchema,
  pluginCheckstackBlockSchema,
  pluginPackageTypeSchema,
} from "@checkstack/common";

// ─────────────────────────────────────────────────────────────────────────────
// Compatibility issue surfaced by `previewInstall` / re-validated on `install`.
// ─────────────────────────────────────────────────────────────────────────────

export const compatibilityIssueSchema = z.object({
  pluginName: z.string(),
  kind: z.enum([
    "missing-dependency",
    "version-mismatch",
    "platform-version-mismatch",
    "remote-name-collision",
    "plugin-id-taken",
  ]),
  /** Stable code of the rule (`CSP709`), explained on the boot rules page. */
  code: z.string(),
  dependency: z.string(),
  declared: z.string(),
  /** What is there instead: a version, or the package that already uses the name. */
  actual: z.string().optional(),
  message: z.string(),
});
export type CompatibilityIssue = z.infer<typeof compatibilityIssueSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Preview-install / preview-uninstall result shapes.
// ─────────────────────────────────────────────────────────────────────────────

/** What installing would change on this platform. */
export const installChangeSchema = z.enum([
  "install",
  "upgrade",
  "downgrade",
  "reinstall",
]);
export type InstallChange = z.infer<typeof installChangeSchema>;

/** Display names by package name, for every package a preview mentions. */
const packageTitlesSchema = z
  .record(z.string(), z.string())
  .describe("The display name of every package named here. Show this to people, not the package name.");

export const installPreviewSchema = z.object({
  titles: packageTitlesSchema,
  /** `install` for a new plugin, otherwise what happens to the installed one. */
  change: installChangeSchema,
  /** The version installed now, when the plugin is installed. */
  installedVersion: z.string().optional(),
  /** Validated package.json of the primary package. */
  primary: installPackageMetadataSchema,
  /** Validated package.json for every package in the bundle (including primary). */
  packages: z.array(installPackageMetadataSchema),
  /** Compatibility issues — non-empty means install will be rejected. */
  compatibilityIssues: z.array(compatibilityIssueSchema),
  /** Aggregate tarball size in bytes (sum of all packages in the bundle). */
  totalSizeBytes: z.number().int().nonnegative(),
  /** True when at least one package has `checkstack.allowInstallScripts: true`. */
  hasInstallScripts: z.boolean(),
});
export type InstallPreview = z.infer<typeof installPreviewSchema>;

export const uninstallPreviewSchema = z.object({
  pluginName: z.string(),
  titles: packageTitlesSchema,
  /** All sibling packages that share this plugin's bundleId. */
  siblings: z.array(z.string()),
  /** Other plugins (NOT in this bundle) that depend on this plugin. */
  dependents: z.array(z.string()),
  /** The Postgres schemas that go when the data is deleted. */
  schemasToDrop: z.array(z.string()),
  /** Schemas that stay even then, because another plugin owns them. */
  schemasKept: z.array(
    z.object({
      schema: z.string(),
      /** The owning package, or absent for a built-in plugin. */
      ownedBy: z.string().optional(),
    }),
  ),
  /** How many plugin_configs rows will be deleted? */
  pluginConfigCount: z.number().int().nonnegative(),
});
export type UninstallPreview = z.infer<typeof uninstallPreviewSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Install sources offered by the host's installer registry.
// ─────────────────────────────────────────────────────────────────────────────

export const installSourceSchema = z.object({
  /** The `PluginSource.type` an installer handles (`npm`, or `<pluginId>.<id>`). */
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
  /** `form`: render `fields`; `upload`: upload a tarball, then use its artifact id. */
  input: z.enum(["form", "upload"]),
  /** JSON Schema of the user-facing fields (without `type`), for `input: "form"`. */
  fields: z.record(z.string(), z.unknown()).optional(),
});
export type InstallSource = z.infer<typeof installSourceSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Installed-plugin row returned from `list`.
// ─────────────────────────────────────────────────────────────────────────────

/** What one running instance made of an installed package. */
export const pluginInstanceStateSchema = z.object({
  instanceId: z.string(),
  hostname: z.string(),
  status: z.enum(["running", "failed"]),
  /** The version this is about: the one running, or the one that failed. */
  version: z.string(),
  /** The version still running after `version` failed to take over. */
  runningVersion: z.string().nullable(),
  /** Stable error code (`CSP714`), explained on the boot rules page. */
  code: z.string().nullable(),
  error: z.string().nullable(),
  /** Problems that do not keep the plugin from running. */
  warnings: z.array(z.string()),
});
export type PluginInstanceState = z.infer<typeof pluginInstanceStateSchema>;

/**
 * A renamed plugin whose old and new id both hold data. The platform keeps both
 * and asks: nothing in the data says which one people want.
 */
export const pluginDataConflictSchema = z.object({
  pluginId: z.string(),
  /** The plugin's product name. */
  title: z.string(),
  previousPluginId: z.string(),
  detectedAt: z.coerce.date(),
});
export type PluginDataConflict = z.infer<typeof pluginDataConflictSchema>;

export const installedPluginSchema = z.object({
  /** Per running instance. Empty for a plugin built into the platform. */
  instances: z.array(pluginInstanceStateSchema),
  name: z.string(),
  version: z.string(),
  type: pluginPackageTypeSchema,
  enabled: z.boolean(),
  isUninstallable: z.boolean(),
  isPrimary: z.boolean(),
  bundleId: z.string().nullable(),
  source: pluginSourceSchema.nullable(),
  metadata: z
    .object({
      description: z.string().optional(),
      author: z.unknown().optional(),
      license: z.string().optional(),
      homepage: z.string().optional(),
      repository: z.unknown().optional(),
      checkstack: pluginCheckstackBlockSchema.partial().optional(),
    })
    .partial()
    .optional(),
});
export type InstalledPlugin = z.infer<typeof installedPluginSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Audit/error event row.
// ─────────────────────────────────────────────────────────────────────────────

export const installEventActionEnum = z.enum(["install", "uninstall"]);
export type InstallEventAction = z.infer<typeof installEventActionEnum>;

export const installEventPhaseEnum = z.enum([
  "validate",
  "persist",
  "broadcast",
  "in-process-load",
  "in-process-unload",
  "destructive-cleanup",
  "audit",
]);
export type InstallEventPhase = z.infer<typeof installEventPhaseEnum>;

export const installEventStatusEnum = z.enum([
  "started",
  "succeeded",
  "failed",
]);
export type InstallEventStatus = z.infer<typeof installEventStatusEnum>;

export const installEventSchema = z.object({
  id: z.string(),
  pluginName: z.string().nullable(),
  bundleId: z.string().nullable(),
  action: installEventActionEnum,
  phase: installEventPhaseEnum,
  status: installEventStatusEnum,
  source: pluginSourceSchema.nullable(),
  error: z.string().nullable(),
  instanceId: z.string(),
  userId: z.string().nullable(),
  createdAt: z.string(),
});
export type InstallEvent = z.infer<typeof installEventSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// Extension points and what is registered on them (this instance).
// ─────────────────────────────────────────────────────────────────────────────

export const extensionPointListingSchema = z.object({
  id: z
    .string()
    .max(200)
    .describe("Extension point id, e.g. `automation.action` or `healthcheck.strategy`."),
  owner: z
    .string()
    .max(200)
    .optional()
    .describe("Plugin id that offers it (`core` for the platform itself)."),
  singleContributor: z
    .boolean()
    .describe("True when only ONE plugin may contribute to it."),
  contributors: z
    .array(
      z.object({
        pluginId: z.string().max(200),
        contributions: z
          .array(
            z.object({
              method: z.string().max(200),
              id: z.string().max(500).optional(),
            }),
          )
          .max(5000),
      }),
    )
    .max(1000)
    .describe("Every plugin that contributed, with what it registered."),
});

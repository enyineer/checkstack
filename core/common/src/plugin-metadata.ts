import { z } from "zod";
import {
  PLUGIN_PARTS,
  PLUGIN_PART_EXPORTS,
  exportTarget,
} from "./plugin-package";

/**
 * Canonical charset for a `pluginId`.
 *
 * A pluginId is interpolated into the plugin's Postgres schema name
 * (`plugin_<pluginId>`) and into `SET LOCAL search_path` / `DROP SCHEMA`
 * statements, so it MUST be a safe SQL identifier fragment: lowercase letters,
 * digits and single dashes, starting with a letter. This forbids quotes,
 * whitespace, and anything that could break out of a quoted identifier. The
 * pattern mirrors the slug pattern used elsewhere (e.g. status-page slugs).
 *
 * All shipped plugin ids already satisfy this, so enforcing it does not break
 * upgrades; it only rejects a hostile/malformed id before it can reach SQL.
 */
export const PLUGIN_ID_REGEX = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export const pluginIdSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(
    PLUGIN_ID_REGEX,
    "pluginId must be lowercase letters, numbers and single dashes, starting with a letter",
  );

/**
 * Plugin metadata interface for backend plugins.
 *
 * Each backend plugin should export a `pluginMetadata` object from `plugin-metadata.ts`
 * that implements this interface. This provides a single source of truth for:
 * - The pluginId (used by createBackendPlugin and drizzle schema generation)
 * - Other plugin metadata that may be needed at build time
 */
export interface PluginMetadata {
  /** The unique identifier for this plugin */
  pluginId: string;

  /**
   * The product name people see for this plugin, in sentence case ("Health
   * checks", "Status pages", "GitOps"). The ONE place the display name lives:
   * capability groups, the role matrix, the access checker and AI tool output
   * all read it (served by `auth.getCapabilities`). Required for every plugin
   * that defines capabilities (`bun run check:capabilities` enforces it); never
   * derive a label from `pluginId`.
   */
  title?: string;

  /**
   * Previous plugin IDs that this plugin was known by.
   * Used during schema migrations to rename old schemas to the new name.
   * Only needed when renaming a plugin that has already been deployed.
   */
  previousPluginIds?: string[];

  /**
   * Version of this plugin's RPC contract (default `1`). The contract is
   * served at `/api/<pluginId>/v<apiVersion>/...` and
   * `/rest/<pluginId>/v<apiVersion>/...`; the unversioned paths are a
   * permanent alias of v1. Bump it ONLY for a breaking contract change, and
   * keep the previous version's router registered during the deprecation
   * window. See the api-versioning policy page.
   */
  apiVersion?: number;
}

/**
 * Helper function to create typed plugin metadata.
 * @param metadata The plugin metadata object
 * @returns The same object with proper typing
 */
export function definePluginMetadata<T extends PluginMetadata>(metadata: T): T {
  return metadata;
}

// ─────────────────────────────────────────────────────────────────────────────
// Install-time metadata (validated when a plugin is installed at runtime)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What a package is: `backend`, `frontend` or `common` (the three-package
 * form, one package per part), `backend-api` (the plugin's backend contract:
 * extension points, hooks and interfaces other plugins' backends import
 * instead of this plugin's `backend`) or `plugin` (one package that carries all
 * three parts as `./common`, `./backend` and `./frontend` entry points).
 */
export const pluginPackageTypeSchema = z.enum([
  "backend",
  "frontend",
  "common",
  "backend-api",
  "plugin",
]);
export type PluginPackageType = z.infer<typeof pluginPackageTypeSchema>;

/**
 * Author shape — matches standard package.json `author` / `contributors`
 * (string OR object form).
 */
export const pluginAuthorSchema = z.union([
  z.string().min(1),
  z.object({
    name: z.string().min(1),
    email: z.string().email().optional(),
    url: z.string().url().optional(),
  }),
]);
export type PluginAuthor = z.infer<typeof pluginAuthorSchema>;

/** A semver range of the host release a plugin supports (`^1.0.0`, `>=1.2.0 <2`). */
export const enginesRangeSchema = z
  .string()
  .trim()
  .min(1, "`checkstack.engines` must be a semver range such as \"^1.0.0\"")
  .max(100)
  .regex(
    /^[\w\s.\-+^~<>=|*]+$/,
    "`checkstack.engines` must be a semver range such as \"^1.0.0\"",
  );

/**
 * `package.json#checkstack` block schema.
 *
 * Required:
 * - `type`: which kind of package this is.
 * - `pluginId`: the runtime plugin id (must match the source const).
 *
 * Optional:
 * - `bundle`: list of sibling package names that must install/uninstall together.
 *   Set on the *primary* package only. A `plugin` package has no siblings.
 * - `engines`: the Checkstack host versions the plugin works with, a semver
 *   range of the PLATFORM RELEASE version (`"^1.0.0"`), the same idea as VS Code
 *   `engines.vscode`. Required of every installable (non-first-party) plugin
 *   package: the installer refuses a package without it, `doctor` flags it.
 *   Bundled `@checkstack/*` packages ship with the host and may omit it. Every
 *   package of the three-package form declares it (each is validated and loaded
 *   on its own); a single-package plugin declares it once. Range VALIDITY
 *   (`semver.validRange`) is checked by the installer and `doctor`; this schema
 *   only bounds the shape so `@checkstack/common` stays dependency-free.
 * - `usageInstructions`: markdown shown in the install UI.
 * - `allowInstallScripts`: opt in to running `postinstall` etc. for this plugin's
 *   `bun install`. Default false (we pass `--ignore-scripts`).
 */
export const pluginCheckstackBlockSchema = z.object({
  type: pluginPackageTypeSchema,
  pluginId: pluginIdSchema.optional(),
  bundle: z.array(z.string().min(1)).optional(),
  engines: enginesRangeSchema.optional(),
  usageInstructions: z.string().optional(),
  allowInstallScripts: z.boolean().optional(),
});
export type PluginCheckstackBlock = z.infer<typeof pluginCheckstackBlockSchema>;

/**
 * Schema applied to the *full* package.json of a plugin at install time.
 *
 * We re-use standard package.json fields (name, version, description, author,
 * license, homepage, repository) and only require what's strictly necessary
 * for displaying + validating an installable plugin. Compatibility has two
 * parts: the host range the package declares (`checkstack.engines`, checked
 * against the platform release version) and the `dependencies` section
 * (semver.satisfies against the platform's loaded `@checkstack/*` package
 * versions), both evaluated at install time and again at boot.
 */
export const installPackageMetadataSchema = z
  .object({
    name: z.string().min(1, "package.json `name` is required"),
    version: z.string().min(1, "package.json `version` is required"),
    description: z.string().min(1, "package.json `description` is required"),
    author: pluginAuthorSchema,
    contributors: z.array(pluginAuthorSchema).optional(),
    license: z.string().min(1, "package.json `license` is required"),
    homepage: z.string().url().optional(),
    repository: z
      .union([
        z.string(),
        z.object({
          type: z.string().optional(),
          url: z.string(),
        }),
      ])
      .optional(),
    dependencies: z.record(z.string(), z.string()).optional(),
    peerDependencies: z.record(z.string(), z.string()).optional(),
    /**
     * The package `exports` map. Only validated for a `plugin` package, whose
     * `./common`, `./backend` and `./frontend` entry points the loader splits.
     */
    exports: z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
    checkstack: pluginCheckstackBlockSchema,
  })
  .superRefine((pkg, ctx) => {
    if (pkg.checkstack.type !== "plugin") return;
    for (const part of PLUGIN_PARTS) {
      const subpath = PLUGIN_PART_EXPORTS[part];
      if (exportTarget({ exports: pkg.exports, subpath }) === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["exports", subpath],
          message: `A \`plugin\` package must export its ${part} part as \`${subpath}\`.`,
        });
      }
    }
    if ((pkg.checkstack.bundle ?? []).length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["checkstack", "bundle"],
        message:
          "A `plugin` package is one package: it has no `checkstack.bundle` siblings.",
      });
    }
  });
export type InstallPackageMetadata = z.infer<typeof installPackageMetadataSchema>;

/**
 * Bundle manifest written into a `--bundle`-mode tarball.
 *
 * Structure:
 *   bundle.tgz
 *     bundle.json                ← this manifest
 *     packages/
 *       <pkg-1>-<version>.tgz
 *       <pkg-2>-<version>.tgz
 */
export const pluginBundleManifestSchema = z.object({
  bundleVersion: z.literal(1),
  primary: z.string().min(1),
  packages: z.array(
    z.object({
      name: z.string().min(1),
      version: z.string().min(1),
      tarball: z.string().min(1), // path inside the outer tarball
    }),
  ),
});
export type PluginBundleManifest = z.infer<typeof pluginBundleManifestSchema>;

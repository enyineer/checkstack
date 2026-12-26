import { pluginError } from "./plugin-errors";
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
   * all read it (served by `auth.getCapabilities`), and every owner badge in
   * the UI shows it. REQUIRED: a plugin without a title does not typecheck, and
   * the repo-wide guard `scripts/display-name-required.test.ts` also fails on a
   * `plugin-metadata.ts` without one. Tests build identities with
   * `testPluginMetadata({ pluginId })` from `@checkstack/test-utils-common`.
   * Never derive a label from `pluginId`.
   */
  title: string;

  /**
   * Set by the HOST while it loads the plugin, never by the plugin: `true` for a
   * first-party package (`@checkstack/*`, shipped with this release), `false`
   * for any other package. The host overwrites whatever a plugin declares here.
   * Registries that keep a namespace for first-party plugins read it (GitOps
   * kind names and extension namespaces). `undefined` outside the plugin loader
   * (unit tests): treated as first-party, nothing is reserved against it.
   */
  readonly firstParty?: boolean;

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
 * Who is asking: the plugin id (and the ids it was known by). Lookups that only
 * route by id (resolving a service for a consumer, recording the owner of a
 * registration) take this, so the host never has to invent a display title for
 * an id it merely carries.
 */
export type PluginIdentity = Pick<PluginMetadata, "pluginId" | "previousPluginIds">;

/**
 * The identity the host itself uses when it asks for a service or registers
 * something (`registry.get(ref, corePluginMetadata)`): not a plugin, but the
 * platform. Its title is what coverage and owner badges show for host-owned
 * contributions.
 */
export const corePluginMetadata: PluginMetadata = {
  pluginId: "core",
  title: "Checkstack core",
};

/**
 * Builds a complete {@link PluginMetadata} for a test or story fixture:
 * `title` is required on the interface, and tests only care about the id.
 * Anything else (`apiVersion`, `firstParty`, ...) passes through. Production
 * plugins declare their own title with {@link definePluginMetadata}.
 */
export function testPluginMetadata<
  T extends { pluginId: string } & Partial<PluginMetadata>,
>(metadata: T): T & { title: string } {
  return { title: `Test ${metadata.pluginId}`, ...metadata };
}

/**
 * Helper function to create typed plugin metadata.
 * @param metadata The plugin metadata object
 * @returns The same object with proper typing
 * @throws when the id cannot be a plugin id: it names the plugin's API path and
 *   its Postgres schema, so it cannot be changed after the first release.
 */
export function definePluginMetadata<T extends PluginMetadata>(metadata: T): T {
  for (const id of [metadata.pluginId, ...(metadata.previousPluginIds ?? [])]) {
    if (pluginIdSchema.safeParse(id).success) continue;
    throw pluginError({
      code: "CSP105",
      message: `definePluginMetadata: "${id}" is not a valid plugin id. Use up to 63 lowercase letters, digits and single dashes, starting with a letter, for example "acme-weather".`,
    });
  }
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
export const pluginPackageTypeSchema = z.enum(
  ["backend", "frontend", "common", "backend-api", "plugin"],
  {
    error: (issue) =>
      issue.input === "tooling"
        ? "`checkstack.type: \"tooling\"` marks a build tool or helper library of the monorepo; it is not an installable plugin and cannot be installed or listed in `checkstack.bundle`."
        : undefined,
  },
);
export type PluginPackageType = z.infer<typeof pluginPackageTypeSchema>;

/**
 * Every value `package.json#checkstack.type` may hold: the installable
 * {@link pluginPackageTypeSchema} types plus `tooling` (a build tool, dev
 * server or helper library of a repo: never installed, never loaded, listed so
 * the metadata lint, the plugin discovery and `doctor` agree on ONE vocabulary).
 * Anything that classifies a package by this field (the ESLint package-metadata
 * rule, the backend's plugin discovery, the dev server) uses this list, and
 * `scripts/checkstack-package-types.test.ts` keeps the copies in step.
 */
export const CHECKSTACK_PACKAGE_TYPES = [
  ...pluginPackageTypeSchema.options,
  "tooling",
] as const;
export type CheckstackPackageType = (typeof CHECKSTACK_PACKAGE_TYPES)[number];

/** Package types that are never loaded as a plugin, even when discovered. */
export const NON_LOADABLE_PACKAGE_TYPES = ["tooling", "backend-api"] as const;

/**
 * The version of the plugin-facing API surface this host serves (the shapes in
 * `api-report/`). A plugin declares the version it was built against as
 * `checkstack.apiVersion`; the host refuses a plugin that needs a NEWER surface
 * than it serves. It stays `1` for the whole 1.x line: within a major the
 * surface is additive only, so `checkstack.engines` (the host release range)
 * carries the compatibility decision and `apiVersion` is the explicit,
 * machine-readable statement of which surface generation the code targets.
 */
export const PLUGIN_API_VERSION = 1;

/**
 * Libraries an installed plugin's BACKEND shares with the host: the platform
 * links its own copy into the plugin, because their objects cross the plugin
 * contract (a zod schema with its metadata, a drizzle table, an oRPC contract).
 * The range is what the host provides. A plugin whose own range excludes the
 * host's version was built for something else and is refused.
 *
 * The Module Federation singletons of a frontend (react, react-router, ...) are
 * declared separately by `@checkstack/frontend-api`. A test keeps this table in
 * step with the host's own package ranges.
 */
export const HOST_SHARED_DEPENDENCIES: Readonly<Record<string, string>> = {
  zod: "^4.2.1",
  "drizzle-orm": "^0.45.0",
  "@orpc/contract": "^1.15.0",
  "@orpc/server": "^1.15.0",
};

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
 * - `apiVersion`: the plugin-facing API surface generation the plugin was built
 *   against ({@link PLUGIN_API_VERSION}). The host refuses a plugin that
 *   declares a version NEWER than it serves; `doctor` flags a third-party
 *   package that omits it. `engines` stays the release-range compatibility check.
 * - `satellite`: `true` marks a health-check strategy or collector backend that
 *   satellite agents load next to the core. The agent discovers its plugins by
 *   scanning package metadata for this flag (never by directory name), and the
 *   satellite image keeps exactly those packages and their dependencies.
 * - `usageInstructions`: markdown shown in the install UI.
 * - `allowInstallScripts`: opt in to running `postinstall` etc. for this plugin's
 *   `bun install`. Default false (we pass `--ignore-scripts`).
 */
export const pluginCheckstackBlockSchema = z.object({
  type: pluginPackageTypeSchema,
  pluginId: pluginIdSchema.optional(),
  bundle: z.array(z.string().min(1)).optional(),
  engines: enginesRangeSchema.optional(),
  apiVersion: z.number().int().min(1).max(1000).optional(),
  satellite: z.boolean().optional(),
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

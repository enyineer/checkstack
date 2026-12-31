import { z } from "zod";
import { ResourceIdSchema } from "./ids";
import { field } from "./field";

// ─────────────────────────────────────────────────────────────────────────────
// PluginSource — describes where a plugin came from (an open `type` plus the
// installer's own fields). One installer per `type`. Persisted on the `plugins` row so fresh-instance
// bootstrap and reinstall can recreate the artifact from the same source.
//
// Lives in `@checkstack/common` (not `backend-api`) so it can be referenced
// from contracts (which must remain importable from frontend & common
// packages).
// ─────────────────────────────────────────────────────────────────────────────

export const npmPluginSourceSchema = z.object({
  type: z.literal("npm"),
  packageName: field
    .text({
      label: "Package name",
      placeholder: "@scope/my-plugin-backend",
    })
    .min(1)
    .max(214),
  version: field
    .text({
      label: "Version",
      description: "Leave empty to install the latest version.",
      placeholder: "1.2.3",
    })
    .max(100)
    .optional(),
  registry: field
    .text({
      label: "Registry URL",
      description: "Leave empty to use the public npm registry.",
      placeholder: "https://registry.npmjs.org",
    })
    .max(2000)
    .url()
    .optional(),
});
export type NpmPluginSource = z.infer<typeof npmPluginSourceSchema>;

export const tarballPluginSourceSchema = z.object({
  type: z.literal("tarball"),
  /**
   * The plugin_artifacts row id. The tarball bytes themselves live in
   * Postgres — only the artifact reference is stored on the `plugins` row.
   * On fresh-instance bootstrap, this is what's used to re-fetch the bytes.
   */
  artifactId: ResourceIdSchema,
  /** Original filename for display in the UI. */
  filename: z.string().max(500).optional(),
});
export const githubPluginSourceSchema = z.object({
  type: z.literal("github"),
  owner: z.string().min(1).max(200).describe("Owner (user or organization)"),
  repo: z.string().min(1).max(200).describe("Repository"),
  tag: z.string().min(1).max(200).describe("Release tag, e.g. v1.2.3"),
  /**
   * Optional explicit asset filename. When omitted, the installer picks the
   * single `.tgz` asset on the release (and errors if there are zero or many).
   */
  assetName: z
    .string()
    .max(500)
    .optional()
    .describe("Asset name (optional, defaults to the only .tgz asset)"),
  /**
   * Optional API base URL for GitHub Enterprise installs (e.g.
   * `https://github.example.com/api/v3`). When omitted, the public
   * `https://api.github.com` endpoint is used.
   */
  apiBaseUrl: z
    .string()
    .max(2000)
    .url()
    .optional()
    .describe(
      "API base URL (GitHub Enterprise only, e.g. https://github.example.com/api/v3)",
    ),
  /**
   * Optional name of an env var holding a Personal Access Token. Defaults
   * to `GITHUB_TOKEN`. Useful when the platform needs to talk to several
   * different GitHub instances with different tokens. Only names made for this
   * purpose are accepted, so a source cannot name another secret of the server.
   */
  tokenEnvVar: z
    .string()
    .max(200)
    .regex(
      /^GITHUB_TOKEN(_[A-Za-z0-9_]+)?$/,
      "Use GITHUB_TOKEN or a name that starts with GITHUB_TOKEN_.",
    )
    .optional()
    .describe(
      "Token env var name (GITHUB_TOKEN or GITHUB_TOKEN_<name>, defaults to GITHUB_TOKEN)",
    ),
});
/**
 * The id of an install source: a built-in (`npm`, `tarball`, `github`) or a
 * plugin-contributed `<pluginId>.<id>`. OPEN on purpose: the set of install
 * sources is whatever the host's `pluginInstallerRegistry` has registered, not
 * a closed union in this package. The built-in ids are persisted unqualified on
 * every installed plugin row (`plugins.source.type`), so they stay as they are.
 */
export const pluginSourceTypeSchema = z.string().min(1).max(200);

/**
 * A plugin source as persisted and sent over the API: the installer id plus
 * the installer's own fields. The envelope only fixes `type`; each installer
 * validates the rest with its own schema (the built-ins export theirs above),
 * so a third-party installer needs no change here.
 */
export const pluginSourceSchema = z.looseObject({
  type: pluginSourceTypeSchema,
});
export type PluginSource = z.infer<typeof pluginSourceSchema>;

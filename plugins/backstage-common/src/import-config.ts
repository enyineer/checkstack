import { z } from "zod";

/**
 * The config of a `backstage` import provider (plan v2, decision 3).
 *
 * The provider reads a Backstage catalog as a read-only service account and
 * creates/owns Checkstack systems for entities annotated
 * `checkstack.dev/import: "true"`, limited by a namespace/kind allow-list. The
 * allow-list and the team defaults are persisted as the provider's JSON config;
 * every SECRET field is marked in {@link BACKSTAGE_IMPORT_SECRET_FIELDS} so the
 * platform encrypts it (not only a field literally named `authToken`).
 */

/** Maximum number of allow-listed namespaces or kinds. */
export const BACKSTAGE_IMPORT_ALLOWLIST_MAX = 50;

/** Default sync interval of a new import provider (5 minutes). */
export const BACKSTAGE_IMPORT_DEFAULT_SYNC_INTERVAL_SECONDS = 300;

/**
 * The config fields of a `backstage` provider that hold a SECRET and must be
 * encrypted at rest. The platform reads this list instead of special-casing one
 * field name.
 */
export const BACKSTAGE_IMPORT_SECRET_FIELDS = ["authToken"] as const;
export type BackstageImportSecretField =
  (typeof BACKSTAGE_IMPORT_SECRET_FIELDS)[number];

/** Whether a provider config field is a secret that must be encrypted. */
export function isBackstageImportSecretField({ field }: { field: string }): boolean {
  return (BACKSTAGE_IMPORT_SECRET_FIELDS as readonly string[]).includes(field);
}

/** The `backstage` import provider's config schema. */
export const backstageImportConfigSchema = z.object({
  catalogUrl: z
    .url()
    .max(2000)
    .describe("Base URL of the Backstage catalog API."),
  displayName: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("A name the admin reads in a provider picker, instead of the raw catalog URL."),
  authToken: z
    .string()
    .min(1)
    .max(4096)
    .describe("Read-only catalog service-account token. Stored encrypted, never returned."),
  namespaces: z
    .array(z.string().min(1).max(128))
    .min(1)
    .max(BACKSTAGE_IMPORT_ALLOWLIST_MAX)
    .describe("Only entities in these namespaces may create systems."),
  kinds: z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(BACKSTAGE_IMPORT_ALLOWLIST_MAX)
    .describe("Only entities of these kinds may create systems."),
  defaultOwnerGroup: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe("Fallback owner group when the entity has no owner."),
  createTeamPerOwnerGroup: z
    .boolean()
    .default(true)
    .describe("Create one Checkstack team per Backstage owner group (default on)."),
  fallbackTeamId: z
    .string()
    .min(1)
    .max(128)
    .optional()
    .describe("Team imported systems go to when per-group teams are off or the group is unknown."),
  groupTeamMap: z
    .record(z.string().min(1).max(256), z.string().min(1).max(128))
    .optional()
    .describe(
      "Admin mapping from a Backstage group ref (e.g. group:default/payments) to an existing Checkstack team id. Takes precedence over the per-group team and the fallback.",
    ),
  syncIntervalSeconds: z
    .number()
    .int()
    .min(60)
    .max(86_400)
    .default(BACKSTAGE_IMPORT_DEFAULT_SYNC_INTERVAL_SECONDS)
    .describe("Seconds between catalog reads."),
});
export type BackstageImportConfig = z.infer<typeof backstageImportConfigSchema>;

/** The host of a catalog URL, or the raw value when it does not parse. */
function hostOf({ url }: { url: string }): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * The name a provider picker shows for a Backstage import provider: the
 * configured `displayName`, else the catalog URL's host (never the raw URL,
 * which the picker shows as secondary text).
 */
export function backstageProviderName({
  config,
  target,
}: {
  config?: Record<string, unknown> | null;
  target: string;
}): string {
  const parsed = config === undefined || config === null ? undefined : config["displayName"];
  if (typeof parsed === "string" && parsed.trim() !== "") return parsed.trim();
  return hostOf({ url: target });
}

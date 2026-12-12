import type { GitOpsProviderType } from "@checkstack/gitops-backend";
import {
  BACKSTAGE_IMPORT_SECRET_FIELDS,
  backstageCatalogEntitySchema,
  backstageImportExtrasSchema,
  backstageImportProviderForm,
  buildBackstageSystemManifest,
  catalogEntityRef,
  isEntityImported,
} from "@checkstack/backstage-common";

/**
 * The `backstage` GitOps import provider type (plan v2, decision 3).
 *
 * It reads the Backstage catalog as a read-only service account and emits one
 * synthesized `System` manifest per allow-listed entity annotated
 * `checkstack.dev/import: "true"`. GitOps owns the rest unchanged: provenance
 * (keyed by the folded entity name, so it never collides with a Git provider),
 * ownership, the sync lock and the orphan handling all work as for GitHub and
 * GitLab. The catalog URL is the provider `target`, the allow-list and team
 * defaults live in the provider's JSON config, and the token is encrypted.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Drop trailing slashes without a backtracking regex. */
function trimTrailingSlashes({ value }: { value: string }): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end -= 1;
  return value.slice(0, end);
}

/** The host of a URL, or the raw value when it does not parse. */
function hostOf({ url }: { url: string }): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The catalog entities an API response carries (an array, or `{ items }`). */
function entitiesOf({ body }: { body: unknown }): unknown[] {
  if (Array.isArray(body)) return body;
  if (isRecord(body) && Array.isArray(body.items)) return body.items;
  return [];
}

/** The Backstage import provider's scraper. */
export function createBackstageImportScraper(): GitOpsProviderType["scraper"] {
  return {
    async discoverFiles(options) {
      const extras = backstageImportExtrasSchema.parse(options.config ?? {});
      const base = trimTrailingSlashes({ value: options.target });
      const url = `${base}/api/catalog/entities`;
      const doFetch = options.fetch ?? fetch;
      const headers: Record<string, string> = { Accept: "application/json" };
      if (options.authToken) headers.Authorization = `Bearer ${options.authToken}`;

      const response = await doFetch(url, { headers });
      if (!response.ok) {
        throw new Error(
          `Backstage catalog read failed: HTTP ${response.status} from ${url}`,
        );
      }
      const body: unknown = await response.json();
      const repository = hostOf({ url: base });

      const files: Awaited<ReturnType<GitOpsProviderType["scraper"]["discoverFiles"]>> = [];
      for (const item of entitiesOf({ body })) {
        const parsed = backstageCatalogEntitySchema.safeParse(item);
        if (!parsed.success) continue;
        const entity = parsed.data;
        if (
          !isEntityImported({
            entity,
            namespaces: extras.namespaces,
            kinds: extras.kinds,
          })
        ) {
          continue;
        }
        files.push({
          repository,
          filePath: catalogEntityRef({ entity }),
          content: buildBackstageSystemManifest({ entity }),
          branch: "catalog",
        });
      }
      return files;
    },
  };
}

/** The `backstage` provider type, registered with GitOps by this plugin. */
export function createBackstageImportProviderType(): GitOpsProviderType {
  return {
    id: "backstage",
    label: "Backstage",
    description:
      "Read a Backstage catalog and create systems for entities annotated checkstack.dev/import.",
    configForm: backstageImportProviderForm,
    secretFields: BACKSTAGE_IMPORT_SECRET_FIELDS,
    scraper: createBackstageImportScraper(),
    // The provenance repository is the catalog host and the file path the
    // entity ref; the catalog UI deep link is not derivable from a null
    // baseUrl, so no source URL is offered.
    sourceUrl: () => null,
  };
}

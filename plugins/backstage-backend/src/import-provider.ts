import type { GitOpsProviderPreviewArgs, GitOpsProviderType } from "@checkstack/gitops-backend";
import {
  BACKSTAGE_IMPORT_SECRET_FIELDS,
  backstageCatalogEntitySchema,
  backstageCatalogUrlFromRef,
  backstageImportExtrasSchema,
  backstageImportProviderForm,
  buildBackstageSystemManifest,
  catalogEntityRef,
  isEntityImported,
  planBackstageImport,
  type BackstageCatalogEntity,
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

/** Read and parse the catalog entities an API response carries. */
async function readCatalogEntities({
  target,
  authToken,
  fetchFn,
}: {
  target: string;
  authToken?: string;
  fetchFn: NonNullable<GitOpsProviderPreviewArgs["fetch"]> | typeof fetch;
}): Promise<{ base: string; entities: BackstageCatalogEntity[] }> {
  const base = trimTrailingSlashes({ value: target });
  const url = `${base}/api/catalog/entities`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const response = await fetchFn(url, { headers });
  if (!response.ok) {
    throw new Error(`Backstage catalog read failed: HTTP ${response.status} from ${url}`);
  }
  const body: unknown = await response.json();
  const entities: BackstageCatalogEntity[] = [];
  for (const item of entitiesOf({ body })) {
    const parsed = backstageCatalogEntitySchema.safeParse(item);
    if (parsed.success) entities.push(parsed.data);
  }
  return { base, entities };
}

/** The Backstage import provider's scraper. */
export function createBackstageImportScraper(): GitOpsProviderType["scraper"] {
  return {
    async discoverFiles(options) {
      const extras = backstageImportExtrasSchema.parse(options.config ?? {});
      const doFetch = options.fetch ?? fetch;
      const { base, entities } = await readCatalogEntities({
        target: options.target,
        ...(options.authToken === undefined ? {} : { authToken: options.authToken }),
        fetchFn: doFetch,
      });
      const repository = hostOf({ url: base });

      const files: Awaited<ReturnType<GitOpsProviderType["scraper"]["discoverFiles"]>> = [];
      for (const entity of entities) {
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

/**
 * The import's dry run (plan v2): read the catalog and report what a sync would
 * create, update and orphan, with a readable summary and a deep link per entry.
 * Reads only; writes nothing.
 */
export async function previewBackstageImport(
  options: GitOpsProviderPreviewArgs,
): Promise<Record<string, unknown>> {
  const extras = backstageImportExtrasSchema.parse(options.config ?? {});
  const doFetch = options.fetch ?? fetch;
  const { base, entities } = await readCatalogEntities({
    target: options.target,
    ...(options.authToken === undefined ? {} : { authToken: options.authToken }),
    fetchFn: doFetch,
  });
  return planBackstageImport({
    entities,
    namespaces: extras.namespaces,
    kinds: extras.kinds,
    managedEntityNames: options.managedEntityNames,
    baseUrl: base,
  });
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
    preview: (options) => previewBackstageImport(options),
    // The deep link is built from the provider's configured Backstage base URL
    // (its `target`), so a synced system links back to its catalog entity.
    sourceUrl: ({ target, filePath }) =>
      backstageCatalogUrlFromRef({ base: target, entityRef: filePath }) ?? null,
  };
}

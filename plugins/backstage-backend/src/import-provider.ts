import { pluginMetadata } from "@checkstack/backstage-common";
import { qualifyId } from "@checkstack/common";
import { type GitOpsProviderPreviewArgs, type GitOpsProviderType } from "@checkstack/gitops-backend-api";
import {
  BACKSTAGE_ANNOTATION_SYSTEM_ID,
  backstageCatalogEntitySchema,
  backstageCatalogUrlFromRef,
  backstageEntityCatalogUrl,
  backstageGroupEntitySchema,
  backstageImportExtrasSchema,
  backstageImportProviderForm,
  backstageUserEntitySchema,
  buildBackstageSystemManifest,
  catalogEntityRef,
  isEntityImported,
  planBackstageImport,
  type BackstageCatalogEntity,
  type BackstageGroupEntity,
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

/** Read the raw catalog items and the trimmed base URL. */
async function readCatalogItems({
  target,
  authToken,
  fetchFn,
}: {
  target: string;
  authToken?: string;
  fetchFn: NonNullable<GitOpsProviderPreviewArgs["fetch"]> | typeof fetch;
}): Promise<{ base: string; items: unknown[] }> {
  const base = trimTrailingSlashes({ value: target });
  const url = `${base}/api/catalog/entities`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const response = await fetchFn(url, { headers });
  if (!response.ok) {
    throw new Error(`Backstage catalog read failed: HTTP ${response.status} from ${url}`);
  }
  const body: unknown = await response.json();
  return { base, items: entitiesOf({ body }) };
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
  const { base, items } = await readCatalogItems({ target, authToken, fetchFn });
  const entities: BackstageCatalogEntity[] = [];
  for (const item of items) {
    const parsed = backstageCatalogEntitySchema.safeParse(item);
    if (parsed.success) entities.push(parsed.data);
  }
  return { base, entities };
}

/**
 * Read the catalog's Group entities, for the team sync (plan v2, decision 3).
 * Reads only the fields the sync needs (name, title, member user refs).
 */
export async function readBackstageGroups({
  target,
  authToken,
  fetchFn,
}: {
  target: string;
  authToken?: string;
  fetchFn?: NonNullable<GitOpsProviderPreviewArgs["fetch"]> | typeof fetch;
}): Promise<BackstageGroupEntity[]> {
  const { items } = await readCatalogItems({
    target,
    ...(authToken === undefined ? {} : { authToken }),
    fetchFn: fetchFn ?? fetch,
  });
  const groups: BackstageGroupEntity[] = [];
  for (const item of items) {
    const parsed = backstageGroupEntitySchema.safeParse(item);
    if (parsed.success) groups.push(parsed.data);
  }
  return groups;
}

/**
 * Read the catalog's User entities and their directory key (plan v2, decision
 * 10), for the identity mapping: the admin picks an annotation key (or
 * `metadata.name`) on the Backstage side. A user without the key is skipped.
 */
export async function readBackstageUserKeys({
  target,
  authToken,
  key,
  fetchFn,
}: {
  target: string;
  authToken?: string;
  key: string;
  fetchFn?: NonNullable<GitOpsProviderPreviewArgs["fetch"]> | typeof fetch;
}): Promise<Array<{ userRef: string; key: string }>> {
  const { items } = await readCatalogItems({
    target,
    ...(authToken === undefined ? {} : { authToken }),
    fetchFn: fetchFn ?? fetch,
  });
  const entries: Array<{ userRef: string; key: string }> = [];
  for (const item of items) {
    const parsed = backstageUserEntitySchema.safeParse(item);
    if (!parsed.success || parsed.data.kind.toLowerCase() !== "user") continue;
    const value =
      key === "metadata.name"
        ? parsed.data.metadata.name
        : parsed.data.metadata.annotations?.[key];
    if (typeof value !== "string" || value.trim() === "") continue;
    entries.push({
      userRef: `user:${parsed.data.metadata.namespace}/${parsed.data.metadata.name}`,
      key: value,
    });
  }
  return entries;
}

/** The Backstage annotation naming an entity's source location. */
const MANAGED_BY_LOCATION = "backstage.io/managed-by-location";

/** One catalog entity that carries the Checkstack system-id annotation. */
export interface BackstageAnnotatedEntity {
  entityRef: string;
  systemId: string;
  /** The entity's source location (`url:`/`file:`), for the link's readable source. */
  location: string;
}

/**
 * Read the catalog's entities that carry `checkstack.dev/system-id`, for the
 * annotation-link reporter (plan v2, decision 1). The location is the entity's
 * `backstage.io/managed-by-location` (a `url:`/`file:` string the review renders
 * readably), falling back to the catalog entity URL. Reads only.
 */
export async function readBackstageAnnotatedEntities({
  target,
  authToken,
  fetchFn,
}: {
  target: string;
  authToken?: string;
  fetchFn?: NonNullable<GitOpsProviderPreviewArgs["fetch"]> | typeof fetch;
}): Promise<BackstageAnnotatedEntity[]> {
  const { base, entities } = await readCatalogEntities({
    target,
    ...(authToken === undefined ? {} : { authToken }),
    fetchFn: fetchFn ?? fetch,
  });
  const out: BackstageAnnotatedEntity[] = [];
  for (const entity of entities) {
    const systemId = entity.metadata.annotations?.[BACKSTAGE_ANNOTATION_SYSTEM_ID]?.trim();
    if (systemId === undefined || systemId === "") continue;
    const location =
      entity.metadata.annotations?.[MANAGED_BY_LOCATION] ??
      `url:${backstageEntityCatalogUrl({ target: base, entity })}`;
    out.push({ entityRef: catalogEntityRef({ entity }), systemId, location });
  }
  return out;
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

/** The local id of the import provider type (stored qualified, see below). */
const IMPORT_PROVIDER_LOCAL_ID = "import";

/**
 * The id provider rows store for this type: the GitOps registry qualifies the
 * local id with this plugin's id, so it is `backstage.import`.
 */
export const BACKSTAGE_IMPORT_PROVIDER_TYPE_ID = qualifyId({
  pluginId: pluginMetadata.pluginId,
  localId: IMPORT_PROVIDER_LOCAL_ID,
});

/** The Backstage import provider type, registered with GitOps by this plugin. */
export function createBackstageImportProviderType(): GitOpsProviderType {
  return {
    id: IMPORT_PROVIDER_LOCAL_ID,
    label: "Backstage",
    icon: "Blocks",
    description:
      "Read a Backstage catalog and create systems for entities annotated checkstack.dev/import.",
    configForm: backstageImportProviderForm,
    scraper: createBackstageImportScraper(),
    preview: (options) => previewBackstageImport(options),
    // The deep link is built from the provider's configured Backstage base URL
    // (its `target`), so a synced system links back to its catalog entity.
    sourceUrl: ({ target, filePath }) =>
      backstageCatalogUrlFromRef({ base: target, entityRef: filePath }) ?? null,
  };
}

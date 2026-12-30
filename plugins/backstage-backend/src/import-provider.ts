import { createBoundedFetch } from "@checkstack/backend-api";
import type {
  GitOpsProviderPreviewArgs,
  GitOpsProviderType,
  UnreadSource,
} from "@checkstack/gitops-backend-api";
import { z } from "zod";
import {
  BACKSTAGE_ANNOTATION_IMPORT,
  BACKSTAGE_ANNOTATION_SYSTEM_ID,
  BACKSTAGE_IMPORT_PROVIDER_LOCAL_ID,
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
  normalizeGroupRef,
  normalizeMemberRef,
  planBackstageImport,
  type BackstageCatalogEntity,
  type BackstageGroupEntity,
} from "@checkstack/backstage-common";

import { canonicalEntityRef } from "./service";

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

/** Whether a raw catalog item is an entity of `kind`. */
function isKind({ item, kind }: { item: unknown; kind: string }): boolean {
  return isRecord(item) && typeof item.kind === "string" && item.kind.toLowerCase() === kind;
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

/**
 * The catalog entities an API response carries (an array, or `{ items }`). Any
 * other answer (a proxy's error page, for example) is a failed read, never an
 * empty catalog: an empty one removes every imported system.
 */
function entitiesOf({ body, url }: { body: unknown; url: string }): unknown[] {
  if (Array.isArray(body)) return body;
  if (isRecord(body) && Array.isArray(body.items)) return body.items;
  throw new Error(`Backstage catalog read failed: ${url} did not answer with a list of entities`);
}

/** What a schema objects to, in one line. */
function reasonOf({ error }: { error: z.ZodError }): string {
  return error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
}

function unreadableEntity({ reason }: { reason: string }): Error {
  return new Error(`Backstage catalog read failed: an entity cannot be read (${reason})`);
}

/** Read one catalog entity, or fail the whole read: a skipped one looks removed. */
function parseEntity<T>({ schema, item }: { schema: z.ZodType<T>; item: unknown }): T {
  const parsed = schema.safeParse(item);
  if (parsed.success) return parsed.data;
  throw unreadableEntity({ reason: reasonOf({ error: parsed.error }) });
}

/** What is still read of an entity that breaks the rules of the full schema. */
const rejectedEntitySchema = z.object({
  kind: z.string(),
  metadata: z.object({
    name: z.string(),
    namespace: z.string().default("default"),
    annotations: z.object({
      [BACKSTAGE_ANNOTATION_IMPORT]: z.union([z.string(), z.boolean().transform(String)]),
    }),
  }),
});

/** A catalog item the full schema rejected, and why. */
interface RejectedItem {
  item: unknown;
  reason: string;
}

/** The rejected items that are marked for import and inside the allow-list. */
function rejectedImports({
  rejected,
  repository,
  namespaces,
  kinds,
}: {
  rejected: readonly RejectedItem[];
  repository: string;
  namespaces: readonly string[];
  kinds: readonly string[];
}): UnreadSource[] {
  return rejected.flatMap(({ item, reason }) => {
    const parsed = rejectedEntitySchema.safeParse(item);
    if (!parsed.success) return [];
    const { kind, metadata } = parsed.data;
    const entity: BackstageCatalogEntity = {
      apiVersion: "",
      kind,
      metadata: {
        name: metadata.name,
        namespace: metadata.namespace,
        annotations: metadata.annotations,
      },
    };
    if (!isEntityImported({ entity, namespaces, kinds })) return [];
    return [
      {
        repository,
        filePath: `${kind.toLowerCase()}:${metadata.namespace}/${metadata.name}`,
        reason,
      },
    ];
  });
}

/** A whole catalog is one answer, far larger than other API answers. */
const catalogFetch = createBoundedFetch({ maxResponseBytes: 128 * 1024 * 1024 });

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
  return { base, items: entitiesOf({ body, url }) };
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
}): Promise<{ base: string; entities: BackstageCatalogEntity[]; rejected: RejectedItem[] }> {
  const { base, items } = await readCatalogItems({ target, authToken, fetchFn });
  const entities: BackstageCatalogEntity[] = [];
  const rejected: RejectedItem[] = [];
  for (const item of items) {
    const parsed = backstageCatalogEntitySchema.safeParse(item);
    if (parsed.success) {
      entities.push(parsed.data);
      continue;
    }
    rejected.push({ item, reason: reasonOf({ error: parsed.error }) });
  }
  return { base, entities, rejected };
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
    fetchFn: fetchFn ?? catalogFetch,
  });
  return items
    .filter((item) => isKind({ item, kind: "group" }))
    .map((item) => parseEntity({ schema: backstageGroupEntitySchema, item }));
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
    fetchFn: fetchFn ?? catalogFetch,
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
      userRef: normalizeMemberRef({
        ref: `${parsed.data.metadata.namespace}/${parsed.data.metadata.name}`,
      }),
      key: value,
    });
  }
  return entries;
}

/** The Backstage annotation naming an entity's source location. */
const MANAGED_BY_LOCATION = "backstage.io/managed-by-location";

/** What the link reporter needs from one read of the catalog. */
export interface BackstageCatalogReport {
  /** The entities that carry `checkstack.dev/system-id`, with their source location. */
  annotated: Array<{ entityRef: string; systemId: string; location: string }>;
  /** Who owns each entity, by its canonical ref. */
  owners: Map<string, { owner: string | undefined; namespace: string }>;
  /** The canonical refs of the catalog's groups. */
  groupRefs: Set<string>;
}

/**
 * Read the catalog for the link reporter (plan v2, decision 1). The location of
 * an annotated entity is its `backstage.io/managed-by-location` (a
 * `url:`/`file:` string the review renders readably), falling back to the
 * catalog entity URL. Reads only.
 */
export async function readBackstageCatalogReport({
  target,
  authToken,
  fetchFn,
}: {
  target: string;
  authToken?: string;
  fetchFn?: NonNullable<GitOpsProviderPreviewArgs["fetch"]> | typeof fetch;
}): Promise<BackstageCatalogReport> {
  const { base, entities, rejected } = await readCatalogEntities({
    target,
    ...(authToken === undefined ? {} : { authToken }),
    fetchFn: fetchFn ?? catalogFetch,
  });
  // A link or an owner missing from the report would look removed.
  const [unreadable] = rejected;
  if (unreadable) throw unreadableEntity(unreadable);
  const report: BackstageCatalogReport = {
    annotated: [],
    owners: new Map(),
    groupRefs: new Set(),
  };
  for (const entity of entities) {
    const entityRef = canonicalEntityRef({ entityRef: catalogEntityRef({ entity }) });
    const { namespace, annotations } = entity.metadata;
    if (entity.kind.toLowerCase() === "group") {
      report.groupRefs.add(normalizeGroupRef({ ref: entityRef }));
    }
    report.owners.set(entityRef, { owner: entity.spec?.owner, namespace });
    const systemId = annotations?.[BACKSTAGE_ANNOTATION_SYSTEM_ID]?.trim();
    if (systemId === undefined || systemId === "") continue;
    const location =
      annotations?.[MANAGED_BY_LOCATION] ??
      `url:${backstageEntityCatalogUrl({ target: base, entity })}`;
    report.annotated.push({ entityRef, systemId, location });
  }
  return report;
}

/** The Backstage import provider's scraper. */
export function createBackstageImportScraper(): GitOpsProviderType["scraper"] {
  return {
    async discoverFiles(options) {
      const extras = backstageImportExtrasSchema.parse(options.config ?? {});
      const doFetch = options.fetch ?? catalogFetch;
      const { base, entities, rejected } = await readCatalogEntities({
        target: options.target,
        ...(options.authToken === undefined ? {} : { authToken: options.authToken }),
        fetchFn: doFetch,
      });
      const repository = hostOf({ url: base });

      const files: Awaited<ReturnType<GitOpsProviderType["scraper"]["discoverFiles"]>>["files"] = [];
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
      return {
        files,
        unread: rejectedImports({
          rejected,
          repository,
          namespaces: extras.namespaces,
          kinds: extras.kinds,
        }),
      };
    },
  };
}

/**
 * The import's preview (plan v2): read the catalog and report what a sync would
 * create, update and orphan, with a readable summary and a deep link per entry.
 * Reads only; writes nothing.
 */
export async function previewBackstageImport(
  options: GitOpsProviderPreviewArgs,
): Promise<Record<string, unknown>> {
  const extras = backstageImportExtrasSchema.parse(options.config ?? {});
  const doFetch = options.fetch ?? catalogFetch;
  const { base, entities, rejected } = await readCatalogEntities({
    target: options.target,
    ...(options.authToken === undefined ? {} : { authToken: options.authToken }),
    fetchFn: doFetch,
  });
  return planBackstageImport({
    entities,
    namespaces: extras.namespaces,
    kinds: extras.kinds,
    managed: options.managedEntities,
    baseUrl: base,
    complete:
      rejectedImports({
        rejected,
        repository: hostOf({ url: base }),
        namespaces: extras.namespaces,
        kinds: extras.kinds,
      }).length === 0,
  });
}

/** The Backstage import provider type, registered with GitOps by this plugin. */
export function createBackstageImportProviderType(): GitOpsProviderType {
  return {
    id: BACKSTAGE_IMPORT_PROVIDER_LOCAL_ID,
    label: "Backstage",
    icon: "Blocks",
    description:
      "Create a system for every Backstage component marked for import, and keep it up to date.",
    configForm: backstageImportProviderForm,
    scraper: createBackstageImportScraper(),
    preview: (options) => previewBackstageImport(options),
    // The deep link is built from the provider's configured Backstage base URL
    // (its `target`), so a synced system links back to its catalog entity.
    sourceUrl: ({ target, filePath }) =>
      backstageCatalogUrlFromRef({ base: target, entityRef: filePath }) ?? null,
  };
}

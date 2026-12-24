import { NO_VALUE } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import {
  ArtifactStateFilterSchema,
  ENTITY_REF_META_KEY,
  EntityRefKindSchema,
  type EntityRefKind,
  automationRoutes,
  type ArtifactStateFilter,
  type ArtifactTypeInfo,
  type AutomationEntityLink,
  type ListArtifactsResult,
  type ListedArtifact,
} from "@checkstack/automation-common";

/** Artifacts fetched per "Load more" step. */
export const ARTIFACTS_PAGE_SIZE = 50;

/** The state filter's choices, in display order (Open is the default). */
export const ARTIFACT_STATE_OPTIONS: ReadonlyArray<{
  value: ArtifactStateFilter;
  label: string;
}> = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "any", label: "All" },
];

/** Filters of the Artifacts tab, kept in the URL so a link reopens filtered. */
export interface ArtifactFilters {
  state: ArtifactStateFilter;
  /** Qualified artifact type id; undefined = every type. */
  type?: string;
  /** Artifact key (usually a system id); undefined = every key. */
  key?: string;
}

const MAX_PARAM_LENGTH = 200;

function cleanParam(value: string | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length > MAX_PARAM_LENGTH) return undefined;
  return trimmed;
}

/** Read the filters from the page's search params. Unknown values fall back. */
export function parseArtifactFilters({
  params,
}: {
  params: URLSearchParams;
}): ArtifactFilters {
  const state = ArtifactStateFilterSchema.safeParse(params.get("state"));
  return {
    state: state.success ? state.data : "open",
    type: cleanParam(params.get("type")),
    key: cleanParam(params.get("key")),
  };
}

/** The search params for `filters` (defaults are left out of the URL). */
export function artifactFiltersToParams({
  filters,
}: {
  filters: ArtifactFilters;
}): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.state !== "open") params.set("state", filters.state);
  if (filters.type) params.set("type", filters.type);
  if (filters.key) params.set("key", filters.key);
  return params;
}

/** The `listArtifacts` input of one page of the tab. */
export function artifactsPageInput({
  automationId,
  filters,
  cursor,
}: {
  automationId: string;
  filters: ArtifactFilters;
  cursor: string | undefined;
}) {
  return {
    automationId,
    state: filters.state,
    limit: ARTIFACTS_PAGE_SIZE,
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.key ? { key: filters.key } : {}),
    ...(cursor ? { cursor } : {}),
  };
}

/** The cursor of the page after `lastPage`, or undefined on the last page. */
export function nextArtifactsCursor({
  lastPage,
}: {
  lastPage: Pick<ListArtifactsResult, "nextCursor"> | undefined;
}): string | undefined {
  return lastPage?.nextCursor ?? undefined;
}

/**
 * Every loaded artifact in page order. An artifact closed or created between
 * two page loads can appear on both sides of a cursor; it is shown once.
 */
export function mergeArtifactPages({
  pages,
}: {
  pages: ReadonlyArray<Pick<ListArtifactsResult, "items">> | undefined;
}): ListedArtifact[] {
  const seen = new Set<string>();
  const merged: ListedArtifact[] = [];
  for (const page of pages ?? []) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Readable label of an artifact type: its registered display name, else the
 * last segment of the qualified id ("integration-jira.issue" -> "Issue") for
 * a type whose plugin is no longer installed.
 */
export function artifactTypeLabel({
  type,
  types,
}: {
  type: string;
  types: readonly Pick<ArtifactTypeInfo, "qualifiedId" | "displayName">[];
}): string {
  const known = types.find((candidate) => candidate.qualifiedId === type);
  if (known) return known.displayName;
  const last = type.split(".").at(-1) ?? type;
  return humanizeFieldName({ name: last }) || type;
}

/** Options of the type filter: every registered type, by label. */
export function artifactTypeOptions({
  types,
}: {
  types: readonly Pick<ArtifactTypeInfo, "qualifiedId" | "displayName">[];
}): Array<{ value: string; label: string }> {
  return types
    .map((type) => ({ value: type.qualifiedId, label: type.displayName }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
}

/** How a row shows its key: a link to the entity, the raw key, or nothing. */
export type ArtifactKeyDisplay =
  | { kind: "link"; label: string; href: string }
  | { kind: "text"; text: string }
  | { kind: "none" };

/** One row of the Artifacts table, ready to render. */
export interface ArtifactRow {
  id: string;
  typeLabel: string;
  key: ArtifactKeyDisplay;
  state: "open" | "closed";
  closedAt: Date | undefined;
  createdAt: Date;
  runId: string;
  runHref: string;
  data: Record<string, unknown>;
  /** JSON Schema of the artifact type's data, when the type is known. */
  schema: Record<string, unknown> | undefined;
}

/** Map one listed artifact to its table row. Pure. */
export function toArtifactRow({
  artifact,
  types,
  entityLinks,
}: {
  artifact: ListedArtifact;
  types: readonly ArtifactTypeInfo[];
  entityLinks: Readonly<Record<string, AutomationEntityLink>>;
}): ArtifactRow {
  const link = artifact.key ? entityLinks[artifact.key] : undefined;
  let key: ArtifactKeyDisplay = { kind: "none" };
  if (link) key = { kind: "link", label: link.label, href: link.href };
  else if (artifact.key && !isOpaqueId(artifact.key)) key = { kind: "text", text: artifact.key };
  return {
    id: artifact.id,
    typeLabel: artifactTypeLabel({ type: artifact.artifactType, types }),
    key,
    state: artifact.closedAt ? "closed" : "open",
    // Re-wrapped: rows may come from a JSON cache, where dates are strings.
    closedAt: artifact.closedAt ? new Date(artifact.closedAt) : undefined,
    createdAt: new Date(artifact.createdAt),
    runId: artifact.runId,
    runHref: resolveRoute(automationRoutes.routes.runDetail, {
      automationId: artifact.automationId,
      runId: artifact.runId,
    }),
    data: artifact.data,
    schema: types.find((type) => type.qualifiedId === artifact.artifactType)
      ?.schema,
  };
}

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** An id nobody can read. A key like "OPS-12" is a name, a UUID is not. */
export function isOpaqueId(value: string): boolean {
  return UUID.test(value);
}

/** The distinct keys of `artifacts`, sorted (a stable entity-link query key). */
export function distinctArtifactKeys({
  artifacts,
}: {
  artifacts: readonly Pick<ListedArtifact, "key">[];
}): string[] {
  const keys = new Set<string>();
  for (const artifact of artifacts) if (artifact.key) keys.add(artifact.key);
  return [...keys].toSorted();
}

/** "incidentId" / "issue_key" -> "Incident" / "Issue key". */
export function humanizeFieldName({ name }: { name: string }): string {
  const words = name
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  // "id" says nothing: the value is a name, a link or a key.
  const named = words.replace(/(?<=\S) ids$/, "s").replace(/(?<=\S) id$/, "");
  return named.length > 0 ? named[0].toUpperCase() + named.slice(1) : named;
}

/** One readable field of an artifact's data. */
export interface ArtifactDataEntry {
  /** Dotted path, unique per artifact (React key, tests). */
  path: string;
  label: string;
  value: string;
  /**
   * Set when the schema marks the field as an entity reference
   * (`x-entity`, e.g. a system id): the ids to show by name.
   */
  entity?: { kind: EntityRefKind; ids: string[] };
}

const MAX_DATA_DEPTH = 3;

/** The entity kind a JSON Schema property (or its array items) references. */
function entityKindOf({
  property,
}: {
  property: Record<string, unknown> | undefined;
}): EntityRefKind | undefined {
  const own = EntityRefKindSchema.safeParse(property?.[ENTITY_REF_META_KEY]);
  if (own.success) return own.data;
  const items = property?.items;
  if (isRecord(items)) {
    const item = EntityRefKindSchema.safeParse(items[ENTITY_REF_META_KEY]);
    if (item.success) return item.data;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function schemaProperty({
  schema,
  name,
}: {
  schema: Record<string, unknown> | undefined;
  name: string;
}): Record<string, unknown> | undefined {
  const properties = schema?.properties;
  if (!isRecord(properties)) return undefined;
  const property = properties[name];
  return isRecord(property) ? property : undefined;
}

function formatScalar(value: unknown): string {
  if (value === null || value === undefined) return NO_VALUE;
  if (typeof value === "string") return value === "" ? NO_VALUE : value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}

function isScalar(value: unknown): boolean {
  return value === null || ["string", "number", "boolean", "undefined"].includes(typeof value);
}

/**
 * What a step created as label/value pairs: nested objects are flattened
 * ("Issue · Key"), lists of plain values joined, anything deeper shown as
 * JSON. Labels come from the type's JSON Schema `title` when it declares one,
 * else from the field name. Pure.
 */
export function artifactDataEntries({
  data,
  schema,
}: {
  data: Record<string, unknown>;
  schema: Record<string, unknown> | undefined;
}): ArtifactDataEntry[] {
  const entries: ArtifactDataEntry[] = [];
  const walk = ({
    value,
    path,
    labels,
    nodeSchema,
    depth,
  }: {
    value: Record<string, unknown>;
    path: string[];
    labels: string[];
    nodeSchema: Record<string, unknown> | undefined;
    depth: number;
  }) => {
    for (const [name, child] of Object.entries(value)) {
      const property = schemaProperty({ schema: nodeSchema, name });
      const title =
        typeof property?.title === "string" && property.title.length > 0
          ? property.title
          : humanizeFieldName({ name });
      const childPath = [...path, name];
      const childLabels = [...labels, title];
      if (isRecord(child) && depth < MAX_DATA_DEPTH) {
        walk({
          value: child,
          path: childPath,
          labels: childLabels,
          nodeSchema: property,
          depth: depth + 1,
        });
        continue;
      }
      let text: string;
      if (Array.isArray(child)) {
        text =
          child.length === 0
            ? NO_VALUE
            : child.every((item) => isScalar(item))
              ? child.map((item) => formatScalar(item)).join(", ")
              : JSON.stringify(child);
      } else {
        text = formatScalar(child);
      }
      const kind = entityKindOf({ property });
      const ids = (Array.isArray(child) ? child : [child]).filter(
        (item): item is string => typeof item === "string" && item.length > 0,
      );
      // An id without a name is not worth a line; "All data" still has it.
      if (!kind && typeof child === "string" && isOpaqueId(child)) continue;
      entries.push({
        path: childPath.join("."),
        label: childLabels.join(" · "),
        value: text,
        ...(kind && ids.length > 0 ? { entity: { kind, ids } } : {}),
      });
    }
  };
  walk({ value: data, path: [], labels: [], nodeSchema: schema, depth: 0 });
  return entries;
}

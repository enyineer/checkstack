import type { EntityLink } from "@checkstack/embed-common";
import type { EntityLinkResolution } from "@checkstack/embed-backend";
import {
  backstageSourceRef,
  describeLinkSource,
  formatBackstageEntityRef,
  isAnnotationLinkIgnored,
  parseBackstageEntityRef,
  type BackstageLinkIgnoreEntry,
  type EntityLinkClaim,
  type SuggestedEntityLink,
} from "@checkstack/backstage-common";

/**
 * The Backstage link resolution, pure where it can be. `buildEntityLinkResolution`
 * turns the stored links + the caller's readable systems into what
 * `embed.resolveEntityLinks` returns and what `resolveWidgetData` needs (the
 * bound vs readable split). The store, the router and the entity-link provider
 * are thin wrappers, so the decision is unit-testable without a database.
 */

/** A stored component-to-system link row. */
export interface BackstageLinkRow {
  entityRef: string;
  systemId: string;
  location: string;
  provenance: string;
  ignored: boolean;
  ignoredBy: string | null;
  ignoredAt: Date | null;
  reason: string | null;
  reportedAt: Date;
}

/** A catalog system as the link logic needs it. */
export interface SystemRef {
  id: string;
  name: string;
}

/** The name segment of a Backstage ref (`component:default/payments-api` -> `payments-api`). */
function refName({ entityRef }: { entityRef: string }): string | undefined {
  return parseBackstageEntityRef({ ref: entityRef })?.name;
}

/** A normalized token for a name, for a case-insensitive comparison. */
function normalizeName({ value }: { value: string }): string {
  return value.toLowerCase().replaceAll(/[^a-z0-9]+/g, "");
}

/**
 * The suggestions for one entity ref: a readable system whose name matches the
 * entity's name. Never a suggestion for a system the entity already links to.
 * Never applied automatically.
 */
export function suggestFor({
  entityRef,
  systems,
  linkedSystemIds,
}: {
  entityRef: string;
  systems: readonly SystemRef[];
  linkedSystemIds: ReadonlySet<string>;
}): SuggestedEntityLink[] {
  const name = refName({ entityRef });
  if (name === undefined) return [];
  const wanted = normalizeName({ value: name });
  return systems
    .filter((system) => !linkedSystemIds.has(system.id))
    .filter((system) => normalizeName({ value: system.name }) === wanted)
    .map((system) => ({
      entityRef,
      systemId: system.id,
      systemName: system.name,
      reason: "similar-name" as const,
    }));
}

/**
 * Build the provider's answer for a set of host entity refs:
 * - `links`: the readable annotation links (never an ignored one) plus the
 *   suggestions, with provenance;
 * - `boundSystemIds`: every system the refs link to (annotation or ignored),
 *   before readability filtering, so `decideWidgetDataAccess` can tell
 *   "not-linked" from "no-readable-system";
 * - `readableSystemIds`: the readable subset.
 */
export function buildEntityLinkResolution({
  entityRefs,
  storedLinks,
  systems,
}: {
  entityRefs: readonly string[];
  storedLinks: readonly BackstageLinkRow[];
  systems: readonly SystemRef[];
}): EntityLinkResolution {
  const readable = new Map(systems.map((system) => [system.id, system.name]));
  const ignoredEntries: BackstageLinkIgnoreEntry[] = storedLinks
    .filter((row) => row.ignored)
    .map((row) => ({
      entityRef: row.entityRef,
      systemId: row.systemId,
      ignoredBy: row.ignoredBy ?? "unknown",
      ignoredAt: (row.ignoredAt ?? row.reportedAt).toISOString(),
    }));

  const links: EntityLink[] = [];
  const boundSystemIds: string[] = [];
  const readableSystemIds: string[] = [];
  const linkedByEntity = new Map<string, Set<string>>();

  for (const row of storedLinks) {
    boundSystemIds.push(row.systemId);
    if (readable.has(row.systemId)) readableSystemIds.push(row.systemId);
    const linked = linkedByEntity.get(row.entityRef) ?? new Set<string>();
    linked.add(row.systemId);
    linkedByEntity.set(row.entityRef, linked);

    if (row.ignored) continue;
    if (
      isAnnotationLinkIgnored({
        ignoreList: ignoredEntries,
        entityRef: row.entityRef,
        systemId: row.systemId,
      })
    ) {
      continue;
    }
    if (!readable.has(row.systemId)) continue;
    const source = describeLinkSource({ location: row.location });
    links.push({
      entityRef: row.entityRef,
      systemId: row.systemId,
      systemName: readable.get(row.systemId) ?? row.systemId,
      provenance: row.provenance === "imported" ? "imported" : "annotation",
      verified: true,
      environment: "production",
      source: source.text,
      ...(source.href ? { sourceUrl: source.href } : {}),
    });
  }

  for (const entityRef of entityRefs) {
    const linked = linkedByEntity.get(entityRef) ?? new Set<string>();
    for (const suggestion of suggestFor({ entityRef, systems, linkedSystemIds: linked })) {
      links.push({
        entityRef: suggestion.entityRef,
        systemId: suggestion.systemId,
        systemName: suggestion.systemName,
        provenance: "suggestion",
        verified: false,
        environment: "production",
      });
    }
  }

  return {
    links,
    boundSystemIds: [...new Set(boundSystemIds)],
    readableSystemIds: [...new Set(readableSystemIds)],
  };
}

/** A stored row as the review view shows it. */
export function toClaim({
  row,
  systemName,
}: {
  row: BackstageLinkRow;
  systemName: string;
}): EntityLinkClaim {
  const source = describeLinkSource({ location: row.location });
  return {
    entityRef: row.entityRef,
    systemId: row.systemId,
    systemName,
    provenance:
      row.provenance === "suggestion"
        ? "suggestion"
        : row.provenance === "imported"
          ? "imported"
          : "annotation",
    location: source.text,
    ...(source.href ? { sourceUrl: source.href } : {}),
    ignored: row.ignored,
    ...(row.ignoredBy ? { ignoredBy: row.ignoredBy } : {}),
    ...(row.ignoredAt ? { ignoredAt: row.ignoredAt.toISOString() } : {}),
  };
}

/** The source ref the import provider would derive (kept here for symmetry). */
export function sourceRefFor({ entityRef }: { entityRef: string }): string | undefined {
  const parsed = parseBackstageEntityRef({ ref: entityRef });
  return parsed ? backstageSourceRef({ ref: parsed }) : undefined;
}

/** Canonicalize a ref so a report and a resolve agree on one key. */
export function canonicalEntityRef({ entityRef }: { entityRef: string }): string {
  const parsed = parseBackstageEntityRef({ ref: entityRef });
  return parsed ? formatBackstageEntityRef({ ref: parsed }) : entityRef;
}

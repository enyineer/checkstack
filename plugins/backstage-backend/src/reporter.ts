import { canonicalEntityRef } from "./service";

/**
 * The annotation-link reporter (plan v2, decision 1).
 *
 * A real deployment has no browser session to report a component's
 * `checkstack.dev/system-id` annotation, so the Backstage glue backend reads the
 * catalog AS the import's service account and stores the annotation links
 * itself, on a schedule and after every catalog sync. The import path stores the
 * links its created systems came from with the `imported` provenance, so a
 * component the import owns is resolved even before it is annotated.
 *
 * The orchestration is pure (the catalog read and the store are injected), so
 * it is unit-testable without a network or a database. Both writes go through
 * the SAME store path `backstage.reportEntityLink` uses, so there is one link
 * store, never a parallel one.
 */

/** One component-to-system link the reporter stores. */
export interface ReportedEntityLink {
  entityRef: string;
  systemId: string;
  location: string;
}

/** The reads and writes the reporter needs. */
export interface AnnotationReporterPort {
  /** The catalog's entities that carry `checkstack.dev/system-id`. */
  readAnnotatedEntities(providerId: string): Promise<ReportedEntityLink[]>;
  /** Store one annotation link (the `reportEntityLink` write path). */
  upsertAnnotationLink(link: ReportedEntityLink): Promise<void>;
  /** The links of the systems the import created (from GitOps provenance). */
  readImportedLinks(providerId: string): Promise<ReportedEntityLink[]>;
  /** Store one import-created link with the `imported` provenance. */
  upsertImportedLink(link: ReportedEntityLink): Promise<void>;
}

/** What one report did. */
export interface ProviderLinksReport {
  annotation: number;
  imported: number;
}

/** Read the catalog and store the provider's annotation and imported links. */
export async function reportProviderLinks({
  port,
  providerId,
}: {
  port: AnnotationReporterPort;
  providerId: string;
}): Promise<ProviderLinksReport> {
  const annotated = await port.readAnnotatedEntities(providerId);
  for (const entity of annotated) {
    await port.upsertAnnotationLink({
      entityRef: canonicalEntityRef({ entityRef: entity.entityRef }),
      systemId: entity.systemId,
      location: entity.location,
    });
  }
  const imported = await port.readImportedLinks(providerId);
  for (const link of imported) {
    await port.upsertImportedLink({
      entityRef: canonicalEntityRef({ entityRef: link.entityRef }),
      systemId: link.systemId,
      location: link.location,
    });
  }
  return { annotation: annotated.length, imported: imported.length };
}

/**
 * `gitops.listProvenance` caps `limit` at 100 (the shared pagination contract),
 * so a single call with a larger limit is a runtime validation error, not a
 * bigger page. Page with the contract's maximum instead.
 */
export const PROVENANCE_PAGE_SIZE = 100;

/** One provenance row, as `gitops.listProvenance` returns it. */
export interface ProvenanceRow {
  kind: string;
  status: string;
  filePath: string;
  entityId: string;
  sourceUrl: string | null;
}

/** One page of `gitops.listProvenance`. */
export interface ProvenancePage {
  items: ProvenanceRow[];
  total: number;
}

/**
 * Read every GitOps provenance row for a provider by paging with the contract's
 * maximum page size, and turn the import-created systems into links. Before the
 * fix this passed `limit: 500` in one call, which the contract rejected at
 * runtime (the post-sync hook logged a 400 and stored no imported link).
 */
export async function readImportedLinksFromProvenance({
  listProvenance,
  providerId,
}: {
  listProvenance: (input: {
    providerId: string;
    limit: number;
    offset: number;
  }) => Promise<ProvenancePage>;
  providerId: string;
}): Promise<ReportedEntityLink[]> {
  const links: ReportedEntityLink[] = [];
  for (let offset = 0; ; offset += PROVENANCE_PAGE_SIZE) {
    const page = await listProvenance({
      providerId,
      limit: PROVENANCE_PAGE_SIZE,
      offset,
    });
    for (const item of page.items) {
      if (item.kind !== "System" || item.status === "error") continue;
      links.push({
        entityRef: item.filePath,
        systemId: item.entityId,
        location: item.sourceUrl === null ? "import:backstage" : `url:${item.sourceUrl}`,
      });
    }
    if (page.items.length < PROVENANCE_PAGE_SIZE) break;
    if (offset + page.items.length >= page.total) break;
  }
  return links;
}

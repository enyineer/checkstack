import { CHECKSTACK_NAMESPACE } from "@checkstack/gitops-common";
import { extractErrorMessage } from "@checkstack/common";
import type { BackstageCatalogReport } from "./import-provider";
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
  /** One complete read of the provider's catalog. Throws when it is not complete. */
  readCatalog(providerId: string): Promise<BackstageCatalogReport>;
  /** Store one annotation link (the `reportEntityLink` write path). */
  upsertAnnotationLink(link: ReportedEntityLink & { providerId: string }): Promise<void>;
  /** Drop the provider's annotation links the catalog no longer declares. */
  removeUndeclaredLinks(args: {
    providerId: string;
    declared: readonly ReportedEntityLink[];
  }): Promise<number>;
  /** The links of the systems the import created (from GitOps provenance). */
  readImportedLinks(providerId: string): Promise<ReportedEntityLink[]>;
  /** Store one import-created link with the `imported` provenance. */
  upsertImportedLink(link: ReportedEntityLink): Promise<void>;
  /** Give the imported systems without one their owning team. */
  assignOwners(args: {
    providerId: string;
    imported: readonly ReportedEntityLink[];
    catalog: BackstageCatalogReport;
  }): Promise<number>;
}

/** What one report did. */
export interface ProviderLinksReport {
  annotation: number;
  removed: number;
  imported: number;
  /** How many systems got their owning team. */
  owned: number;
}

/** The link under the one spelling refs are stored in. */
function canonical(link: ReportedEntityLink): ReportedEntityLink {
  return { ...link, entityRef: canonicalEntityRef(link) };
}

/**
 * Read the catalog, store the provider's annotation and imported links, drop the
 * annotation links it no longer declares and give new imported systems their
 * owning team.
 */
export async function reportProviderLinks({
  port,
  providerId,
}: {
  port: AnnotationReporterPort;
  providerId: string;
}): Promise<ProviderLinksReport> {
  const catalog = await port.readCatalog(providerId);
  const annotated = catalog.annotated.map((link) => canonical(link));
  for (const link of annotated) {
    await port.upsertAnnotationLink({ ...link, providerId });
  }
  const removed = await port.removeUndeclaredLinks({ providerId, declared: annotated });
  const importedLinks = await port.readImportedLinks(providerId);
  const imported = importedLinks.map((link) => canonical(link));
  for (const link of imported) {
    await port.upsertImportedLink(link);
  }
  const owned = await port.assignOwners({ providerId, imported, catalog });
  return { annotation: annotated.length, removed, imported: imported.length, owned };
}

/** The one line a log says about a report. */
export function describeReport({
  providerId,
  report,
}: {
  providerId: string;
  report: ProviderLinksReport;
}): string {
  return `Backstage link report: provider ${providerId} annotation=${report.annotation} removed=${report.removed} imported=${report.imported} owned=${report.owned}`;
}

/**
 * Report every provider. One that fails (for example an unreachable Backstage)
 * does not stop the others; the run fails at the end and names each failure.
 */
export async function reportAllProviderLinks({
  port,
  providerIds,
  log,
}: {
  port: AnnotationReporterPort;
  providerIds: readonly string[];
  log: (message: string) => void;
}): Promise<void> {
  const failures: string[] = [];
  for (const providerId of providerIds) {
    try {
      const report = await reportProviderLinks({ port, providerId });
      log(describeReport({ providerId, report }));
    } catch (error) {
      failures.push(`provider ${providerId}: ${extractErrorMessage(error)}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`Backstage link report failed for ${failures.join("; ")}`);
  }
}

/**
 * `gitops.listProvenance` caps `limit` at 100 (the shared pagination contract),
 * so a single call with a larger limit is a runtime validation error, not a
 * bigger page. Page with the contract's maximum instead.
 */
export const PROVENANCE_PAGE_SIZE = 100;

/** One provenance row, as `gitops.listProvenance` returns it. */
export interface ProvenanceRow {
  namespace: string;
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
      if (
        item.namespace !== CHECKSTACK_NAMESPACE ||
        item.kind !== "System" ||
        item.status === "error"
      ) {
        continue;
      }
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

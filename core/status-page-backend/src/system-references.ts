import type { CacheManager } from "@checkstack/cache-api";
import { createCachedScope } from "@checkstack/cache-utils";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import {
  pluginMetadata,
  type StatusPageLayout,
  type StatusPageSystemReferences,
} from "@checkstack/status-page-common";
import type { WidgetResolveContext } from "@checkstack/status-page-backend-api";
import type { RegisteredWidgetType, WidgetTypeRegistry } from "./widget-registry";

/**
 * Reverse lookup "which status pages show system X" (the system hub's
 * "Affected downstream" status page components).
 *
 * System ids live inside widget configs (jsonb layouts), and groups are
 * expanded by the OWNING widget at read time (the platform never interprets a
 * group). So the lookup resolves every block through its widget's own
 * `resolveScopedSystemsDetailed` (public labels) or `resolveScopedSystems`,
 * builds ONE page -> component -> systems index, and caches that index on the
 * shared platform cache. A per-system answer is then a filter over the index.
 */

/** One status page in the index, with the systems each component shows. */
export interface SystemReferencePage {
  id: string;
  name: string;
  slug: string;
  published: boolean;
  components: Array<{
    widgetType: string;
    systems: Array<{ id: string; label: string }>;
  }>;
}

/** The page row slice the index needs. */
export interface SystemReferencePageRow {
  id: string;
  title: string;
  slug: string;
  draftLayout: StatusPageLayout;
  publishedLayout: StatusPageLayout | null;
}

/**
 * The layout whose components count for a page: the PUBLISHED snapshot when
 * the page is published (what visitors see), the draft otherwise (what it
 * will show once published). Draft-only edits of a published page are not
 * public yet, so they are not reported as published components.
 */
export function effectiveReferenceLayout(
  row: Pick<SystemReferencePageRow, "draftLayout" | "publishedLayout">,
): { layout: StatusPageLayout; published: boolean } {
  return row.publishedLayout
    ? { layout: row.publishedLayout, published: true }
    : { layout: row.draftLayout, published: false };
}

/**
 * Build the page -> component -> systems index. Each block resolves through
 * its own widget; a widget without a scope resolver, or a block whose stored
 * config can no longer be read, shows no system. Any other failure throws: team
 * access and privacy follow this index, and a page whose systems are unknown
 * must not pass for a page that shows none.
 */
export async function buildSystemReferenceIndex({
  rows,
  registry,
  contextFor,
  logger,
}: {
  rows: SystemReferencePageRow[];
  registry: WidgetTypeRegistry;
  contextFor: (row: SystemReferencePageRow) => WidgetResolveContext;
  logger: Pick<Logger, "warn">;
}): Promise<SystemReferencePage[]> {
  const pages: SystemReferencePage[] = [];
  for (const row of rows) {
    const { layout, published } = effectiveReferenceLayout(row);
    const ctx = contextFor(row);
    const components: SystemReferencePage["components"] = [];
    for (const block of layout) {
      const widget = registry.get(block.type);
      if (!widget) continue;
      try {
        let systems: Array<{ id: string; label: string }> = [];
        if (widget.resolveScopedSystemsDetailed) {
          const detailed = await widget.resolveScopedSystemsDetailed({
            config: block.config,
            ctx,
          });
          systems = detailed.map((s) => ({ id: s.id, label: s.name }));
        } else if (widget.resolveScopedSystems) {
          const ids = await widget.resolveScopedSystems({
            config: block.config,
            ctx,
          });
          // No public name available: label the component by the widget.
          systems = [...ids].map((id) => ({ id, label: resolveText(widget.label) }));
        }
        if (systems.length > 0) {
          components.push({ widgetType: widget.qualifiedId, systems });
        }
      } catch (error) {
        if (hasReadableConfig({ widget, config: block.config })) throw error;
        logger.warn(
          `status-page system references: resolve failed for page ${row.slug} block ${block.type}: ${extractErrorMessage(error)}`,
        );
      }
    }
    if (components.length > 0) {
      pages.push({
        id: row.id,
        name: row.title,
        slug: row.slug,
        published,
        components,
      });
    }
  }
  return pages;
}

function hasReadableConfig({
  widget,
  config,
}: {
  widget: Pick<RegisteredWidgetType, "boundResources">;
  config: unknown;
}): boolean {
  try {
    widget.boundResources(config);
    return true;
  } catch {
    return false;
  }
}

/** The pages (and their components) that show `systemId`. */
export function selectSystemReferences({
  index,
  systemId,
}: {
  index: SystemReferencePage[];
  systemId: string;
}): StatusPageSystemReferences {
  const pages: StatusPageSystemReferences["pages"] = [];
  for (const page of index) {
    const components: StatusPageSystemReferences["pages"][number]["components"] =
      [];
    const seen = new Set<string>();
    for (const component of page.components) {
      for (const system of component.systems) {
        if (system.id !== systemId) continue;
        const key = `${component.widgetType}\u0000${system.label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        components.push({
          widgetType: component.widgetType,
          label: system.label,
        });
      }
    }
    if (components.length > 0) {
      pages.push({
        id: page.id,
        name: page.name,
        slug: page.slug,
        published: page.published,
        components,
      });
    }
  }
  return { pages };
}

/** Every system a page's components show in `index` (empty when absent). */
export function systemIdsOfPage({
  index,
  pageId,
}: {
  index: SystemReferencePage[];
  pageId: string;
}): string[] {
  const ids = new Set<string>();
  for (const page of index) {
    if (page.id !== pageId) continue;
    for (const component of page.components) {
      for (const system of component.systems) ids.add(system.id);
    }
  }
  return [...ids];
}

/**
 * The systems whose status-page references changed for one page write: every
 * system the page showed before or shows now (sorted, deduplicated).
 */
export function changedSystemIds({
  before,
  after,
  pageId,
}: {
  before: SystemReferencePage[];
  after: SystemReferencePage[];
  pageId: string;
}): string[] {
  return [
    ...new Set([
      ...systemIdsOfPage({ index: before, pageId }),
      ...systemIdsOfPage({ index: after, pageId }),
    ]),
  ].toSorted();
}

/** Shared-cache key of the whole index (one entry for all pages). */
export const SYSTEM_REFERENCE_INDEX_KEY = "system-refs:index";

/**
 * TTL of the cached index. Page writes invalidate it explicitly; the TTL only
 * bounds staleness from changes the status-page plugin does not see (a catalog
 * group gaining a member, a system renamed), because widgets expand groups and
 * names at read time.
 */
export const SYSTEM_REFERENCE_INDEX_TTL_MS = 60_000;

export interface SystemReferenceCache {
  wrapIndex(
    loader: () => Promise<SystemReferencePage[]>,
  ): Promise<SystemReferencePage[]>;
  /** Drop the index (every page write). Seen by every pod with Redis. */
  invalidate(): Promise<void>;
}

/** The index cache on the SHARED platform cache (never pod-local). */
export function createSystemReferenceCache({
  cacheManager,
  logger,
}: {
  cacheManager: CacheManager;
  logger: Pick<Logger, "warn">;
}): SystemReferenceCache {
  const scope = createCachedScope({
    cacheManager,
    pluginId: pluginMetadata.pluginId,
    defaultTtlMs: SYSTEM_REFERENCE_INDEX_TTL_MS,
    onError: ({ op, error }) => {
      logger.warn(`status-page system-refs cache ${op} failed: ${String(error)}`);
    },
  });
  return {
    wrapIndex: (loader) =>
      scope.wrap({ key: SYSTEM_REFERENCE_INDEX_KEY, loader }),
    invalidate: () => scope.invalidate({ key: SYSTEM_REFERENCE_INDEX_KEY }),
  };
}

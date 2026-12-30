import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { ORPCError } from "@orpc/server";
import {
  extractErrorMessage,
  filterIdsByReadScope,
  resolveText,
  toInputJsonSchema,
  type ReadScope,
  type Logger,
} from "@checkstack/common";
import {
  emitResourceLifecycle,
  readScopeSql,
  type EmitHookFn,
  type ResourceRegistration,
  type SafeDatabase,
  type RpcClient,
  notFound,
} from "@checkstack/backend-api";
import {
  statusPageParentResource,
  statusPageResourceTypes,
  StatusPageVisibilitySchema,
  StatusPageThemeSchema,
  customDomainTxtRecordName,
  type StatusPage,
  type StatusPageSummary,
  type StatusPageLayout,
  type StatusPageTheme,
  type StatusPageVisibility,
  type PublishedStatusPage,
  type StatusPagePreview,
  type ResolvedBlock,
  type SubscriptionCategoryDescriptor,
  type WidgetTypeDescriptor,
  deriveOverallStatus,
  type CustomDomainInfo,
  BUILTIN_WIDGET_IDS,
  IncidentDtoItemSchema,
  MaintenanceDtoItemSchema,
  type IncidentDtoItem,
  type MaintenanceDtoItem,
  type StatusPageSystemReferences,
  widgetConfigDefaults,
  deriveWidgetExampleConfig,
  widgetResourceFields,
  applyThemeUpdate,
  type UpdateStatusPageTheme,
} from "@checkstack/status-page-common";
import type { CachedScope } from "@checkstack/cache-utils";
import * as schema from "./schema";
import { statusPages, type StatusPageRow } from "./schema";
import {
  verifyDomainTxt,
  reservedDomainReason,
  type TxtResolver,
} from "./custom-domain";
import type {
  BoundResource,
  WidgetResolveContext,
} from "@checkstack/status-page-backend-api";
import { pagePublicSystemLabels } from "./public-system-labels";
import {
  subscriptionCategoryIdOf,
  type RegisteredWidgetType,
  type WidgetTypeRegistry,
} from "./widget-registry";

/** How long visitors share one rendering of a published page. */
export const PUBLISHED_PAGE_TTL_MS = 5000;
/** Longer than any real language tag; the header is the visitor's to choose. */
const MAX_LOCALE_LENGTH = 35;

function bindingKey({ resourceType, resourceId }: BoundResource): string {
  return `${resourceType}:${resourceId}`;
}

/** What the public request contributes to a widget resolve. */
export interface ResolveRequestInfo {
  /** The visitor's preferred locale (BCP 47 tag); `en` when absent. */
  locale?: string;
  /** Aborted when the visitor disconnects. */
  signal?: AbortSignal;
}
import { resolveSubscribableSystems } from "./scoped-systems";
import {
  validateLayoutConfigs,
  type LayoutBlockInput,
  type LayoutIssue,
} from "./layout-validation";
import {
  effectiveReferenceLayout,
  buildSystemReferenceIndex,
  changedSystemIds,
  selectSystemReferences,
  systemIdsOfPage,
  type SystemReferenceCache,
  type SystemReferencePage,
  type SystemReferencePageRow,
} from "./system-references";

type Db = SafeDatabase<typeof schema>;

/** The transaction handle drizzle hands to `db.transaction(async (tx) => ...)`. */
type StatusPageTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function rowVisibility(row: StatusPageRow): StatusPageVisibility {
  const parsed = StatusPageVisibilitySchema.safeParse(row.visibility);
  return parsed.success ? parsed.data : "public";
}

function rowTheme(row: StatusPageRow): StatusPageTheme {
  const parsed = StatusPageThemeSchema.safeParse(row.theme);
  return parsed.success ? parsed.data : { mode: "auto" };
}

function rowToCustomDomain(row: StatusPageRow): CustomDomainInfo | null {
  if (!row.customDomain) return null;
  return {
    domain: row.customDomain,
    verification: {
      recordName: customDomainTxtRecordName(row.customDomain),
      recordValue: row.customDomainToken ?? "",
    },
    verified: row.customDomainVerifiedAt !== null,
    verifiedAt: iso(row.customDomainVerifiedAt),
  };
}

function rowToPage(row: StatusPageRow): StatusPage {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    visibility: rowVisibility(row),
    theme: rowTheme(row),
    draftLayout: row.draftLayout,
    publishedLayout: row.publishedLayout ?? null,
    published: row.publishedLayout !== null,
    publishedAt: iso(row.publishedAt),
    customDomain: rowToCustomDomain(row),
    emailSubscriptionsEnabled: row.emailSubscriptionsEnabled,
    emailSubscribersHourlyQuota: row.emailSubscribersHourlyQuota,
    emailVerificationRequired: row.emailVerificationRequired,
    publishedEnvironmentIds: row.publishedEnvironmentIds ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * The page's EFFECTIVE published-environment filter for a resolve context: the
 * stored ids, or `undefined` when the column is NULL or empty (both mean "all
 * environments" - no filtering). Threaded onto {@link WidgetResolveContext} so
 * widget contributors omit systems outside the selected environments.
 */
export function effectivePublishedEnvironmentIds(
  row: Pick<StatusPageRow, "publishedEnvironmentIds">,
): string[] | undefined {
  const ids = row.publishedEnvironmentIds;
  return ids && ids.length > 0 ? ids : undefined;
}

/**
 * Whether a page offers mail updates: switched on, and open to everyone. A page
 * for signed-in people sends none (see `notifyForSystems`), so it must not
 * collect addresses either.
 */
export function acceptsEmailSubscribers(page: {
  emailSubscriptionsEnabled: boolean;
  visibility: string;
}): boolean {
  return page.emailSubscriptionsEnabled && page.visibility === "public";
}

function rowToSummary(row: StatusPageRow): StatusPageSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    visibility: rowVisibility(row),
    published: row.publishedLayout !== null,
    publishedAt: iso(row.publishedAt),
    customDomain: row.customDomain ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface StatusPageServiceDeps {
  db: Db;
  registry: WidgetTypeRegistry;
  /** Trusted service client for the public resolver (reads bound resources). */
  rpcClient: RpcClient;
  logger: Logger;
  /** DNS TXT resolver for custom-domain ownership verification. */
  txtResolver: TxtResolver;
  /** The platform's own host (from BASE_URL); custom domains may not use it. */
  primaryHost: string | null;
  /**
   * Shared-cache index behind `listSystemReferences`. Every page write
   * invalidates it. Optional so unit tests can omit it (then uncached).
   */
  systemRefsCache?: SystemReferenceCache;
  /** Shares what a published page shows between its visitors, on every pod. */
  publishedPages?: Pick<CachedScope, "wrap">;
  /**
   * Called after a page write with the systems the page showed before or shows
   * now (the system hub refreshes exactly those). A failure is logged and never
   * fails the write. Needs `systemRefsCache`.
   */
  onSystemReferencesChanged?: (args: {
    pageId: string;
    systemIds: string[];
  }) => Promise<void>;
  /**
   * Announces that the page -> systems links (derived from widget configs)
   * may have changed, so the team-access inheritance edge drops what it cached.
   * Called after every page write. A failure is logged, never fails the write.
   */
  onLinksChanged?: () => Promise<void>;
  /**
   * Called before a write that changes which systems a page shows. When it
   * throws, nothing is written: a page that is private only through its systems
   * must not become visible because it stops showing them.
   */
  beforeLinksChange?: ResourceRegistration["beforeLinksChange"];
  /**
   * Resolves the hook emitter (bound once plugins are ready). Every page write
   * announces `core.resource.created|updated|deleted` through it INSIDE the
   * write's own transaction; before it is bound a write announces nothing. The
   * events are outbox hooks: recorded through the transaction (so they commit or
   * roll back with the write) and relayed with retry, so a bus outage neither
   * fails nor loses them.
   */
  getEmitHook?: () => EmitHookFn | undefined;
}

export class StatusPageService {
  constructor(private readonly deps: StatusPageServiceDeps) {}

  /**
   * Announce a page write as a generic resource lifecycle event, recorded
   * through the write's own `tx` (call it as the LAST statement of the
   * transaction). The ONE emission point of this plugin: RPC, AI apply and every
   * other write path go through the service methods below, so the paths cannot
   * drift.
   */
  private async announceLifecycle({
    tx,
    event,
    pageId,
    changedFields,
  }: {
    tx: StatusPageTx;
    event: "created" | "updated" | "deleted";
    pageId: string;
    changedFields?: readonly string[];
  }): Promise<void> {
    const emitHook = this.deps.getEmitHook?.();
    if (!emitHook) return;
    {
      switch (event) {
        case "created": {
          await emitResourceLifecycle({
            emitHook,
            tx,
            event: "created",
            resourceType: statusPageResourceTypes.page,
            ids: [pageId],
          });
          break;
        }
        case "updated": {
          await emitResourceLifecycle({
            emitHook,
            tx,
            event: "updated",
            resourceType: statusPageResourceTypes.page,
            ids: [pageId],
            changedFields,
          });
          break;
        }
        case "deleted": {
          await emitResourceLifecycle({
            emitHook,
            tx,
            event: "deleted",
            resourceType: statusPageResourceTypes.page,
            ids: [pageId],
          });
          break;
        }
      }
    }
  }

  /** The status pages inside the caller's read scope (filtered in the query). */
  async list({ scope }: { scope: ReadScope }): Promise<StatusPageSummary[]> {
    const rows = await this.deps.db
      .select()
      .from(statusPages)
      .where(readScopeSql({ scope, column: statusPages.id }));
    return rows.map((row) => rowToSummary(row));
  }

  async get(id: string): Promise<StatusPage | null> {
    const [row] = await this.deps.db
      .select()
      .from(statusPages)
      .where(eq(statusPages.id, id))
      .limit(1);
    return row ? rowToPage(row) : null;
  }

  private async requireRow(id: string): Promise<StatusPageRow> {
    const [row] = await this.deps.db
      .select()
      .from(statusPages)
      .where(eq(statusPages.id, id))
      .limit(1);
    if (!row)
      throw notFound({
        what: "Status page",
        message: "Status page not found.",
      });
    return row;
  }

  /**
   * Whether another page (any page but `exceptId`) already uses `slug`. The
   * create/update conflict check and the AI dry run share it, so a draft is
   * rejected for exactly the slugs a write would reject.
   */
  async isSlugTaken({
    slug,
    exceptId,
  }: {
    slug: string;
    exceptId?: string;
  }): Promise<boolean> {
    const [row] = await this.deps.db
      .select({ id: statusPages.id })
      .from(statusPages)
      .where(eq(statusPages.slug, slug))
      .limit(1);
    return !!row && row.id !== exceptId;
  }

  private async assertSlugFree(slug: string, exceptId?: string): Promise<void> {
    if (await this.isSlugTaken({ slug, exceptId })) {
      throw new ORPCError("CONFLICT", {
        message: `The address "${slug}" is already in use.`,
      });
    }
  }

  async create(input: {
    title: string;
    slug: string;
    publishedEnvironmentIds?: string[];
  }): Promise<StatusPage> {
    await this.assertSlugFree(input.slug);
    const row = await this.deps.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(statusPages)
        .values({
          title: input.title,
          slug: input.slug,
          // Empty array normalizes to NULL ("all environments").
          publishedEnvironmentIds:
            input.publishedEnvironmentIds &&
            input.publishedEnvironmentIds.length > 0
              ? input.publishedEnvironmentIds
              : null,
        })
        .returning();
      await this.announceLifecycle({
        tx,
        event: "created",
        pageId: inserted.id,
      });
      return inserted;
    });
    await this.invalidateSystemReferences(row.id);
    return rowToPage(row);
  }

  async update(input: {
    id: string;
    title?: string;
    slug?: string;
    visibility?: StatusPageVisibility;
    theme?: UpdateStatusPageTheme;
    draftLayout?: StatusPageLayout;
    emailSubscriptionsEnabled?: boolean;
    emailSubscribersHourlyQuota?: number | null;
    emailVerificationRequired?: boolean;
    publishedEnvironmentIds?: string[] | null;
  }): Promise<StatusPage> {
    const current = await this.requireRow(input.id);
    if (input.slug !== undefined) await this.assertSlugFree(input.slug, input.id);
    const set: Partial<StatusPageRow> = { updatedAt: new Date() };
    if (input.title !== undefined) set.title = input.title;
    if (input.slug !== undefined) set.slug = input.slug;
    if (input.visibility !== undefined) set.visibility = input.visibility;
    if (input.theme !== undefined) {
      set.theme = applyThemeUpdate({
        current: rowTheme(current),
        update: input.theme,
      });
    }
    if (input.draftLayout !== undefined) set.draftLayout = input.draftLayout;
    if (input.emailSubscriptionsEnabled !== undefined) {
      set.emailSubscriptionsEnabled = input.emailSubscriptionsEnabled;
    }
    if (input.emailSubscribersHourlyQuota !== undefined) {
      // null resets to the platform default; a positive int sets the cap.
      set.emailSubscribersHourlyQuota = input.emailSubscribersHourlyQuota;
    }
    if (input.emailVerificationRequired !== undefined) {
      set.emailVerificationRequired = input.emailVerificationRequired;
    }
    if (input.publishedEnvironmentIds !== undefined) {
      // null OR empty both persist as NULL ("all environments"); a non-empty
      // array restricts the page to those environments.
      set.publishedEnvironmentIds =
        input.publishedEnvironmentIds &&
        input.publishedEnvironmentIds.length > 0
          ? input.publishedEnvironmentIds
          : null;
    }
    const { id: _id, ...changes } = input;
    const changedFields = Object.entries(changes)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);
    if (
      input.draftLayout !== undefined ||
      input.publishedEnvironmentIds !== undefined
    ) {
      await this.announceShownSystems({ ...current, ...set });
    }
    const row = await this.deps.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(statusPages)
        .set(set)
        .where(eq(statusPages.id, input.id))
        .returning();
      if (changedFields.length > 0) {
        await this.announceLifecycle({
          tx,
          event: "updated",
          pageId: input.id,
          changedFields,
        });
      }
      return updated;
    });
    await this.invalidateSystemReferences(input.id);
    return rowToPage(row);
  }

  /** Every resource bound by the widgets in a layout (deduped per type+id). */
  collectBoundResources(layout: StatusPageLayout): BoundResource[] {
    const seen = new Set<string>();
    const out: BoundResource[] = [];
    for (const block of layout) {
      const widget = this.deps.registry.get(block.type);
      if (!widget) continue;
      let bound: BoundResource[] = [];
      try {
        bound = widget.boundResources(block.config);
      } catch {
        // A malformed stored config can't bind anything; ignore for collection.
        bound = [];
      }
      for (const b of bound) {
        const key = bindingKey(b);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(b);
        }
      }
    }
    return out;
  }

  /**
   * Publish the draft. The middleware already verified `manage` on the page;
   * this additionally enforces the editor can READ every bound resource (you
   * cannot publish what you cannot see) using the USER-scoped client, then
   * snapshots draft -> published. Returns the exposed resources for the audit.
   */
  async publish(input: {
    id: string;
    userClient: RpcClient;
  }): Promise<{ page: StatusPage; exposed: BoundResource[] }> {
    const row = await this.requireRow(input.id);
    await this.assertEditorCanAccess(input.userClient, row.draftLayout);
    const bound = this.collectBoundResources(row.draftLayout);
    const now = new Date();
    await this.announceShownSystems({ ...row, publishedLayout: row.draftLayout });
    const updated = await this.deps.db.transaction(async (tx) => {
      const [written] = await tx
        .update(statusPages)
        .set({
          publishedLayout: row.draftLayout,
          publishedAt: now,
          updatedAt: now,
        })
        .where(eq(statusPages.id, input.id))
        .returning();
      await this.announceLifecycle({
        tx,
        event: "updated",
        pageId: input.id,
        changedFields: ["publishedLayout", "publishedAt"],
      });
      return written;
    });
    await this.invalidateSystemReferences(input.id);
    return { page: rowToPage(updated), exposed: bound };
  }

  async unpublish(id: string): Promise<StatusPage> {
    const current = await this.requireRow(id);
    await this.announceShownSystems({ ...current, publishedLayout: null });
    const row = await this.deps.db.transaction(async (tx) => {
      const [written] = await tx
        .update(statusPages)
        .set({
          publishedLayout: null,
          publishedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(statusPages.id, id))
        .returning();
      await this.announceLifecycle({
        tx,
        event: "updated",
        pageId: id,
        changedFields: ["publishedLayout", "publishedAt"],
      });
      return written;
    });
    await this.invalidateSystemReferences(id);
    return rowToPage(row);
  }

  // ----- Custom domain -----

  /**
   * Resolve a custom domain to its slug, or null. This is the read behind the
   * public-host resolver, so it gates on ALL of: `customDomainVerifiedAt` (DNS
   * ownership proven), `publishedAt` (there is a public snapshot), AND
   * `visibility === "public"`. Custom domains serve only PUBLIC pages: an
   * `authenticated` page has no way to sign in on its anonymous custom-domain
   * surface, and gating here avoids even leaking its slug via `/api/config`.
   *
   * The host is assumed already normalized by the platform registry (lowercased,
   * port-stripped); we lowercase again defensively. Registry results are cached
   * (~60s), so a freshly verified+published domain begins routing within that
   * window; conversely a REMOVED domain may keep serving its (already-public)
   * page for up to that window per pod.
   */
  async resolveByHost(host: string): Promise<{ slug: string } | null> {
    const normalized = host.trim().toLowerCase();
    if (normalized.length === 0) return null;
    const [row] = await this.deps.db
      .select({
        slug: statusPages.slug,
        visibility: statusPages.visibility,
        customDomainVerifiedAt: statusPages.customDomainVerifiedAt,
        publishedAt: statusPages.publishedAt,
      })
      .from(statusPages)
      .where(eq(statusPages.customDomain, normalized))
      .limit(1);
    if (
      !row ||
      row.customDomainVerifiedAt === null ||
      row.publishedAt === null ||
      row.visibility !== "public"
    ) {
      return null;
    }
    return { slug: row.slug };
  }

  /**
   * True when `host` is a CONFIGURED custom domain (some page claims it),
   * regardless of whether it is currently SERVABLE (verified + published +
   * public). Lets the platform serve a dedicated "not available" public page for
   * a known-but-not-live domain instead of falling through to the admin SPA.
   * Leaks only yes/no for the exact queried host - never the slug or page state.
   */
  async isConfiguredDomain(host: string): Promise<boolean> {
    const normalized = host.trim().toLowerCase();
    if (normalized.length === 0) return false;
    const [row] = await this.deps.db
      .select({ id: statusPages.id })
      .from(statusPages)
      .where(eq(statusPages.customDomain, normalized))
      .limit(1);
    return row !== undefined;
  }

  async setCustomDomain(input: {
    id: string;
    domain: string;
  }): Promise<StatusPage> {
    const existing = await this.requireRow(input.id);
    const domain = input.domain.trim().toLowerCase();
    const reserved = reservedDomainReason({
      domain,
      primaryHost: this.deps.primaryHost,
    });
    if (reserved) throw new ORPCError("BAD_REQUEST", { message: reserved });
    const [clash] = await this.deps.db
      .select({ id: statusPages.id })
      .from(statusPages)
      .where(eq(statusPages.customDomain, domain))
      .limit(1);
    if (clash && clash.id !== input.id) {
      throw new ORPCError("CONFLICT", {
        message: `The domain "${domain}" is already used by another status page.`,
      });
    }
    // No-op re-save of the SAME domain must NOT reset a proven verification (a
    // verified domain may be serving live visitors). Only a genuine domain
    // CHANGE issues a fresh token + clears verification, so the new host does not
    // route until ownership is re-proven via verifyCustomDomain.
    const domainChanged = existing.customDomain !== domain;
    const set: Partial<StatusPageRow> = {
      customDomain: domain,
      updatedAt: new Date(),
    };
    if (domainChanged || !existing.customDomainToken) {
      set.customDomainToken = `cs-verify-${crypto.randomUUID()}`;
    }
    if (domainChanged) {
      set.customDomainVerifiedAt = null;
    }
    const row = await this.deps.db.transaction(async (tx) => {
      const [written] = await tx
        .update(statusPages)
        .set(set)
        .where(eq(statusPages.id, input.id))
        .returning();
      await this.announceLifecycle({
        tx,
        event: "updated",
        pageId: input.id,
        changedFields: ["customDomain"],
      });
      return written;
    });
    return rowToPage(row);
  }

  async verifyCustomDomain(input: { id: string }): Promise<StatusPage> {
    const row = await this.requireRow(input.id);
    if (!row.customDomain || !row.customDomainToken) {
      throw new ORPCError("BAD_REQUEST", {
        message: "No custom domain is configured for this page.",
      });
    }
    const checked = {
      domain: row.customDomain,
      token: row.customDomainToken,
    };
    const recordName = customDomainTxtRecordName(row.customDomain);
    const ok = await verifyDomainTxt({
      recordName,
      token: row.customDomainToken,
      resolveTxt: this.deps.txtResolver,
    });
    if (!ok) {
      throw new ORPCError("BAD_REQUEST", {
        message:
          `No TXT record "${recordName}" with the expected value was found. ` +
          "DNS changes can take a few minutes to propagate; try again shortly.",
      });
    }
    const now = new Date();
    const updated = await this.deps.db.transaction(async (tx) => {
      // Only for the domain and token that were just checked: they may have
      // changed while the DNS answer was on its way.
      const [written] = await tx
        .update(statusPages)
        .set({ customDomainVerifiedAt: now, updatedAt: now })
        .where(
          and(
            eq(statusPages.id, input.id),
            eq(statusPages.customDomain, checked.domain),
            eq(statusPages.customDomainToken, checked.token),
          ),
        )
        .returning();
      if (!written) {
        throw new ORPCError("CONFLICT", {
          message:
            "The custom domain changed while it was being verified. Verify the new domain.",
        });
      }
      await this.announceLifecycle({
        tx,
        event: "updated",
        pageId: input.id,
        changedFields: ["customDomain"],
      });
      return written;
    });
    return rowToPage(updated);
  }

  async removeCustomDomain(input: { id: string }): Promise<StatusPage> {
    await this.requireRow(input.id);
    const row = await this.deps.db.transaction(async (tx) => {
      const [written] = await tx
        .update(statusPages)
        .set({
          customDomain: null,
          customDomainToken: null,
          customDomainVerifiedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(statusPages.id, input.id))
        .returning();
      await this.announceLifecycle({
        tx,
        event: "updated",
        pageId: input.id,
        changedFields: ["customDomain"],
      });
      return written;
    });
    return rowToPage(row);
  }

  async remove(id: string): Promise<boolean> {
    const deleted = await this.deps.db.transaction(async (tx) => {
      const rows = await tx
        .delete(statusPages)
        .where(eq(statusPages.id, id))
        .returning({ id: statusPages.id });
      if (rows.length > 0) {
        await this.announceLifecycle({ tx, event: "deleted", pageId: id });
      }
      return rows;
    });
    await this.invalidateSystemReferences(id);
    return deleted.length > 0;
  }

  /** Build the page -> component -> systems index (uncached). */
  private async loadSystemReferenceIndex(): Promise<SystemReferencePage[]> {
    const rows = await this.deps.db
      .select({
        id: statusPages.id,
        title: statusPages.title,
        slug: statusPages.slug,
        draftLayout: statusPages.draftLayout,
        publishedLayout: statusPages.publishedLayout,
        publishedEnvironmentIds: statusPages.publishedEnvironmentIds,
      })
      .from(statusPages);
    return this.indexSystemReferences(rows);
  }

  /** Tell the inheritance edge which systems a page shows once `next` is stored. */
  private async announceShownSystems(next: StatusPageRow): Promise<void> {
    const { beforeLinksChange } = this.deps;
    if (!beforeLinksChange) return;
    const index = await this.indexSystemReferences([next]);
    await beforeLinksChange({
      id: next.id,
      parentIds: systemIdsOfPage({ index, pageId: next.id }),
    });
  }

  private async indexSystemReferences(
    rows: Array<
      SystemReferencePageRow & Pick<StatusPageRow, "publishedEnvironmentIds">
    >,
  ): Promise<SystemReferencePage[]> {
    const envByPage = new Map(
      rows.map((row) => [row.id, row.publishedEnvironmentIds]),
    );
    return buildSystemReferenceIndex({
      rows,
      registry: this.deps.registry,
      contextFor: (row) =>
        this.loadPublishedForResolve({
          publishedEnvironmentIds: envByPage.get(row.id) ?? null,
        }).ctx,
      logger: this.deps.logger,
    });
  }

  /** Drop the cached system-references index after any page write. */
  private async invalidateSystemReferences(pageId: string): Promise<void> {
    try {
      await this.invalidateSystemReferenceIndex(pageId);
    } finally {
      await this.announceLinksChanged();
    }
  }

  private async announceLinksChanged(): Promise<void> {
    try {
      await this.deps.onLinksChanged?.();
    } catch (error) {
      this.deps.logger.warn(
        `status-page: could not announce link change: ${extractErrorMessage(error)}`,
      );
    }
  }

  private async invalidateSystemReferenceIndex(pageId: string): Promise<void> {
    const { systemRefsCache, onSystemReferencesChanged } = this.deps;
    if (!systemRefsCache) return;
    if (!onSystemReferencesChanged) {
      await systemRefsCache.invalidate();
      return;
    }
    try {
      // The cached index still holds the page's OLD systems until it is
      // invalidated; the reload afterwards holds the NEW ones.
      const before = await systemRefsCache.wrapIndex(() =>
        this.loadSystemReferenceIndex(),
      );
      await systemRefsCache.invalidate();
      const after = await systemRefsCache.wrapIndex(() =>
        this.loadSystemReferenceIndex(),
      );
      const systemIds = changedSystemIds({ before, after, pageId });
      if (systemIds.length > 0) {
        await onSystemReferencesChanged({ pageId, systemIds });
      }
    } catch (error) {
      this.deps.logger.warn(
        `status-page: could not announce system reference change for ${pageId}: ${extractErrorMessage(error)}`,
      );
      await systemRefsCache.invalidate();
    }
  }

  /**
   * Status pages that show `systemId` (published layout for a published
   * page, draft otherwise), with the label each component shows it under.
   * Per-page read access is the caller's read `scope` (the shared index is
   * small and cached, so the narrowing runs over it in memory).
   */
  async listSystemReferences({
    systemId,
    scope,
  }: {
    systemId: string;
    scope: ReadScope;
  }): Promise<StatusPageSystemReferences> {
    const index = this.deps.systemRefsCache
      ? await this.deps.systemRefsCache.wrapIndex(() =>
          this.loadSystemReferenceIndex(),
        )
      : await this.loadSystemReferenceIndex();
    const readable = new Set(
      filterIdsByReadScope({ scope, ids: index.map((page) => page.id) }),
    );
    return selectSystemReferences({
      index: index.filter((page) => readable.has(page.id)),
      systemId,
    });
  }

  private async loadIndex(): Promise<SystemReferencePage[]> {
    return this.deps.systemRefsCache
      ? this.deps.systemRefsCache.wrapIndex(() =>
          this.loadSystemReferenceIndex(),
        )
      : this.loadSystemReferenceIndex();
  }

  /**
   * The systems each page shows (ONE read of the shared-cache index): the
   * `parentsOf` half of the team-access inheritance edge. A page that shows no
   * system is absent, so it keeps direct grants only.
   */
  async listSystemIdsByPages(input: {
    pageIds: string[];
  }): Promise<Map<string, string[]>> {
    const wanted = new Set(input.pageIds);
    const result = new Map<string, string[]>();
    for (const page of await this.loadIndex()) {
      if (!wanted.has(page.id)) continue;
      result.set(page.id, systemIdsOfPage({ index: [page], pageId: page.id }));
    }
    return result;
  }

  /** The pages that show each system: the `childrenOf` half of the edge. */
  async listPageIdsBySystems(input: {
    systemIds: string[];
  }): Promise<Map<string, string[]>> {
    const wanted = new Set(input.systemIds);
    const result = new Map<string, string[]>();
    for (const page of await this.loadIndex()) {
      for (const systemId of systemIdsOfPage({ index: [page], pageId: page.id })) {
        if (!wanted.has(systemId)) continue;
        const list = result.get(systemId);
        if (list) list.push(page.id);
        else result.set(systemId, [page.id]);
      }
    }
    return result;
  }

  /**
   * The pages that would show no system any more once `systemIds` leave
   * `container` (a group a widget shows, or an environment the page publishes).
   * A system the page also names itself stays, whatever group it leaves.
   */
  async listPagesLosingSystems({
    container,
    systemIds,
  }: {
    container: { type: string; id: string };
    systemIds: string[];
  }): Promise<string[]> {
    const leaving = new Set(systemIds);
    const index = await this.loadIndex();
    const candidates = index.flatMap((page) => {
      const shown = systemIdsOfPage({ index: [page], pageId: page.id });
      return shown.length > 0 && shown.every((id) => leaving.has(id))
        ? [page.id]
        : [];
    });
    if (candidates.length === 0) return [];
    const rows = await this.deps.db
      .select()
      .from(statusPages)
      .where(inArray(statusPages.id, candidates));
    return rows.flatMap((row) => {
      if (row.publishedEnvironmentIds?.includes(container.id)) return [row.id];
      const bound = effectiveReferenceLayout(row).layout.flatMap((block) =>
        this.boundResourcesOf(block),
      );
      const names = (type: string, ids: Set<string>) =>
        bound.some((r) => r.resourceType === type && ids.has(r.resourceId));
      return names(container.type, new Set([container.id])) &&
        !names(statusPageParentResource.resourceType, leaving)
        ? [row.id]
        : [];
    });
  }

  private boundResourcesOf(block: StatusPageLayout[number]) {
    try {
      return this.deps.registry.get(block.type)?.boundResources(block.config) ?? [];
    } catch {
      // An unreadable config shows nothing, so it binds nothing.
      return [];
    }
  }

  /** The systems pages show may have changed outside this plugin. */
  async forgetSystemReferences(): Promise<void> {
    await this.deps.systemRefsCache?.invalidate();
  }

  /** Every problem of a layout's block configs (empty when it is valid). */
  validateLayout({
    layout,
    stored,
  }: {
    layout: readonly LayoutBlockInput[];
    stored?: readonly LayoutBlockInput[];
  }): LayoutIssue[] {
    return validateLayoutConfigs({ layout, stored, registry: this.deps.registry });
  }

  listWidgetTypes(): WidgetTypeDescriptor[] {
    return this.deps.registry.list().map((w) => {
      const configSchema = toInputJsonSchema(w.config.schema);
      return {
        id: w.qualifiedId,
        displayName: resolveText(w.label),
        description: resolveText(w.description),
        category: w.category,
        binding: w.binding,
        ...(w.subscriptionCategory
          ? {
              subscriptionCategory: {
                id: `${w.ownerPluginId}.${w.subscriptionCategory.id}`,
                label: resolveText(w.subscriptionCategory.label),
                defaultEnabled: w.subscriptionCategory.defaultEnabled ?? true,
              },
            }
          : {}),
        configSchema,
        defaultConfig: widgetConfigDefaults(w.config.schema),
        exampleConfig: deriveWidgetExampleConfig({
          configSchema,
          example: w.example,
        }),
        resourceFields: widgetResourceFields(configSchema),
        previewFromConfig: w.previewFromConfig ?? false,
      };
    });
  }

  /**
   * "Cannot publish what you cannot see." For each widget that binds resources,
   * delegate the access check to the widget's own `assertBindingsReadable` (the
   * OWNING plugin knows how to verify its resource types). FAILS CLOSED: a
   * binding widget that provides no such check rejects the publish — the
   * platform never silently passes an unverifiable binding.
   */
  private async assertEditorCanAccess(
    userClient: RpcClient,
    layout: StatusPageLayout,
  ): Promise<void> {
    for (const block of layout) {
      const widget = this.deps.registry.get(block.type);
      if (!widget) continue;
      if (this.collectBoundResources([block]).length === 0) continue;
      if (!widget.assertBindingsReadable) {
        throw new ORPCError("FORBIDDEN", {
          message:
            `The "${resolveText(widget.label)}" widget binds resources but provides ` +
            "no access check, so it cannot be published.",
        });
      }
      try {
        await widget.assertBindingsReadable({ userClient, config: block.config });
      } catch (error) {
        throw new ORPCError("FORBIDDEN", {
          message: extractErrorMessage(
            error,
            "You can only publish widgets bound to resources you can access.",
          ),
        });
      }
    }
  }

  /**
   * The same rule for a draft: every block that binds something new must be
   * readable for the caller. Blocks that only keep what the page already bound
   * stay as they are, so a page stays editable for its other editors.
   */
  async assertAddedBindingsReadable({
    userClient,
    previous,
    next,
    checkedResourceType,
  }: {
    userClient: RpcClient;
    previous: StatusPageLayout;
    next: StatusPageLayout;
    /** A type the caller's access was already checked for. */
    checkedResourceType?: string;
  }): Promise<void> {
    const known = new Set(this.collectBoundResources(previous).map((b) => bindingKey(b)));
    await this.assertEditorCanAccess(
      userClient,
      next.filter((block) =>
        this.collectBoundResources([block]).some(
          (b) => b.resourceType !== checkedResourceType && !known.has(bindingKey(b)),
        ),
      ),
    );
  }

  /**
   * The blocks of a draft whose data the caller may see: what is published
   * already, and what the caller can read.
   */
  private async previewableBlocks({
    row,
    userClient,
  }: {
    row: StatusPageRow;
    userClient: RpcClient;
  }): Promise<Set<string>> {
    const allowed = new Set<string>();
    for (const block of row.draftLayout) {
      const live = row.publishedLayout?.some(
        (published) =>
          published.type === block.type &&
          isDeepStrictEqual(published.config, block.config),
      );
      if (!live) {
        try {
          await this.assertEditorCanAccess(userClient, [block]);
        } catch {
          continue;
        }
      }
      allowed.add(block.id);
    }
    return allowed;
  }

  /**
   * Resolve a PUBLISHED page for the public surface. Returns null when no page
   * matches, the page is unpublished, or its visibility excludes the caller —
   * never revealing that an unpublished/private page exists. Each block is
   * resolved via its widget's `resolvePublic` (trusted reads) and re-validated
   * against the widget's DTO schema, so only allow-listed fields are emitted; a
   * resolver error degrades that one block to `data: null`, never the page.
   */
  /**
   * Load a PUBLISHED page row (applying the same publish + visibility gate as
   * the public surface) and build the per-resolve widget context. Shared by
   * `resolvePublished` and the per-item detail resolvers so the ctx (memo,
   * trusted rpc client, published-environment scope) is built ONE way and can
   * never drift. Returns null when no page matches / is unpublished / the
   * visibility excludes the caller.
   */
  private loadPublishedForResolve(
    row: Pick<StatusPageRow, "publishedEnvironmentIds">,
    request: ResolveRequestInfo = {},
    layout?: StatusPageLayout,
  ): { ctx: WidgetResolveContext } {
    // Per-resolve memo so a page with many widgets shares expensive reads (e.g.
    // the full catalog) instead of re-fetching per widget on every public hit.
    const memo = new Map<string, Promise<unknown>>();
    const ctx: WidgetResolveContext = {
      rpcClient: this.deps.rpcClient,
      cache: <T,>({
        key,
        loader,
      }: {
        key: string;
        loader: () => Promise<T>;
      }): Promise<T> => {
        const existing = memo.get(key);
        if (existing) return existing as Promise<T>;
        const created = loader();
        memo.set(key, created);
        return created;
      },
      locale: request.locale ?? "en",
      now: new Date(),
      ...(request.signal === undefined ? {} : { signal: request.signal }),
      // Per-page environment scope (undefined = all envs). Threaded into every
      // widget resolve AND the subscribableSystems resolution below, so what the
      // page shows and what it offers for subscription agree by construction.
      publishedEnvironmentIds: effectivePublishedEnvironmentIds(row),
      // One public name per system for the WHOLE page (see the context doc).
      ...(layout === undefined
        ? {}
        : { publicSystemLabels: pagePublicSystemLabels({ layout, registry: this.deps.registry }) }),
    };
    return { ctx };
  }

  /**
   * The subscriber categories a page offers: those its own blocks' widgets
   * declare (deduped, in block order). Drives the public subscribe form.
   */
  private pageSubscriptionCategories({
    layout,
  }: {
    layout: StatusPageLayout;
  }): SubscriptionCategoryDescriptor[] {
    const all = new Map(
      this.deps.registry.listSubscriptionCategories().map((c) => [c.id, c]),
    );
    const out = new Map<string, SubscriptionCategoryDescriptor>();
    for (const block of layout) {
      const widget = this.deps.registry.get(block.type);
      if (!widget) continue;
      const id = subscriptionCategoryIdOf({ widget });
      const category = id === undefined ? undefined : all.get(id);
      if (category && !out.has(category.id)) {
        out.set(category.id, {
          id: category.id,
          label: category.label,
          defaultEnabled: category.defaultEnabled,
        });
      }
    }
    return [...out.values()];
  }

  private async loadPublishedRow(input: {
    slug: string;
    isAuthenticated: boolean;
  }): Promise<StatusPageRow | null> {
    const [row] = await this.deps.db
      .select()
      .from(statusPages)
      .where(eq(statusPages.slug, input.slug))
      .limit(1);
    if (!row || row.publishedLayout === null) return null;
    const visibility = rowVisibility(row);
    if (visibility === "authenticated" && !input.isAuthenticated) return null;
    return row;
  }

  /**
   * Resolve each block through its widget's `resolvePublic` and re-validate it
   * against the widget's DTO schema. A resolver error degrades that block to
   * `data: null`, never the page. Shared by the public page and the builder
   * preview so both show exactly the same data.
   */
  private async resolveBlocks(input: {
    layout: StatusPageLayout;
    ctx: WidgetResolveContext;
    slug: string;
    /** Leaves a block without data, like one that failed. */
    withholds?: (block: StatusPageLayout[number]) => boolean;
    onRemote?: (widgetTypeId: string, packageName: string) => void;
  }): Promise<ResolvedBlock[]> {
    const blocks: ResolvedBlock[] = [];
    for (const block of input.layout) {
      const widget = this.deps.registry.get(block.type);
      if (!widget) continue;
      if (widget.rendererRemote) {
        input.onRemote?.(block.type, widget.rendererRemote);
      }
      let data: unknown = null;
      try {
        if (!input.withholds?.(block)) {
          const raw = await widget.resolvePublic({
            config: block.config,
            ctx: input.ctx,
          });
          data = widget.dtoSchema.parse(raw);
        }
      } catch (error) {
        this.deps.logger.warn("Status page widget failed to resolve", {
          slug: input.slug,
          blockType: block.type,
          error: extractErrorMessage(error),
        });
        data = null;
      }
      blocks.push({
        id: block.id,
        type: block.type,
        dtoVersion: widget.dtoVersion,
        ...(block.label === undefined ? {} : { label: block.label }),
        data,
      });
    }
    return blocks;
  }

  /**
   * The saved draft resolved with real data for the builder preview (UX critic
   * M8: the preview showed "(live on published page)" boxes). Uses the same
   * resolver and environment scope as the published page; null when the page
   * does not exist. Access is the page read rule (checked by the contract); a
   * block that is not published yet and shows something the caller cannot read
   * comes without data.
   */
  async resolveDraftPreview(input: {
    id: string;
    /** Reads as the caller. Absent for a trusted service. */
    userClient?: RpcClient;
    request?: ResolveRequestInfo;
  }): Promise<StatusPagePreview | null> {
    const [row] = await this.deps.db
      .select()
      .from(statusPages)
      .where(eq(statusPages.id, input.id))
      .limit(1);
    if (!row) return null;
    const { ctx } = this.loadPublishedForResolve(
      row,
      input.request,
      row.draftLayout,
    );
    const allowed = input.userClient
      ? await this.previewableBlocks({ row, userClient: input.userClient })
      : undefined;
    const blocks = await this.resolveBlocks({
      layout: row.draftLayout,
      ctx,
      slug: row.slug,
      ...(allowed ? { withholds: (block) => !allowed.has(block.id) } : {}),
    });
    return { blocks, generatedAt: new Date().toISOString() };
  }

  async resolvePublished(input: {
    slug: string;
    isAuthenticated: boolean;
    request?: ResolveRequestInfo;
  }): Promise<PublishedStatusPage | null> {
    const row = await this.loadPublishedRow(input);
    if (!row || row.publishedLayout === null) return null;
    const locale = (input.request?.locale ?? "en").slice(0, MAX_LOCALE_LENGTH);
    const layout = row.publishedLayout;
    // Whether the caller may see the page was just read; what it shows is shared
    // between the visitors of a few seconds. The row's time is in the key, so an
    // edit shows at once. No visitor's `signal`: it would end the others' page.
    const loader = () => this.renderPublished({ row, layout, locale });
    return this.deps.publishedPages
      ? this.deps.publishedPages.wrap({
          key: `${row.id}:${row.updatedAt.getTime()}:${locale}`,
          loader,
        })
      : loader();
  }

  private async renderPublished({
    row,
    layout,
    locale,
  }: {
    row: StatusPageRow;
    layout: StatusPageLayout;
    locale: string;
  }): Promise<PublishedStatusPage> {
    const { ctx } = this.loadPublishedForResolve(row, { locale }, layout);

    // Renderer remotes this page needs (third-party widgets only; built-ins are
    // bundled). Deduped by widget type so the public bundle loads each once.
    const remoteByType = new Map<string, string>();

    const blocks = await this.resolveBlocks({
      layout: layout,
      ctx,
      slug: row.slug,
      onRemote: (type, packageName) => remoteByType.set(type, packageName),
    });

    // The systems the subscribe form can offer a per-system scope for, resolved
    // from the SAME live scope source the fan-out uses (so the picker can never
    // offer a system the page does not surface). Only needed when the page
    // accepts subscriptions; skip the extra catalog reads otherwise.
    const emailSubscriptions = acceptsEmailSubscribers(row);
    const subscribableSystems = emailSubscriptions
      ? await resolveSubscribableSystems({
          layout: layout,
          registry: this.deps.registry,
          ctx,
          logger: this.deps.logger,
          slug: row.slug,
        })
      : [];

    return {
      slug: row.slug,
      title: row.title,
      theme: rowTheme(row),
      blocks,
      // One rollup over the blocks we just resolved (partial while only some
      // systems are down, else the worst). Derived from
      // their public DTOs only (no domain reach-in), so the banner reflects
      // exactly what the page already shows.
      overallStatus: deriveOverallStatus({ blocks }),
      rendererRemotes: [...remoteByType].map(([widgetTypeId, packageName]) => ({
        widgetTypeId,
        packageName,
      })),
      emailSubscriptionsEnabled: emailSubscriptions,
      emailConfirmationRequired: row.emailVerificationRequired,
      subscribableSystems,
      subscriptionCategories: this.pageSubscriptionCategories({
        layout: layout,
      }),
      generatedAt: new Date().toISOString(),
    };
  }

  /**
   * Public-safe FULL detail for a single item (incident / maintenance) on a
   * published page, for the dedicated detail page. GATED against enumeration /
   * IDOR the same way the block is: we iterate ONLY the published layout's
   * blocks of `widgetTypeId` and call each matching widget's `resolveDetail`,
   * which itself scope-checks the id against the block's live bound systems and
   * returns null for anything the block does not surface. So a detail page can
   * never reveal an item the page's own widget would not show. Unlike the block
   * (which caps the update timeline to `maxUpdates` and omits the long-form
   * description), `resolveDetail` returns the item with ALL its public updates
   * and its description - the whole point of the detail page (Items 4/5/6). The
   * returned value is the widget's own already-allow-listed DTO item, so no
   * internal field can leak. Returns null when the page does not exist / is not
   * visible / no block surfaces the id / the widget has no detail resolver.
   */
  private async resolvePublishedDetail<T>(input: {
    slug: string;
    id: string;
    isAuthenticated: boolean;
    widgetTypeId: string;
    itemSchema: z.ZodType<T>;
    request?: ResolveRequestInfo;
  }): Promise<T | null> {
    const row = await this.loadPublishedRow({
      slug: input.slug,
      isAuthenticated: input.isAuthenticated,
    });
    if (!row || row.publishedLayout === null) return null;
    const { ctx } = this.loadPublishedForResolve(
      row,
      input.request,
      row.publishedLayout,
    );
    for (const block of row.publishedLayout) {
      if (block.type !== input.widgetTypeId) continue;
      const widget = this.deps.registry.get(block.type);
      if (!widget?.resolveDetail) continue;
      let raw: unknown;
      try {
        raw = await widget.resolveDetail({
          id: input.id,
          config: block.config,
          ctx,
        });
      } catch (error) {
        this.deps.logger.warn("Status page detail widget failed to resolve", {
          slug: row.slug,
          blockType: block.type,
          error: extractErrorMessage(error),
        });
        continue;
      }
      if (raw === null) continue;
      // Validate against the widget's OWN item shape so the detail path fails
      // closed exactly like `resolvePublished` does for the block DTO.
      const parsed = input.itemSchema.safeParse(raw);
      if (parsed.success) return parsed.data;
    }
    return null;
  }

  /** Public-safe FULL detail for a single incident. See resolvePublishedDetail. */
  async resolvePublishedIncident(input: {
    slug: string;
    id: string;
    isAuthenticated: boolean;
    request?: ResolveRequestInfo;
  }): Promise<IncidentDtoItem | null> {
    return this.resolvePublishedDetail({
      ...input,
      widgetTypeId: BUILTIN_WIDGET_IDS.incidents,
      itemSchema: IncidentDtoItemSchema,
    });
  }

  /** Public-safe FULL detail for a single maintenance. See resolvePublishedDetail. */
  async resolvePublishedMaintenance(input: {
    slug: string;
    id: string;
    isAuthenticated: boolean;
    request?: ResolveRequestInfo;
  }): Promise<MaintenanceDtoItem | null> {
    return this.resolvePublishedDetail({
      ...input,
      widgetTypeId: BUILTIN_WIDGET_IDS.maintenance,
      itemSchema: MaintenanceDtoItemSchema,
    });
  }

  /**
   * Which of these cross-entity references does THIS published page surface?
   *
   * Backs mention resolution on a public page: an update saying "caused by
   * #Database upgrade" becomes a link to that maintenance's public detail page,
   * but only when the same page actually publishes it.
   *
   * The gate is deliberately the SAME one the detail page uses - a reference
   * resolves exactly when `resolveDetail` would return the item - so the link
   * can never lead somewhere the page would refuse to render. That closes the
   * confidentiality hole directly: an internal-only incident referenced from a
   * public update stays plain text, because no block on this page surfaces it.
   *
   * Which widget owns a mention type is declared BY the widget
   * ({@link WidgetTypeDefinition.mentionType}), so this stays ignorant of what
   * `"incident"` means.
   */
  async resolvePublicMentions(input: {
    slug: string;
    refs: Array<{ type: string; id: string }>;
    isAuthenticated: boolean;
    request?: ResolveRequestInfo;
  }): Promise<Array<{ type: string; id: string; detailKind: string }>> {
    if (input.refs.length === 0) return [];

    const row = await this.loadPublishedRow({
      slug: input.slug,
      isAuthenticated: input.isAuthenticated,
    });
    if (!row || row.publishedLayout === null) return [];

    const { ctx } = this.loadPublishedForResolve(
      row,
      input.request,
      row.publishedLayout,
    );

    // What is still to be found, by mention type. Blocks are asked one after the
    // other for everything at once, so the work of a request follows the page,
    // not the number of ids a visitor sends.
    const open = new Map<string, Set<string>>();
    for (const ref of input.refs) {
      const ids = open.get(ref.type) ?? new Set();
      ids.add(ref.id);
      open.set(ref.type, ids);
    }

    const resolved: Array<{ type: string; id: string; detailKind: string }> = [];
    for (const block of row.publishedLayout) {
      const widget = this.deps.registry.get(block.type);
      if (!widget?.mentionType || widget.detailKind === undefined) continue;
      const ids = open.get(widget.mentionType);
      if (!ids || ids.size === 0) continue;
      try {
        const surfaced = await surfacedIds({
          widget,
          ids: [...ids],
          config: block.config,
          ctx,
        });
        for (const id of surfaced) {
          if (!ids.delete(id)) continue;
          resolved.push({ type: widget.mentionType, id, detailKind: widget.detailKind });
        }
      } catch (error) {
        // Same posture as `resolvePublishedDetail`: a failing widget makes
        // its references unlinkable, never accidentally linkable.
        this.deps.logger.warn("Status page mention widget failed to resolve", {
          slug: row.slug,
          blockType: block.type,
          error: extractErrorMessage(error),
        });
      }
    }
    return resolved;
  }
}

/** Which of `ids` a block surfaces, the way its detail page would answer. */
async function surfacedIds({
  widget,
  ids,
  config,
  ctx,
}: {
  widget: RegisteredWidgetType;
  ids: string[];
  config: unknown;
  ctx: WidgetResolveContext;
}): Promise<string[]> {
  if (widget.resolveSurfacedIds) {
    return widget.resolveSurfacedIds({ ids, config, ctx });
  }
  const found: string[] = [];
  if (!widget.resolveDetail) return found;
  for (const id of ids) {
    const item = await widget.resolveDetail({ id, config, ctx });
    if (item !== null) found.push(id);
  }
  return found;
}

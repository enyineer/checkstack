import { ORPCError } from "@orpc/server";
import {
  readScopeOf,
  implementContract,
} from "@checkstack/backend-api";
import {
  statusPageAccess,
  statusPageContract } from "@checkstack/status-page-common";
import { isRuleGranted, type AccessRule } from "@checkstack/common";
import { statusPageParentResource } from "@checkstack/status-page-common";
import { wideningChanges } from "./publication-gate";
import { findUnmanageableAddedSystems } from "./system-gate";
import { statusPageHooks } from "@checkstack/status-page-backend-api";
import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
} from "@checkstack/backend-api";
import type { ResolveRequestInfo, StatusPageService } from "./service";
import { describeLayoutIssues } from "./layout-validation";
import type { SubscriberService } from "./subscriber-service";

const os = implementContract(statusPageContract);

export interface StatusPageRouterDeps {
  service: StatusPageService;
  subscriberService: SubscriberService;
  /** Loopback base URL for the checks that read as the caller. */
  internalUrl: string;
  /** Replaced in tests. */
  createUserClient?: typeof createUserScopedRpcClient;
}

/** The widget-resolve request info of an incoming public request. */
function requestInfoOf({
  headers,
  signal,
}: {
  headers: Headers | undefined;
  signal: AbortSignal | undefined;
}): ResolveRequestInfo {
  const raw = headers?.get("accept-language")?.split(",")[0]?.split(";")[0]?.trim();
  return {
    ...(raw ? { locale: raw } : {}),
    ...(signal === undefined ? {} : { signal }),
  };
}

export function createStatusPageRouter({
  service,
  subscriberService,
  internalUrl,
  createUserClient = createUserScopedRpcClient,
}: StatusPageRouterDeps) {
  /** A client that reads as the caller, so a check sees what the caller sees. */
  const userClientOf = (headers: Headers | undefined) =>
    createUserClient({
      internalUrl,
      forwardHeaders: forwardableAuthHeadersFrom(headers),
    });

  const listStatusPages = os.listStatusPages.handler(async ({ context }) => ({
    pages: await service.list({ scope: readScopeOf({ context }) }),
  }));

  const getStatusPage = os.getStatusPage.handler(async ({ input }) =>
    service.get(input.id),
  );

  const listSystemReferences = os.listSystemReferences.handler(
    async ({ input, context }) =>
      service.listSystemReferences({
        systemId: input.systemId,
        scope: readScopeOf({ context }),
      }),
  );

  const createStatusPage = os.createStatusPage.handler(async ({ input }) => {
    // `teamId` is consumed by the create-mode middleware (it resolves + writes
    // the owning-team grant); the table has no team column, so strip it here.
    const { teamId: _teamId, ...rest } = input;
    return service.create(rest);
  });

  const updateStatusPage = os.updateStatusPage.handler(
    async ({ input: rawInput, context }) => {
      // An omitted block config is the widget's defaults (`{}` parses to them).
      const input = {
        ...rawInput,
        draftLayout: rawInput.draftLayout?.map((block) => ({
          ...block,
          config: block.config ?? {},
        })),
      };
      const existing = await service.get(input.id);
      const user = context.user;
      const holds = (rule: AccessRule) =>
        user?.type === "service" ||
        (!!user &&
          isRuleGranted({ granted: user.accessRules ?? [], rule: rule.qualifiedId }));
      const widened = existing
        ? wideningChanges({ page: existing, changes: input })
        : [];
      if (widened.length > 0 && !holds(statusPageAccess.publication)) {
        throw new ORPCError("FORBIDDEN", {
          message: `The page is published, so only somebody who may publish status pages can ${widened.join(" and ")}.`,
        });
      }
      if (input.draftLayout !== undefined) {
        // Every block config must fit its widget's schema (the same rule the
        // builder shows inline and the AI dry run applies). All issues at once.
        const issues = service.validateLayout({
          layout: input.draftLayout,
          stored: existing?.draftLayout,
        });
        if (issues.length > 0) {
          throw new ORPCError("BAD_REQUEST", {
            message: describeLayoutIssues(issues),
            data: {
              code: "CONFIG_VALIDATION",
              issues: issues.map((issue) => ({
                path: ["draftLayout", ...issue.path],
                message: issue.message,
              })),
            },
          });
        }
        // A page inherits access through EVERY system its widgets show, so a
        // caller without the global manage rule may only ADD systems they can
        // manage (otherwise they lock themselves out of the page they edit).
        const systemIdsOf = (layout: Parameters<typeof service.collectBoundResources>[0]) =>
          service
            .collectBoundResources(layout)
            .filter((b) => b.resourceType === statusPageParentResource.resourceType)
            .map((b) => b.resourceId);
        const managesAllPages = holds(statusPageAccess.page.manage);
        const unmanageable = await findUnmanageableAddedSystems({
          user,
          auth: context.auth,
          previousSystemIds: existing ? systemIdsOf(existing.draftLayout) : [],
          nextSystemIds: systemIdsOf(input.draftLayout),
          hasGlobalOverride: managesAllPages,
        });
        if (unmanageable.length > 0) {
          throw new ORPCError("FORBIDDEN", {
            message: `You need the Editor role on every system a page shows. Not manageable: ${unmanageable.join(", ")}.`,
          });
        }
        // The preview shows real data, so a draft may only bind what its author
        // can see. Systems whose Editor role was just checked need no second look.
        if (user?.type !== "service") {
          await service.assertAddedBindingsReadable({
            userClient: userClientOf(context.requestHeaders),
            previous: existing?.draftLayout ?? [],
            next: input.draftLayout,
            ...(managesAllPages
              ? {}
              : { checkedResourceType: statusPageParentResource.resourceType }),
          });
        }
      }
      return service.update(input);
    },
  );

  const publishStatusPage = os.publishStatusPage.handler(
    async ({ input, context }) => {
      const userClient = userClientOf(context.requestHeaders);
      const { page, exposed } = await service.publish({
        id: input.id,
        userClient,
      });
      const publishedBy = context.user
        ? context.user.type === "service"
          ? `service:${context.user.pluginId}`
          : context.user.id
        : "system";
      await context.emitHook({
        hook: statusPageHooks.published,
        payload: {
          pageId: page.id,
          slug: page.slug,
          exposedResources: exposed.map(
            (b) => `${b.resourceType}:${b.resourceId}`,
          ),
          publishedBy,
          publishedAt: page.publishedAt ?? new Date().toISOString(),
        },
      });
      return page;
    },
  );

  const unpublishStatusPage = os.unpublishStatusPage.handler(
    async ({ input }) => service.unpublish(input.id),
  );

  const setCustomDomain = os.setCustomDomain.handler(async ({ input }) =>
    service.setCustomDomain(input),
  );

  const verifyCustomDomain = os.verifyCustomDomain.handler(async ({ input }) =>
    service.verifyCustomDomain(input),
  );

  const removeCustomDomain = os.removeCustomDomain.handler(async ({ input }) =>
    service.removeCustomDomain(input),
  );

  const deleteStatusPage = os.deleteStatusPage.handler(async ({ input }) => {
    // Reconcile subscribers on deletion: explicitly remove them (and thereby
    // invalidate every pending verify/unsubscribe token) BEFORE the page row
    // goes. The FK is ON DELETE CASCADE too, so this is defense-in-depth - no
    // orphan rows, no possible post-deletion send.
    await subscriberService.removeAllForPage(input.id);
    return { deleted: await service.remove(input.id) };
  });

  const previewStatusPage = os.previewStatusPage.handler(
    async ({ input, context, signal }) =>
      service.resolveDraftPreview({
        id: input.id,
        ...(context.user?.type === "service"
          ? {}
          : { userClient: userClientOf(context.requestHeaders) }),
        request: requestInfoOf({ headers: context.requestHeaders, signal }),
      }),
  );

  const listWidgetTypes = os.listWidgetTypes.handler(async () => ({
    widgetTypes: service.listWidgetTypes(),
  }));

  const getPublishedStatusPage = os.getPublishedStatusPage.handler(
    async ({ input, context, signal }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return service.resolvePublished({
        slug: input.slug,
        isAuthenticated,
        request: requestInfoOf({ headers: context.requestHeaders, signal }),
      });
    },
  );

  const getPublishedIncident = os.getPublishedIncident.handler(
    async ({ input, context, signal }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return service.resolvePublishedIncident({
        slug: input.slug,
        id: input.id,
        isAuthenticated,
        request: requestInfoOf({ headers: context.requestHeaders, signal }),
      });
    },
  );

  const getPublishedMaintenance = os.getPublishedMaintenance.handler(
    async ({ input, context, signal }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return service.resolvePublishedMaintenance({
        slug: input.slug,
        id: input.id,
        isAuthenticated,
        request: requestInfoOf({ headers: context.requestHeaders, signal }),
      });
    },
  );

  const resolvePublicMentions = os.resolvePublicMentions.handler(
    async ({ input, context, signal }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return {
        refs: await service.resolvePublicMentions({
          slug: input.slug,
          refs: input.refs,
          isAuthenticated,
          request: requestInfoOf({ headers: context.requestHeaders, signal }),
        }),
      };
    },
  );

  const subscribeToStatusPage = os.subscribeToStatusPage.handler(
    async ({ input }) => subscriberService.subscribe(input),
  );

  const verifyStatusPageSubscription =
    os.verifyStatusPageSubscription.handler(async ({ input }) =>
      subscriberService.verify(input),
    );

  const unsubscribeFromStatusPage = os.unsubscribeFromStatusPage.handler(
    async ({ input }) => subscriberService.unsubscribe(input),
  );

  const listStatusPageSubscribers = os.listStatusPageSubscribers.handler(
    async ({ input }) => ({
      subscribers: await subscriberService.list(input),
    }),
  );

  const deleteStatusPageSubscriber = os.deleteStatusPageSubscriber.handler(
    async ({ input }) => ({
      deleted: await subscriberService.remove(input),
    }),
  );

  return {
    listStatusPages,
    getStatusPage,
    listSystemReferences,
    createStatusPage,
    updateStatusPage,
    publishStatusPage,
    unpublishStatusPage,
    setCustomDomain,
    verifyCustomDomain,
    removeCustomDomain,
    deleteStatusPage,
    listWidgetTypes,
    previewStatusPage,
    getPublishedStatusPage,
    getPublishedIncident,
    getPublishedMaintenance,
    resolvePublicMentions,
    subscribeToStatusPage,
    verifyStatusPageSubscription,
    unsubscribeFromStatusPage,
    listStatusPageSubscribers,
    deleteStatusPageSubscriber,
  };
}

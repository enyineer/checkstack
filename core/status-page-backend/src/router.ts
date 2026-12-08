import { implement } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type RpcContext,
} from "@checkstack/backend-api";
import { statusPageContract } from "@checkstack/status-page-common";
import { statusPageHooks } from "./hooks";
import {
  createUserScopedRpcClient,
  forwardableAuthHeadersFrom,
} from "@checkstack/backend-api";
import type { StatusPageService } from "./service";
import type { SubscriberService } from "./subscriber-service";

const os = implement(statusPageContract)
  .$context<RpcContext>()
  .use(correlationMiddleware)
  .use(autoAuthMiddleware);

export interface StatusPageRouterDeps {
  service: StatusPageService;
  subscriberService: SubscriberService;
  /** Loopback base URL for the user-scoped publish gate. */
  internalUrl: string;
}

export function createStatusPageRouter({
  service,
  subscriberService,
  internalUrl,
}: StatusPageRouterDeps) {
  const listStatusPages = os.listStatusPages.handler(async () => ({
    pages: await service.list(),
  }));

  const getStatusPage = os.getStatusPage.handler(async ({ input }) =>
    service.get(input.id),
  );

  const listSystemReferences = os.listSystemReferences.handler(
    async ({ input }) => service.listSystemReferences(input.systemId),
  );

  const createStatusPage = os.createStatusPage.handler(async ({ input }) => {
    // `teamId` is consumed by the create-mode middleware (it resolves + writes
    // the owning-team grant); the table has no team column, so strip it here.
    const { teamId: _teamId, ...rest } = input;
    return service.create(rest);
  });

  const updateStatusPage = os.updateStatusPage.handler(async ({ input }) =>
    service.update(input),
  );

  const publishStatusPage = os.publishStatusPage.handler(
    async ({ input, context }) => {
      const userClient = createUserScopedRpcClient({
        internalUrl,
        forwardHeaders: forwardableAuthHeadersFrom(context.requestHeaders),
      });
      const { page, exposed } = await service.publish({
        id: input.id,
        userClient,
      });
      const publishedBy = context.user
        ? context.user.type === "service"
          ? `service:${context.user.pluginId}`
          : context.user.id
        : "system";
      await context.emitHook(statusPageHooks.published, {
        pageId: page.id,
        slug: page.slug,
        exposedResources: exposed.map((b) => `${b.resourceType}:${b.resourceId}`),
        publishedBy,
        publishedAt: page.publishedAt ?? new Date().toISOString(),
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

  const listWidgetTypes = os.listWidgetTypes.handler(async () => ({
    widgetTypes: service.listWidgetTypes(),
  }));

  const getPublishedStatusPage = os.getPublishedStatusPage.handler(
    async ({ input, context }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return service.resolvePublished({ slug: input.slug, isAuthenticated });
    },
  );

  const getPublishedIncident = os.getPublishedIncident.handler(
    async ({ input, context }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return service.resolvePublishedIncident({
        slug: input.slug,
        id: input.id,
        isAuthenticated,
      });
    },
  );

  const getPublishedMaintenance = os.getPublishedMaintenance.handler(
    async ({ input, context }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return service.resolvePublishedMaintenance({
        slug: input.slug,
        id: input.id,
        isAuthenticated,
      });
    },
  );

  const resolvePublicMentions = os.resolvePublicMentions.handler(
    async ({ input, context }) => {
      const isAuthenticated =
        context.user?.type === "user" || context.user?.type === "application";
      return {
        refs: await service.resolvePublicMentions({
          slug: input.slug,
          refs: input.refs,
          isAuthenticated,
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

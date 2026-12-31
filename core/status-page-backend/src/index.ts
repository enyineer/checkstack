import { notificationAudienceExtensionPoint } from "@checkstack/notification-backend-api";
import {
  createBackendPlugin,
  coreServices,
  coreHooks,
  publicHostResolverExtensionPoint,
  publicPathExtensionPoint,
  containsPattern,
  configRegistryValidatorExtensionPoint,
} from "@checkstack/backend-api";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import {
  statusPageHooks,
  statusWidgetTypeExtensionPoint,
} from "@checkstack/status-page-backend-api";
import { inArray, ilike } from "drizzle-orm";
import {
  pluginMetadata,
  statusPageContract,
  statusPageResource,
  statusPageCapabilities,
  statusPageAccess,
  statusPageRoutes } from "@checkstack/status-page-common";
import {
  extractErrorMessage,
  foreignResourceType,
  isRuleGranted,
  resolveRoute,
} from "@checkstack/common";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";
import { statusPages } from "./schema";
import { createStatusPageRouter } from "./router";
import { createSystemReferenceCache } from "./system-references";
import { createCachedScope } from "@checkstack/cache-utils";
import { PUBLISHED_PAGE_TTL_MS, StatusPageService } from "./service";
import { SubscriberService } from "./subscriber-service";
import { createNotificationSubscriberMailer } from "./subscriber-mailer";
import {
  NoticeSchema,
  SubscriberMailSchema,
  noticeWorker,
  sentMailsCleanupJob,
  subscriberMailJobId,
  subscriberMailWorker,
  type SubscriberQueue,
} from "./subscriber-jobs";
import { systemTxtResolver } from "./custom-domain";
import { createWidgetTypeRegistry } from "./widget-registry";
import { registerContentWidgets } from "./content-widgets";
import { createWidgetConfigValidator } from "./layout-validation";
import { buildPublicHostApiPaths } from "./public-api-paths";
import { statusPageParentResource } from "@checkstack/status-page-common";
import { tourChapterExtensionPoint } from "@checkstack/tips-backend-api";
import { aiGuidanceExtensionPoint, aiToolExtensionPoint } from "@checkstack/ai-backend-api";
import { createStatusPageProposeTool } from "./ai/propose-tool";
import { buildStatusPageGuidance } from "./ai/guidance";
import { createResourceDeletedListener } from "./resource-deleted-listener";
import { statusPageTourContribution } from "@checkstack/status-page-common";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Team access inheritance: a status page follows the systems its
    // widgets show. Configuration kind: a role on ANY shown system reads the
    // page, changing it needs the Editor role on EVERY shown system, a page
    // that only shows private systems is hidden from global readers without
    // a team role. The parent type is the one declaration
    // `statusPageParentResource` (status-page-common): this platform package
    // must not import the catalog (dependencies.md).
    const pageRegistration = env.registerResource({
      resource: statusPageResource,
      inherits: {
        parent: foreignResourceType({ qualified: statusPageParentResource.resourceType }),
        kind: "configuration",
      },
    });
    env.registerCapabilities(Object.values(statusPageCapabilities));

    // The widget-type registry is created here (register phase) and seeded with
    // the built-ins, then exposed so ANY plugin can contribute widget types via
    // the extension point during its own register/init.
    const registry = createWidgetTypeRegistry();
    registerContentWidgets(registry);
    env.registerExtensionPoint({
      ref: statusWidgetTypeExtensionPoint,
      create: ({ plugin }) => ({
      register: (definition) =>
        registry.register({ definition, pluginMetadata: plugin }),
    }),
    });

    // Wired in afterPluginsReady (pod-local setup handle, not state).
    let emitHookRef: EmitHookFn | undefined;
    let removeSystemReferencesRef:
      | ((args: { systemId: string }) => Promise<void>)
      | undefined;

    env.registerInit({
      schema,
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        rpcClient: coreServices.rpcClient,
        cacheManager: coreServices.cacheManager,
        auth: coreServices.auth,
      },
      init: async ({
        database,
        auth,
        rpc,
        logger,
        rpcClient,
        cacheManager,
      }) => {
        // Welcome-tour chapters (shown in the UI and listed by the assistant).
        env.getExtensionPoint(tourChapterExtensionPoint).register(statusPageTourContribution);
        // The AI dry run of `updateStatusPage` validates every block config
        // against its widget's schema (the `registryConfig` marker on a block).
        env
          .getExtensionPoint(configRegistryValidatorExtensionPoint)
          .register(createWidgetConfigValidator({ registry }));
        // Opt-in anonymous usage reporting: contribute bucketed sizes (see
        // usage-reporting-backend). Inert unless an admin opted in.
        const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);

        usageMetrics.register({ kind: "size",
            id: "status_pages",
            label: "Status pages",
            description: "Number of status pages (bucketed).",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.statusPages);
              return Number(row?.n ?? 0);
            },
          },
        );
        const db = database as SafeDatabase<typeof schema>;

        const primaryHost = process.env.BASE_URL
          ? new URL(process.env.BASE_URL).hostname.toLowerCase()
          : null;
        const service = new StatusPageService({
          onSystemReferencesChanged: async (change) => {
            // Bound after plugins are ready; a write before that is a no-op.
            await emitHookRef?.({
              hook: statusPageHooks.systemReferencesChanged,
              payload: change,
            });
          },
          db,
          registry,
          rpcClient,
          logger,
          getEmitHook: () => emitHookRef,
          txtResolver: systemTxtResolver,
          primaryHost,
          // "Which status pages show system X" index on the SHARED cache,
          // invalidated by every page write (see system-references.ts).
          publishedPages: createCachedScope({
            cacheManager,
            pluginId: `${pluginMetadata.pluginId}.published`,
            defaultTtlMs: PUBLISHED_PAGE_TTL_MS,
            onError: ({ op, error }) => {
              logger.warn(`published page cache ${op} failed: ${extractErrorMessage(error)}`);
            },
          }),
          systemRefsCache: createSystemReferenceCache({ cacheManager, logger }),
          // A page's linked systems come from its widget configs: drop the
          // team-access inheritance edge's derived data after every page write.
          onLinksChanged: () => pageRegistration.linksChanged(),
          beforeLinksChange: (args) => pageRegistration.beforeLinksChange(args),
        });

        const internalUrl =
          process.env.INTERNAL_URL || "http://localhost:3000";
        const baseUrl = process.env.BASE_URL || "http://localhost:3000";
        // Anonymous email subscribers (opt-in per page). Emails go out via the
        // notification-backend `sendRawEmail` primitive using the trusted
        // service client.
        const notices = env.registerWorker({
          ...noticeWorker,
          payload: NoticeSchema,
          handler: async ({ data }) => {
            await subscriberService.notifyForSystems(data);
          },
        });
        const mails = env.registerWorker({
          ...subscriberMailWorker,
          payload: SubscriberMailSchema,
          handler: ({ data }) => subscriberService.sendMail({ mail: data }),
        });
        env.registerJob({
          ...sentMailsCleanupJob,
          run: () => subscriberService.pruneSentMails(),
        });
        const subscriberQueue: SubscriberQueue = {
          enqueueNotice: async ({ notice }) => {
            await notices.enqueue({ data: notice, jobId: `notice-${notice.deliveryKey}` });
          },
          enqueueMail: async ({ mail }) => {
            await mails.enqueue({ data: mail, jobId: subscriberMailJobId({ mail }) });
          },
        };
        const subscriberService = new SubscriberService({
          db,
          logger,
          queue: subscriberQueue,
          mailer: createNotificationSubscriberMailer({ rpcClient }),
          baseUrl,
          registry,
          rpcClient,
          isPublicAccessAllowed: async () =>
            isRuleGranted({
              granted: await auth.getAnonymousAccessRules(),
              rule: statusPageAccess.published.qualifiedId,
            }),
        });
        // A deleted system leaves every subscriber filter (see
        // `removeSystemReferences` for why a subscriber that only watched it is
        // removed, not widened). Subscribed in afterPluginsReady.
        removeSystemReferencesRef = async ({ systemId }) => {
          const { narrowed, removed } =
            await subscriberService.removeSystemReferences({ systemId });
          logger.debug(
            `[status-page] deleted system ${systemId}: narrowed ${narrowed} and removed ${removed} subscriber filter(s)`,
          );
        };
        const router = createStatusPageRouter({
          service,
          subscriberService,
          internalUrl,
        });
        rpc.registerRouter({ router, contract: statusPageContract });

        // AI parity: agents build and edit pages through `statuspage.propose`
        // (validated against the live widget registry, confirmed on a card),
        // guided by the discover -> draft -> propose -> publish playbook.
        env.getExtensionPoint(aiToolExtensionPoint).register(
          createStatusPageProposeTool({
            registry,
            isSlugTaken: (args) => service.isSlugTaken(args),
          }),
        );
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildStatusPageGuidance()) {
          aiGuidance.register(section);
        }

        // Contribute an EXTERNAL-audience sink so every notification funnelled
        // through notification-backend's `notifyFollowers` (incident /
        // maintenance / health) also reaches this page's email subscribers -
        // scoped AT SEND TIME to the systems each page currently surfaces
        // (the privacy boundary), in the words of the owning widget's
        // `publicMessage` where it has one. The domain plugins stay unchanged; the
        // dependency flows status-page -> notification-backend (both platform).
        // The sink only queues: whoever changed the incident does not wait for
        // the mails.
        env.getExtensionPoint(notificationAudienceExtensionPoint).register({
          id: "subscribers",
          resourceType: statusPageParentResource.resourceType,
          deliver: async ({ event: audienceEvent }) => {
            if (audienceEvent.resourceIds.length === 0) return;
            await subscriberQueue.enqueueNotice({ notice: {
              deliveryKey: audienceEvent.deliveryKey,
              title: audienceEvent.title,
              body: audienceEvent.body,
              systemIds: audienceEvent.resourceIds,
              systemStatuses: audienceEvent.resourceStatuses,
              sourcePluginId: audienceEvent.sourcePluginId,
              ...(audienceEvent.originEnvironmentId
                ? { originEnvironmentId: audienceEvent.originEnvironmentId }
                : {}),
            } });
          },
        });

        // Contribute the public-host resolver so a published page with a
        // verified custom domain is served on that host. The platform locks the
        // host down to exactly the public read endpoint below (+ /api/config).
        // The public read endpoints allow-listed on a custom-domain host.
        // Defined and TESTED in `public-api-paths.ts` - an omission there is
        // invisible in the app and only breaks the real customer domain.
        const allowedApiPaths = buildPublicHostApiPaths({
          pluginId: pluginMetadata.pluginId,
        });
        env.getExtensionPoint(publicHostResolverExtensionPoint).register({
          id: "custom-domains",
          label: "Custom domains",
          resolve: async ({ host }) => {
            const found = await service.resolveByHost(host);
            if (found) {
              return {
                bootstrap: { kind: "status-page", slug: found.slug },
                allowedApiPaths,
              };
            }
            // The host is a CONFIGURED custom domain that is not currently
            // servable (unverified, unpublished, or non-public). Still claim
            // it so the platform serves the lean public "not available"
            // bundle instead of falling through to the admin SPA (whose
            // cross-origin /api/config probe CORS-blocks). We leak nothing:
            // no slug, only that this domain has no live status page.
            const configured = await service.isConfiguredDomain(host);
            if (!configured) return null;
            return {
              bootstrap: { kind: "status-page", unavailable: true },
              allowedApiPaths,
            };
          },
        });

        // Declare the same-origin public path prefix so the SPA serves
        // `/statuspage/view/:slug` via the lean public bundle (never booting the
        // admin app). Mirrors `statusPublicRoutes` ("/view/:slug" under the
        // "statuspage" pluginId). The data-isolation guarantee is enforced
        // server-side by `getPublishedStatusPage` regardless.
        env
          .getExtensionPoint(publicPathExtensionPoint)
          .register(
            { pathPrefix: `/${pluginMetadata.pluginId}/view` },
          );
        // Public status pages may be embedded in another site.
        env
          .getExtensionPoint(publicPathExtensionPoint)
          .allowFraming({ pathPrefix: `/${pluginMetadata.pluginId}/view` });

        // Let the Teams admin resolve `statuspage.page` grants by name + search,
        // and expose the page -> system links for team access inheritance.
        pageRegistration.provide({
          resolver: {
            resolve: async ({ ids }) => {
              if (ids.length === 0) return new Map();
              const rows = await db
                .select({ id: statusPages.id, title: statusPages.title })
                .from(statusPages)
                .where(inArray(statusPages.id, ids));
              return new Map(rows.map((r) => [r.id, { id: r.id, name: r.title }]));
            },
            search: async ({ query, limit }) => {
              const rows = await db
                .select({ id: statusPages.id, name: statusPages.title })
                .from(statusPages)
                .where(ilike(statusPages.title, containsPattern(query)))
                .limit(limit);
              return { items: rows };
            },
          },
          links: {
            parentsOf: ({ childIds }) =>
              service.listSystemIdsByPages({ pageIds: childIds }),
            childrenOf: ({ parentIds }) =>
              service.listPageIdsBySystems({ systemIds: parentIds }),
            // A page follows the groups its widgets show and the environments
            // it publishes, so a catalog edit can take its last system away.
            viaContainers: {
              childrenLosingLinks: ({ container, parentIds }) =>
                service.listPagesLosingSystems({ container, systemIds: parentIds }),
              forgetLinks: () => service.forgetSystemReferences(),
            },
          },
        });

        // Register the "Status pages" navigation command in the command
        // palette so the sidebar destination is reachable from Cmd+K.
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          commands: [
            {
              id: "list",
              label: "Status pages",
              subtitle: "View and manage public status pages",
              icon: "MonitorCheck",
              route: resolveRoute(statusPageRoutes.routes.list),
              gate: { procedure: statusPageContract.listStatusPages },
            },
          ],
        });

        logger.debug("✅ Status Pages backend initialized.");
      },
      afterPluginsReady: async ({ emitHook, onHook }) => {
        emitHookRef = emitHook;
        // Durable and cluster-wide: the catalog announces `core.resource.deleted`
        // once, and exactly one pod runs this cleanup (retried on failure).
        // Auto-unsubscribed when this plugin is uninstalled.
        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createResourceDeletedListener({
            removeSystemReferences: async ({ systemId }) => {
              await removeSystemReferencesRef?.({ systemId });
            },
          }),
          options: {
            mode: "work-queue",
            workerGroup: "status-page-system-deleted",
            staleAfterSeconds: "never",
          },
        });
      },
    });
  },
});



import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type Logger,
  type RealUser,
  type ResourceResolverRegistry,
  type RpcContext,
} from "@checkstack/backend-api";
import {
  navigationContract,
  navTargetKey,
  RECENT_LIMIT,
  STARRED_LIMIT,
  type NavItem,
} from "@checkstack/navigation-common";
import { extractErrorMessage } from "@checkstack/common";
import type { NavigationStore } from "./store";
import { refreshNavItemLabels, toNavItems } from "./items";
import { createReadableIds } from "./read-access";
import type { FindabilityService } from "./findability/service";

/**
 * The navigation router. Every handler reads and writes ONLY the session
 * user's rows: the user id always comes from `context.user` (guaranteed a
 * real user by `userType: "user"` + autoAuthMiddleware), never from input.
 *
 * The findability handlers are the exception: they read and write
 * instance-wide aggregate counters and never look at the user at all (the
 * admin ones are gated on `navigation.findability.manage` by the contract).
 */
export const createNavigationRouter = ({
  store,
  findability,
  resourceResolvers,
  logger,
}: {
  store: NavigationStore;
  findability: FindabilityService;
  resourceResolvers: Pick<ResourceResolverRegistry, "get">;
  logger: Pick<Logger, "warn">;
}) => {
  const os = implement(navigationContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  const sessionUserId = (context: RpcContext): string =>
    (context.user as RealUser).id;

  // Resource items are shown only while the caller can still read them, so a
  // revoked grant never keeps leaking the stored name.
  const refresh = ({
    items,
    context,
  }: {
    items: NavItem[];
    context: RpcContext;
  }) =>
    refreshNavItemLabels({
      items,
      registry: resourceResolvers,
      readableIds: createReadableIds({
        auth: context.auth,
        user: context.user,
      }),
      onError: ({ resourceType, error }) =>
        logger.warn(
          `Failed to resolve names for ${resourceType}; keeping stored labels: ${extractErrorMessage(error)}`,
        ),
    });

  return os.router({
    listStarred: os.listStarred.handler(async ({ context }) => {
      const rows = await store.listItems({
        userId: sessionUserId(context),
        kind: "star",
      });
      return refresh({ items: toNavItems({ rows, kind: "star" }), context });
    }),

    star: os.star.handler(async ({ input, context }) => {
      const key = navTargetKey({ target: input.target });
      const result = await store.star({
        userId: sessionUserId(context),
        key,
        target: input.target,
        label: input.label,
        limit: STARRED_LIMIT,
      });
      if (!result.ok) {
        throw new ORPCError("CONFLICT", {
          message: `You can star at most ${STARRED_LIMIT} items. Unstar one first.`,
        });
      }
      const [item] = toNavItems({ rows: [result.row], kind: "star" });
      if (!item) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "Starred item could not be read back",
        });
      }
      return item;
    }),

    unstar: os.unstar.handler(async ({ input, context }) => {
      await store.unstar({ userId: sessionUserId(context), key: input.key });
    }),

    reorderStarred: os.reorderStarred.handler(async ({ input, context }) => {
      await store.reorderStarred({
        userId: sessionUserId(context),
        keys: input.keys,
      });
    }),

    listRecent: os.listRecent.handler(async ({ context }) => {
      const rows = await store.listItems({
        userId: sessionUserId(context),
        kind: "recent",
      });
      const items = await refresh({
        items: toNavItems({ rows, kind: "recent" }),
        context,
      });
      return items.slice(0, RECENT_LIMIT);
    }),

    recordVisit: os.recordVisit.handler(async ({ input, context }) => {
      await store.recordVisit({
        userId: sessionUserId(context),
        key: navTargetKey({ target: input.target }),
        target: input.target,
        label: input.label,
        limit: RECENT_LIMIT,
      });
    }),

    getPreferences: os.getPreferences.handler(async ({ context }) => {
      const stored = await store.getPreferences({
        userId: sessionUserId(context),
      });
      return { defaultEnvironmentId: stored?.defaultEnvironmentId ?? null };
    }),

    setPreferences: os.setPreferences.handler(async ({ input, context }) => {
      return store.setPreferences({
        userId: sessionUserId(context),
        update: input,
      });
    }),

    getFindabilityStatus: os.getFindabilityStatus.handler(() =>
      findability.getStatus(),
    ),

    recordFindability: os.recordFindability.handler(({ input }) =>
      findability.record({ counters: input.counters }),
    ),

    getFindabilitySettings: os.getFindabilitySettings.handler(() =>
      findability.getSettings(),
    ),

    setFindabilitySettings: os.setFindabilitySettings.handler(({ input }) =>
      findability.setSettings({ update: input }),
    ),

    getFindabilityReport: os.getFindabilityReport.handler(({ input }) =>
      findability.getReport({ days: input.days }),
    ),

    clearFindabilityData: os.clearFindabilityData.handler(() =>
      findability.clear(),
    ),
  });
};

export type NavigationRouter = ReturnType<typeof createNavigationRouter>;

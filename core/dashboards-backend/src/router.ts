import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type RpcContext,
} from "@checkstack/backend-api";
import { dashboardsContract } from "@checkstack/dashboards-common";
import type { DashboardService } from "./service";
import { GLOBAL_HOME_SCOPE, toSummary, userHomeScope } from "./service";
import { filterDashboardsForCaller, resolveHomeDashboard } from "./read-access";
import { computePublicAccessGaps } from "./public-access-gaps";
import type { CapabilityDefinition } from "@checkstack/common";
import type { DashboardDataSourceSpec } from "@checkstack/dashboards-common";

function callerUserId(user: RpcContext["user"]): string | null {
  return user && user.type === "user" ? user.id : null;
}

export function createRouter({
  service,
  getDataSource = (): undefined => {
    return;
  },
  getCapabilities = () => [],
}: {
  service: DashboardService;
  /** Registered data source by id (building blocks). */
  getDataSource?: (id: string) => DashboardDataSourceSpec | undefined;
  /** Every capability registered on this instance. */
  getCapabilities?: () => CapabilityDefinition[];
}) {
  const os = implement(dashboardsContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    listDashboards: os.listDashboards.handler(async ({ context }) => {
      const rows = await service.list();
      const visible = await filterDashboardsForCaller({
        user: context.user,
        auth: context.auth,
        rows,
      });
      return { dashboards: visible.map((d) => toSummary(d)) };
    }),

    listDashboardsForSystem: os.listDashboardsForSystem.handler(
      async ({ input, context }) => {
        const rows = await service.listForSystem({ systemId: input.systemId });
        const visible = await filterDashboardsForCaller({
          user: context.user,
          auth: context.auth,
          rows,
        });
        return { dashboards: visible.map((d) => toSummary(d)) };
      },
    ),

    getDashboard: os.getDashboard.handler(async ({ input, context }) => {
      const dashboard = await service.get({ id: input.id });
      if (!dashboard) return null;
      const [visible] = await filterDashboardsForCaller({
        user: context.user,
        auth: context.auth,
        rows: [dashboard],
      });
      return visible ?? null;
    }),

    getPublicAccessGaps: os.getPublicAccessGaps.handler(
      async ({ input, context }) => {
        const anonymousRules = await context.auth.getAnonymousAccessRules();
        return {
          gaps: computePublicAccessGaps({
            dataSourceIds: input.dataSourceIds,
            getDataSource,
            capabilities: getCapabilities(),
            anonymousRules,
          }),
        };
      },
    ),

    getPublishedDashboard: os.getPublishedDashboard.handler(
      async ({ input, context }) => {
        const dashboard = await service.get({ id: input.id });
        if (!dashboard || dashboard.visibility !== "public") return null;
        const [visible] = await filterDashboardsForCaller({
          user: context.user,
          auth: context.auth,
          rows: [dashboard],
        });
        return visible ?? null;
      },
    ),

    createDashboard: os.createDashboard.handler(async ({ input, context }) => {
      const createdBy =
        context.user && "id" in context.user ? context.user.id : null;
      return service.create({ input, createdBy });
    }),

    updateDashboard: os.updateDashboard.handler(async ({ input }) => {
      const updated = await service.update({ input });
      if (!updated) {
        throw new ORPCError("NOT_FOUND", { message: "Dashboard not found" });
      }
      return updated;
    }),

    deleteDashboard: os.deleteDashboard.handler(async ({ input }) => {
      const success = await service.delete({ id: input.id });
      if (!success) {
        throw new ORPCError("NOT_FOUND", { message: "Dashboard not found" });
      }
      return { success };
    }),

    getHomeDashboard: os.getHomeDashboard.handler(async ({ context }) => {
      const { userChoiceId, globalChoiceId } = await service.getHomeChoices({
        userId: callerUserId(context.user),
      });
      const candidates = await service.getMany({
        ids: [userChoiceId, globalChoiceId].filter((id): id is string => id !== null),
      });
      const readable = await filterDashboardsForCaller({
        user: context.user,
        auth: context.auth,
        rows: candidates,
      });
      const { source, dashboard } = resolveHomeDashboard({
        userChoiceId,
        globalChoiceId,
        readable,
      });
      return { source, userDashboardId: userChoiceId, globalDashboardId: globalChoiceId, dashboard };
    }),

    setMyHomeDashboard: os.setMyHomeDashboard.handler(async ({ input, context }) => {
      const userId = callerUserId(context.user);
      if (!userId) {
        throw new ORPCError("FORBIDDEN", { message: "Only users have a home dashboard" });
      }
      // Only a dashboard the caller can view may become their home.
      const dashboard = await service.get({ id: input.dashboardId });
      const [visible] = dashboard
        ? await filterDashboardsForCaller({
            user: context.user,
            auth: context.auth,
            rows: [dashboard],
          })
        : [];
      const success =
        visible !== undefined &&
        (await service.setHomeChoice({
          scope: userHomeScope(userId),
          dashboardId: input.dashboardId,
        }));
      if (!success) {
        throw new ORPCError("NOT_FOUND", { message: "Dashboard not found" });
      }
      return { success };
    }),

    resetMyHomeDashboard: os.resetMyHomeDashboard.handler(async ({ context }) => {
      const userId = callerUserId(context.user);
      if (!userId) {
        throw new ORPCError("FORBIDDEN", { message: "Only users have a home dashboard" });
      }
      await service.setHomeChoice({ scope: userHomeScope(userId), dashboardId: null });
      return { success: true };
    }),

    setGlobalHomeDashboard: os.setGlobalHomeDashboard.handler(async ({ input }) => {
      const success = await service.setHomeChoice({
        scope: GLOBAL_HOME_SCOPE,
        dashboardId: input.dashboardId,
      });
      if (!success) {
        throw new ORPCError("NOT_FOUND", { message: "Dashboard not found" });
      }
      return { success };
    }),
  });
}

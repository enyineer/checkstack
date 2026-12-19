import { ORPCError } from "@orpc/server";
import {
  type RpcContext,
  emitResourceLifecycle,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import {
  dashboardsContract,
  dashboardsResourceTypes,
} from "@checkstack/dashboards-common";
import type { DashboardService } from "./service";
import { GLOBAL_HOME_SCOPE, toSummary, userHomeScope } from "./service";
import {
  filterDashboardsForCaller,
  resolveHomePins,
  unpinnableDashboardIds,
} from "./read-access";
import { computePublicAccessGaps } from "./public-access-gaps";
import type { CapabilityDefinition } from "@checkstack/common";
import type { DashboardDataSourceSpec, Panel } from "@checkstack/dashboards-common";
import { stampPanelDocuments } from "./building-blocks";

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
  const os = implementContract(dashboardsContract);
  const stampPanels = ({ panels }: { panels: Panel[] }) =>
    stampPanelDocuments({ panels, getDataSource });

  /**
   * Replace a scope's pins after checking the caller can view every dashboard
   * (a pin of a dashboard they cannot open would leak its title). Rejects the
   * whole list, naming every offending id, when any is missing or unreadable.
   */
  const setPins = async ({
    scope,
    dashboardIds,
    context,
  }: {
    scope: string;
    dashboardIds: string[];
    context: Pick<RpcContext, "user" | "auth">;
  }): Promise<void> => {
    const ids = [...new Set(dashboardIds)];
    const found = await service.getMany({ ids });
    const readable = await filterDashboardsForCaller({
      user: context.user,
      auth: context.auth,
      rows: found,
    });
    const rejected = unpinnableDashboardIds({ requestedIds: ids, readable });
    if (rejected.length > 0) {
      throw notFound({
        what: "Dashboard",
        message: `These dashboards do not exist or you cannot open them: ${rejected.join(", ")}. Find dashboard ids with dashboards.listDashboards.`,
      });
    }
    const { missingIds } = await service.setHomePins({ scope, dashboardIds: ids });
    if (missingIds.length > 0) {
      throw notFound({
        what: "Dashboard",
        message: `These dashboards no longer exist: ${missingIds.join(", ")}.`,
      });
    }
  };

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
      // The insert and the outbox event commit (or roll back) together.
      return service.inTransaction({
        run: async ({ tx, store }) => {
          const created = await store.create({
            input: { ...input, panels: stampPanels({ panels: input.panels }) },
            createdBy,
          });
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            tx,
            event: "created",
            resourceType: dashboardsResourceTypes.dashboard,
            ids: [created.id],
          });
          return created;
        },
      });
    }),

    updateDashboard: os.updateDashboard.handler(async ({ input, context }) => {
      const { id: updatedId, ...patch } = input;
      return service.inTransaction({
        run: async ({ tx, store }) => {
          const updated = await store.update({
            input:
              input.panels === undefined
                ? input
                : { ...input, panels: stampPanels({ panels: input.panels }) },
          });
          if (!updated) {
            throw notFound({ what: "Dashboard" });
          }
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            tx,
            event: "updated",
            resourceType: dashboardsResourceTypes.dashboard,
            ids: [updatedId],
            changedFields: Object.entries(patch)
              .filter(([, value]) => value !== undefined)
              .map(([field]) => field),
          });
          return updated;
        },
      });
    }),

    deleteDashboard: os.deleteDashboard.handler(async ({ input, context }) => {
      return service.inTransaction({
        run: async ({ tx, store }) => {
          const success = await store.delete({ id: input.id });
          if (!success) {
            throw notFound({ what: "Dashboard" });
          }
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            tx,
            event: "deleted",
            resourceType: dashboardsResourceTypes.dashboard,
            ids: [input.id],
          });
          return { success };
        },
      });
    }),

    getHomePins: os.getHomePins.handler(async ({ context }) => {
      const stored = await service.getHomePins({
        userId: callerUserId(context.user),
      });
      const candidates = await service.getMany({
        ids: [...new Set([...(stored.userList ?? []), ...stored.globalIds])],
      });
      const readable = await filterDashboardsForCaller({
        user: context.user,
        auth: context.auth,
        rows: candidates,
      });
      const { source, dashboards, globalDashboards } = resolveHomePins({
        ...stored,
        readable,
      });
      return {
        source,
        dashboards: dashboards.map((d) => toSummary(d)),
        globalDashboards: globalDashboards.map((d) => toSummary(d)),
      };
    }),

    setMyHomePins: os.setMyHomePins.handler(async ({ input, context }) => {
      const userId = callerUserId(context.user);
      if (!userId) {
        throw new ORPCError("FORBIDDEN", { message: "Only users can pin dashboards to Home" });
      }
      await setPins({
        scope: userHomeScope(userId),
        dashboardIds: input.dashboardIds,
        context,
      });
      return { success: true };
    }),

    resetMyHomePins: os.resetMyHomePins.handler(async ({ context }) => {
      const userId = callerUserId(context.user);
      if (!userId) {
        throw new ORPCError("FORBIDDEN", { message: "Only users can pin dashboards to Home" });
      }
      await service.resetHomePins({ scope: userHomeScope(userId) });
      return { success: true };
    }),

    setGlobalHomePins: os.setGlobalHomePins.handler(async ({ input, context }) => {
      await setPins({
        scope: GLOBAL_HOME_SCOPE,
        dashboardIds: input.dashboardIds,
        context,
      });
      return { success: true };
    }),
  });
}

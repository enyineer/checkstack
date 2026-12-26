import { legacyRename, type LegacyApi } from "@checkstack/backend-api";
import { z } from "zod";

const pinsSchema = z.object({
  source: z.enum(["user", "global", "none"]),
  dashboards: z.array(z.object({ id: z.string() }).loose()),
  globalDashboards: z.array(z.object({ id: z.string() }).loose()),
});

/** 0.x calls to the unversioned API path: ONE home dashboard is the first pin today. */
export const legacyApi: LegacyApi = {
  getHomeDashboard: async ({ call }) => {
    const pins = pinsSchema.parse(await call({ procedure: "getHomePins" }));
    const first = pins.dashboards[0]?.id;
    return {
      source: pins.source === "none" ? "default" : pins.source,
      userDashboardId: pins.source === "user" ? (first ?? null) : null,
      globalDashboardId: pins.globalDashboards[0]?.id ?? null,
      dashboard:
        first === undefined ? null : await call({ procedure: "getDashboard", input: { id: first } }),
    };
  },
  setMyHomeDashboard: ({ input, call }) => {
    const { dashboardId } = z.object({ dashboardId: z.string() }).parse(input);
    return call({ procedure: "setMyHomePins", input: { dashboardIds: [dashboardId] } });
  },
  resetMyHomeDashboard: legacyRename({ to: "resetMyHomePins" }),
  setGlobalHomeDashboard: ({ input, call }) => {
    const { dashboardId } = z.object({ dashboardId: z.string().nullable() }).parse(input);
    return call({
      procedure: "setGlobalHomePins",
      input: { dashboardIds: dashboardId === null ? [] : [dashboardId] },
    });
  },
};

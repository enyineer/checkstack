import { createRoutes, IaNodes, mergeRoutes } from "@checkstack/common";
import { catalogRoutes } from "@checkstack/catalog-common";

/**
 * Route definitions for the healthcheck plugin. The health check index and
 * editor live at `/health-checks`; a system's health check and run pages live
 * under the system's URL (`/systems/:systemId/health-checks/...`).
 */
export const healthcheckRoutes = mergeRoutes(
  createRoutes(
    "healthcheck",
    {
      config: {
        path: "/",
        ia: {
          parent: IaNodes.monitors,
          icon: "Activity",
          label: "Health checks",
          order: 0,
          keywords: ["checks", "probes", "monitoring"],
          sections: [
            { id: "runs", label: "Runs" },
            {
              id: "configure",
              label: "Configure",
              keywords: ["notification defaults"],
            },
          ],
        },
        legacy: ["/healthcheck/config"],
      },
      create: {
        path: "/new",
        ia: { parentRoute: "config", label: "New health check" },
        legacy: ["/healthcheck/config/create"],
      },
      edit: {
        path: "/:configId",
        ia: { parentRoute: "config", label: "Health check" },
        legacy: ["/healthcheck/config/:configId/edit"],
      },
      history: {
        path: "/runs",
        ia: { parentRoute: "config", label: "Runs" },
        legacy: ["/healthcheck/history"],
      },
    },
    { mount: "/health-checks" },
  ),
  createRoutes(
    "healthcheck",
    {
      historyDetail: {
        path: "/:systemId/health-checks/:configurationId",
        ia: { parentRoute: catalogRoutes.routes.systemDetail, label: "Health check" },
        legacy: ["/healthcheck/history/:systemId/:configurationId"],
      },
      historyRun: {
        path: "/:systemId/health-checks/:configurationId/runs/:runId",
        ia: { parentRoute: "historyDetail", label: "Run" },
        legacy: ["/healthcheck/history/:systemId/:configurationId/:runId"],
      },
    },
    { mount: "/systems" },
  ),
);

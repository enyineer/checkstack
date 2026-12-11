import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { dashboardsContract } from "./rpc-contract";
import { dashboardsRoutes } from "./routes";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const dashboardsTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "dashboards",
    title: "Dashboards",
    promise: "Dashboards put the charts and numbers you care about on one page.",
    order: 25,
    since: "1.0.0",
    covers: [dashboardsRoutes.routes.list],
    levels: [
    {
      level: "view",
      gate: dashboardsContract.listDashboards,
      promise: "Open the dashboards shared with you.",
      steps: [
      {
        id: "list",
        title: "Open dashboards",
        text: "Explore, Dashboards lists the dashboards you can see. Open one to read its charts, and pin the ones you check often to your Home.",
        anchor: navAnchor(dashboardsRoutes.routes.list),
        route: dashboardsRoutes.routes.list,
      },
      {
        id: "home",
        title: "Pin your dashboards",
        text: "Home shows what needs attention first. Below it, add the dashboards you want to see every day, in the order you like.",
        anchor: navAnchor(IaNodes.home),
      },
      ],
    },
    {
      level: "edit",
      gate: dashboardsContract.createDashboard,
      promise: "Open your dashboards, and build new ones from your data.",
      steps: [
      {
        id: "create",
        title: "Create a dashboard",
        text: "Start a dashboard, add widgets and choose the data each one shows. The assistant can draft one for you to review first.",
        anchor: navAnchor(dashboardsRoutes.routes.list),
        route: dashboardsRoutes.routes.list,
        action: { label: "Open dashboards", gate: dashboardsContract.createDashboard, href: resolveRoute(dashboardsRoutes.routes.list) },
      },
      {
        id: "share",
        title: "Share it",
        text: "Publish a dashboard to the people who should see it, or pin it to Home for everyone.",
        anchor: navAnchor(dashboardsRoutes.routes.list),
      },
      ],
    },
    ],
  }),
  ],
});

import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the automation plugin.
 */
export const automationRoutes = createRoutes(
  "automation",
  {
    list: {
      path: "/",
      ia: { parent: IaNodes.automations, label: "Automations", order: 0 },
      legacy: ["/automation"],
    },
    create: {
      path: "/new",
      ia: { parentRoute: "automation.list", label: "New automation" },
      legacy: ["/automation/new"],
    },
    createBlank: {
      path: "/new/blank",
      ia: { parentRoute: "automation.create", label: "Blank automation" },
      legacy: ["/automation/new/blank"],
    },
    edit: {
      path: "/:automationId",
      ia: { parentRoute: "automation.list", label: "Automation" },
      legacy: ["/automation/:automationId"],
    },
    runs: {
      path: "/:automationId/runs",
      ia: { parentRoute: "automation.edit", label: "Runs" },
      legacy: ["/automation/:automationId/runs"],
    },
    runDetail: {
      path: "/:automationId/runs/:runId",
      ia: { parentRoute: "automation.runs", label: "Run" },
      legacy: ["/automation/:automationId/runs/:runId"],
    },
    playground: {
      path: "/playground",
      ia: {
        parent: IaNodes.automations,
        label: "Template playground",
        order: 4,
        keywords: ["templates", "test"],
      },
      legacy: ["/automation/playground"],
    },
  },
  { mount: "/automations" },
);

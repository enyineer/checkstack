import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the automation plugin. The Automations page has four
 * tabs, each with its own URL: Automations (`/automations`), Runs
 * (`/automations/runs`), Templates (`/automations/templates`) and Playground
 * (`/automations/playground`). Static segments rank above `/:automationId`.
 */
export const automationRoutes = createRoutes(
  "automation",
  {
    list: {
      path: "/",
      ia: {
        parent: IaNodes.automations,
        label: "Automations",
        order: 0,
        keywords: ["workflows", "triggers"],
        sections: [
          { id: "runs", label: "Runs", keywords: ["run history", "failed runs"] },
          { id: "templates", label: "Templates", keywords: ["new automation"] },
          { id: "playground", label: "Playground", keywords: ["template test"] },
        ],
      },
      legacy: ["/automation"],
    },
    allRuns: {
      path: "/runs",
      ia: { parentRoute: "automation.list", label: "Runs" },
    },
    /** The Templates tab: start a new automation blank or from a template. */
    create: {
      path: "/templates",
      ia: { parentRoute: "automation.list", label: "Templates" },
      legacy: ["/automation/new", "/automations/new"],
    },
    createBlank: {
      path: "/new/blank",
      ia: { parentRoute: "automation.create", label: "New automation" },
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
      ia: { parentRoute: "automation.list", label: "Playground" },
      legacy: ["/automation/playground"],
    },
  },
  { mount: "/automations" },
);

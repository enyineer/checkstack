import { pluginMetadata } from "./plugin-metadata";
import {
  createRoutes,
  IaNodes,
  mergeRoutes,
  settingsRouteMap,
} from "@checkstack/common";
import { automationSettingsPage } from "./settings";

/**
 * Route definitions for the automation plugin. The Automations page has four
 * tabs, each with its own URL: Automations (`/automations`), Runs
 * (`/automations/runs`), Templates (`/automations/templates`) and Playground
 * (`/automations/playground`). Static segments rank above `/:automationId`.
 * The instance-wide settings (run retention) are a Settings page whose routes
 * are derived from `automationSettingsPage`.
 */
export const automationRoutes = mergeRoutes(
  createRoutes({
    plugin: pluginMetadata,
    mount: "/automations",
    routes: {
      list: {
        path: "/",
        ia: {
          parent: IaNodes.automations,
          label: "Automations",
          icon: "Workflow",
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
        ia: { parentRoute: "list", label: "Runs" },
      },
      /** The Templates tab: start a new automation blank or from a template. */
      create: {
        path: "/templates",
        ia: { parentRoute: "list", label: "Templates" },
        legacy: ["/automation/new", "/automations/new"],
      },
      createBlank: {
        path: "/new/blank",
        ia: { parentRoute: "create", label: "New automation" },
        legacy: ["/automation/new/blank"],
      },
      edit: {
        path: "/:automationId",
        ia: { parentRoute: "list", label: "Automation" },
        legacy: ["/automation/:automationId"],
      },
      runs: {
        path: "/:automationId/runs",
        ia: { parentRoute: "edit", label: "Runs" },
        legacy: ["/automation/:automationId/runs"],
      },
      /** The automation's Artifacts tab: the records its steps produced. */
      artifacts: {
        path: "/:automationId/artifacts",
        ia: { parentRoute: "edit", label: "Artifacts" },
      },
      runDetail: {
        path: "/:automationId/runs/:runId",
        ia: { parentRoute: "runs", label: "Run" },
        legacy: ["/automation/:automationId/runs/:runId"],
      },
      playground: {
        path: "/playground",
        ia: { parentRoute: "list", label: "Playground" },
        legacy: ["/automation/playground"],
      },
    },
  }),
  settingsRouteMap(automationSettingsPage),
);

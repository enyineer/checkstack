import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  automationRoutes,
  pluginMetadata,
  automationAccess,
  automationResourceTypes,
} from "@checkstack/automation-common";
import { Workflow } from "lucide-react";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { automationTourContribution } from "@checkstack/automation-common";

// Run presentation helpers other plugins' automation surfaces reuse (e.g. the
// catalog system hub's Automations tab), so they never re-implement them.
export { RunStatusPill } from "./pages/run-status-pill";
export { formatDuration } from "./pages/run-duration";
export { automationsForSystemHref } from "./pages/automations-index.logic";

export {
  generateAutomationContextTypes,
  generateSecretEnvTypes,
  secretEnvEnvNames,
  type GenerateAutomationContextTypesInput,
  type GenerateAutomationContextTypesResult,
} from "./script-context";

/**
 * Frontend plugin for the automation platform.
 *
 * Routes:
 *
 *   - `/automations/`                          -> Automations tab
 *   - `/automations/runs`                      -> Runs tab (every automation)
 *   - `/automations/templates`                 -> Templates tab (create)
 *   - `/automations/playground`                -> Playground tab
 *   - `/automations/new/blank`                 -> blank / template-seeded editor
 *   - `/automations/:automationId`             -> edit page
 *   - `/automations/:automationId/runs`        -> run history
 *   - `/automations/:automationId/runs/:runId` -> single run drill-down
 *
 * Run history pages and the playground are gated on `automation.read`;
 * everything that mutates state (create/edit/delete/toggle, manual run,
 * cancel run) further requires `automation.manage`. The edit page
 * downgrades gracefully — viewers can read the YAML but the Save / Run
 * Now / Delete controls disappear.
 *
 * No `foreignSignals` declared: every signal the automation domain
 * emits (`AUTOMATION_DEFINITION_CHANGED`, `AUTOMATION_RUN_*`) is owned
 * by this plugin, so the auto-invalidator wires it up for free. If
 * cross-domain signals matter later (e.g. invalidating the run list
 * when a remote incident closes), declare them here.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [tourChaptersExtension({ id: "automation.tour", contribution: automationTourContribution })],
  routes: [
    {
      route: automationRoutes.routes.list,
      load: () =>
        import("./pages/AutomationsIndexPage").then((m) => ({
          default: m.AutomationsPage,
        })),
      accessRule: automationAccess.read,
      // Team-scoped: a team with any automation grant may reach the list; the
      // backend `listAutomations` post-filters it to their own automations.
      manageCapability: { objectType: automationResourceTypes.automation },
      nav: { icon: Workflow },
    },
    {
      route: automationRoutes.routes.allRuns,
      load: () =>
        import("./pages/AutomationsIndexPage").then((m) => ({
          default: m.AutomationRunsPage,
        })),
      // Every automation's runs: `listRuns` without an automation id needs the
      // GLOBAL read rule (team grants read runs per automation instead), so no
      // manageCapability here.
      accessRule: automationAccess.read,
    },
    {
      route: automationRoutes.routes.create,
      load: () =>
        import("./pages/AutomationsIndexPage").then((m) => ({
          default: m.AutomationTemplatesPage,
        })),
      accessRule: automationAccess.manage,
      // Team-scoped: a team with an automation creator grant may reach create.
      manageCapability: { objectType: automationResourceTypes.automation },
    },
    {
      route: automationRoutes.routes.createBlank,
      load: () =>
        import("./pages/AutomationEditPage").then((m) => ({
          default: m.AutomationEditPage,
        })),
      accessRule: automationAccess.manage,
      // Team-scoped: a team with an automation creator grant may reach create.
      manageCapability: { objectType: automationResourceTypes.automation },
    },
    {
      route: automationRoutes.routes.edit,
      load: () =>
        import("./pages/AutomationEditPage").then((m) => ({
          default: m.AutomationEditPage,
        })),
      accessRule: automationAccess.read,
      // Team-scoped: a team manager of an automation may reach its edit page
      // (the page + backend enforce the per-instance manage grant).
      manageCapability: { objectType: automationResourceTypes.automation },
    },
    {
      route: automationRoutes.routes.runs,
      load: () => import("./pages/RunsPage").then((m) => ({ default: m.RunsPage })),
      accessRule: automationAccess.read,
      // Per-automation runs are authorized on the automation (`parentScope`),
      // so a team grant on it opens them without the global read rule.
      manageCapability: { objectType: automationResourceTypes.automation },
    },
    {
      route: automationRoutes.routes.runDetail,
      load: () =>
        import("./pages/RunDetailPage").then((m) => ({
          default: m.RunDetailPage,
        })),
      accessRule: automationAccess.read,
      manageCapability: { objectType: automationResourceTypes.automation },
    },
    {
      route: automationRoutes.routes.playground,
      load: () =>
        import("./pages/AutomationsIndexPage").then((m) => ({
          default: m.AutomationPlaygroundPage,
        })),
      accessRule: automationAccess.read,
      // `renderTemplate` is type-scoped: any automation grant may use it, so a
      // team-scoped user reaches the tab like the list.
      manageCapability: { objectType: automationResourceTypes.automation },
    },
  ],
});

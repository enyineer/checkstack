import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  automationRoutes,
  automationSettingsPage,
  pluginMetadata,
  automationAccess,
  automationContract,
  AutomationApi,
} from "@checkstack/automation-common";
import { automationTourContribution } from "@checkstack/automation-common";
import {
  automationProblemEvidence,
  automationRunFailingEvidence,
  automationDefinitionBrokenEvidence,
} from "./problem-evidence";
import { automationStoryLinkResolver } from "./story-links";

const ext = extensionScope({ plugin: pluginMetadata });

// Run presentation helpers other plugins' automation surfaces reuse (e.g. the
// catalog system hub's Automations tab), so they never re-implement them.
export { RunStatusPill } from "./pages/run-status-pill";
export { runElapsed } from "./pages/run-duration";
// Artifact presentation the catalog system hub's "Automation records" reuses.
export { ArtifactDataView } from "./components/ArtifactDataView";
export {
  artifactFiltersToParams,
  artifactTypeLabel,
} from "./pages/artifacts.logic";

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
 *   - `/automations/:automationId/artifacts`   -> Artifacts tab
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
const loadSettingsPage = () =>
  import("./pages/AutomationSettingsPage").then((m) => ({
    default: m.AutomationSettingsPage,
  }));

/**
 * One loader for creating and editing an automation: the shell shares a page
 * between routes that pass the same `load`, so saving a new automation moves
 * to its edit URL without remounting the editor.
 */
const loadAutomationEditPage = () =>
  import("./pages/AutomationEditPage").then((m) => ({
    default: m.AutomationEditPage,
  }));

export default createFrontendPlugin({
  metadata: pluginMetadata,
  // The names of every plugin-defined trigger, action and artifact type, for
  // `DefinitionName` (run pages, badges, the event checker).
  displayNames: [
    {
      namespace: "automationTrigger",
      noun: "trigger",
      resolve: async ({ ids, client }) => {
        const { items } = await client(AutomationApi).listTriggers.call({});
        const wanted = new Set(ids);
        return Object.fromEntries(
          items
            .filter((item) => wanted.has(item.qualifiedId))
            .map((item) => [item.qualifiedId, item.displayName]),
        );
      },
    },
    {
      namespace: "automationAction",
      noun: "action",
      resolve: async ({ ids, client }) => {
        const { items } = await client(AutomationApi).listActions.call({});
        const wanted = new Set(ids);
        return Object.fromEntries(
          items
            .filter((item) => wanted.has(item.qualifiedId))
            .map((item) => [item.qualifiedId, item.displayName]),
        );
      },
    },
    {
      namespace: "artifactType",
      noun: "record type",
      resolve: async ({ ids, client }) => {
        const { items } = await client(AutomationApi).listArtifactTypes.call({});
        const wanted = new Set(ids);
        return Object.fromEntries(
          items
            .filter((item) => wanted.has(item.qualifiedId))
            .map((item) => [item.qualifiedId, item.displayName]),
        );
      },
    },
  ],
  // Evidence of the "Automation failing" and "Automation problem" kinds.
  extensions: [
    defineTourChapters({ scope: ext, contribution: automationTourContribution }),
    automationRunFailingEvidence, automationProblemEvidence,
    automationDefinitionBrokenEvidence,
    automationStoryLinkResolver,
  ],
  // Settings > Organization > Automation settings (run retention).
  settings: {
    pages: [{ descriptor: automationSettingsPage, load: loadSettingsPage }],
  },
  routes: [
    {
      route: automationRoutes.routes.list,
      load: () =>
        import("./pages/AutomationsIndexPage").then((m) => ({
          default: m.AutomationsPage,
        })),
      // Team-scoped: a team with any automation grant may reach the list; the
      // backend `listAutomations` post-filters it to their own automations.
      gate: { procedure: automationContract.listAutomations },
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
      gate: { anyRule: [automationAccess.read] },
    },
    {
      route: automationRoutes.routes.create,
      load: () =>
        import("./pages/AutomationsIndexPage").then((m) => ({
          default: m.AutomationTemplatesPage,
        })),
      // Team-scoped: a team with an automation creator grant may reach create.
      gate: { procedure: automationContract.createAutomation },
    },
    {
      route: automationRoutes.routes.createBlank,
      load: loadAutomationEditPage,
      // Team-scoped: a team with an automation creator grant may reach create.
      gate: { procedure: automationContract.createAutomation },
    },
    {
      route: automationRoutes.routes.edit,
      load: loadAutomationEditPage,
      // Team-scoped: a team manager of an automation may reach its edit page
      // (the page + backend enforce the per-instance manage grant).
      gate: { procedure: automationContract.getAutomation },
    },
    {
      route: automationRoutes.routes.runs,
      load: () => import("./pages/RunsPage").then((m) => ({ default: m.RunsPage })),
      // Per-automation runs are authorized on the automation (`parent`),
      // so a team grant on it opens them without the global read rule.
      gate: { procedure: automationContract.listRuns },
    },
    {
      route: automationRoutes.routes.artifacts,
      load: () =>
        import("./pages/ArtifactsPage").then((m) => ({
          default: m.ArtifactsPage,
        })),
      // The same gate as reading the automation: its Artifacts tab is part of
      // the automation page (a team grant on it opens it).
      gate: { procedure: automationContract.getAutomation },
    },
    {
      route: automationRoutes.routes.runDetail,
      load: () =>
        import("./pages/RunDetailPage").then((m) => ({
          default: m.RunDetailPage,
        })),
      gate: { procedure: automationContract.getRun },
    },
    {
      route: automationRoutes.routes.playground,
      load: () =>
        import("./pages/AutomationsIndexPage").then((m) => ({
          default: m.AutomationPlaygroundPage,
        })),
      // `renderTemplate` is type-scoped: any automation grant may use it, so a
      // team-scoped user reaches the tab like the list.
      gate: { procedure: automationContract.listAutomations },
    },
  ],
});

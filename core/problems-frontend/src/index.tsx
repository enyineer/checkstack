import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  pluginMetadata,
  problemsRoutes,
  problemsSettingsPage,
  problemsTourContribution,
} from "@checkstack/problems-common";

/**
 * Problems pages. Every signed-in user may open them: what each caller sees
 * is filtered PER KIND by the backend (each kind's own read gate), so there
 * is no single problems rule to gate on.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  tour: { contribution: problemsTourContribution },
  routes: [
    {
      route: problemsRoutes.routes.list,
      load: () =>
        import("./pages/ProblemsListPage").then((m) => ({ default: m.ProblemsListPage })),
      gate: { signedIn: true },
    },
    {
      route: problemsRoutes.routes.detail,
      load: () => import("./pages/ProblemPage").then((m) => ({ default: m.ProblemPage })),
      gate: { signedIn: true },
    },
  ],
  settings: {
    pages: [
      {
        descriptor: problemsSettingsPage,
        sectionLayout: "stack",
        load: () =>
          import("./pages/ProblemsSettingsPage").then((m) => ({
            default: m.ProblemsSettingsPage,
          })),
      },
    ],
  },
});

// Reusable in other plugins' pages (a system's Problems tab, incidents).
export { ProblemsList, type ProblemsListProps } from "./components/ProblemsList";
export {
  EvidenceFacts,
  type EvidenceFact,
  type EvidenceFactsProps,
} from "./components/EvidenceFacts";

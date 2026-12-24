import {
  HomeSectionSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  pluginMetadata,
  problemsContract,
  problemsRoutes,
  problemsSettingsPage,
  problemsTourContribution,
  ProblemsApi,
} from "@checkstack/problems-common";
import { HomeChangedSection } from "./home/HomeChangedSection";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * Problems pages. Every signed-in user may open them: what each caller sees
 * is filtered PER KIND by the backend (each kind's own read gate), so there
 * is no single problems rule to gate on.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  // The kind names every problem is filed under, for `DefinitionName`.
  displayNames: [
    {
      namespace: "problemKind",
      noun: "problem type",
      resolve: async ({ client }) => {
        const kinds = await client(ProblemsApi).listProblemKinds.call({});
        return Object.fromEntries(kinds.map((kind) => [kind.kindId, kind.label]));
      },
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: problemsTourContribution }),
    // Home's "Changed" region (lower band): what opened, recovered or got worse
    // since the visitor's previous visit. Per-kind read filtering happens on
    // the server; a guest has no read and gets no section.
    ext.slot(HomeSectionSlot, {
      id: "home-changed",
      reads: [problemsContract.listProblems],
      component: HomeChangedSection,
      metadata: {
        id: "changed",
        band: "lower",
        title: "Changed",
        hideable: true,
        order: 20,
      },
    }),
  ],
  routes: [
    {
      route: problemsRoutes.routes.list,
      load: () =>
        import("./pages/ProblemsListPage").then((m) => ({ default: m.ProblemsListPage })),
      scope: { environment: true },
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

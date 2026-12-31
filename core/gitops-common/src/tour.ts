import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { gitopsContract } from "./rpc-contract";
import { gitopsRoutes } from "./routes";
import { resolveRoute, IaNodes, navAnchor } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const gitopsTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    id: "gitops",
    label: "Settings and GitOps",
    promise: "Find every setting, and keep your catalog and health checks as YAML in Git.",
    order: 110,
    since: "1.0.0",
    covers: [gitopsRoutes.routes.home],
    levels: [
    {
      level: "view",
      gate: gitopsContract.listProviders,
      promise: "Find your settings and see what is managed from Git.",
      steps: [
      {
        id: "settings",
        title: "Find your settings",
        text: "Settings groups every page by who it is for: Personal for you, Organization for managers, Platform for administrators. Organization and Platform pages appear only when you can change something on them, and the search box finds a setting by name.",
        anchor: navAnchor(IaNodes.settings),
      },
      {
        id: "locked",
        title: "Spot git-managed items",
        text: "Items created from a file are marked as managed by Git. Change the file in the repository instead of editing them in the app.",
        anchor: navAnchor(IaNodes.settings),
      },
      ],
    },
    {
      level: "operate",
      gate: gitopsContract.triggerSync,
      promise: "Find your settings, see what is managed from Git, and run a sync on demand.",
      steps: [
{
        id: "providers",
        title: "Open GitOps",
        text: "Settings, GitOps lists the Git repositories Checkstack syncs from and the last result of each sync. You see it when you may run a sync or change the repositories.",
        anchor: navAnchor(IaNodes.settings),
        route: gitopsRoutes.routes.home,
      },
{
        id: "sync",
        title: "Trigger a sync",
        text: "Run a sync after you push a change instead of waiting for the next scheduled one, and read what it created or updated.",
        anchor: navAnchor(IaNodes.settings),
      },
],
    },
    {
      level: "edit",
      gate: gitopsContract.createProvider,
      promise: "Find your settings, see what is managed from Git, and connect a repository.",
      steps: [
{
        id: "provider",
        title: "Connect a repository",
        text: "Point Checkstack at a repository, a branch and a path with your YAML files. Its password or token is kept as a secret.",
        anchor: navAnchor(IaNodes.settings),
        route: gitopsRoutes.routes.home,
        action: { label: "Open GitOps", gate: gitopsContract.createProvider, href: resolveRoute(gitopsRoutes.routes.home) },
      },
{
        id: "kinds",
        title: "Learn the file format",
        text: "The GitOps page explains every file Checkstack understands, and checks a file for you before you commit it.",
        anchor: navAnchor(IaNodes.settings),
      },
{
        id: "orphans",
        title: "Review removals",
        text: "When a file disappears, Checkstack asks before it deletes what the file created, so a mistake in Git does not wipe your setup.",
        anchor: navAnchor(IaNodes.settings),
      },
],
    },
    ],
  }),
  ],
});

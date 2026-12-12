import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { IaNodes, navAnchor } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { triageContract } from "./rpc-contract";
import { triageRoutes } from "./routes";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const triageTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "home",
    title: "Home and triage",
    promise: "Home shows what needs attention right now, worst first.",
    order: 10,
    since: "1.0.0",
    covers: [triageRoutes.routes.wallLinks],
    levels: [
    {
      level: "view",
      gate: triageContract.getIssues,
      promise: "See what needs attention right now.",
      steps: [
      {
        id: "home",
        title: "Start on home",
        text: "Home lists the systems that have problems in one table, worst first. Click a count above it to show only critical, degraded or watch systems; everything healthy stays out of your way.",
        anchor: navAnchor(IaNodes.home),
      },
      {
        id: "scope",
        title: "Narrow the list",
        text: "Use the environment and time controls at the top to focus the list on what you are responsible for.",
        anchor: navAnchor(IaNodes.home),
      },
      ],
    },
    {
      level: "operate",
      gate: triageContract.acknowledgeSystem,
      promise: "See what needs attention, and acknowledge or snooze problems so the team knows who has them.",
      steps: [
{
        id: "acknowledge",
        title: "Acknowledge a problem",
        text: "Open a row to see its problems, then acknowledge the system to tell the team you are looking at it. Snooze it when you know about it and need quiet for a while.",
        anchor: navAnchor(IaNodes.home),
      },
{
        id: "tasks",
        title: "Check your tasks",
        text: "Your follow-ups from incidents and maintenance appear in a strip above the list, so nothing you owe slips by.",
        anchor: navAnchor(IaNodes.home),
      },
],
    },
    {
      level: "admin",
      gate: triageContract.createWallLink,
      promise: "See what needs attention, tell the team who has it, and share a wall screen of your systems.",
      steps: [
{
        id: "wall",
        title: "Create a wall link",
        text: "A wall link shows the current status on a big screen without a sign-in. Create and revoke links under Settings, Wall links.",
        anchor: navAnchor(IaNodes.settings),
        route: triageRoutes.routes.wallLinks,
      },
],
    },
    ],
  }),
  ],
});

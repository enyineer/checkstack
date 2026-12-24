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
    id: "home",
    label: "Home",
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
        title: "Start on Home",
        text: "Home has one list of what needs attention, worst first. The sentence above it says how things are. Systems that are up stay out of your way.",
        anchor: navAnchor(IaNodes.home),
      },
      {
        id: "scope",
        title: "Narrow the list",
        text: "At the top of Home you choose between your teams and all systems. Home remembers your choice.",
        anchor: navAnchor(IaNodes.home),
      },
      ],
    },
    {
      level: "operate",
      gate: triageContract.acknowledgeSystem,
      promise: "See what needs attention, and tell the team what you are taking care of.",
      steps: [
{
        id: "acknowledge",
        title: "Say that you are handling it",
        text: "Open a row and choose Acknowledge. The team then sees your name on it. Choose Remind me later to hide it from you for a while.",
        anchor: navAnchor(IaNodes.home),
      },
{
        id: "tasks",
        title: "Check your tasks",
        text: "What is waiting for you, such as a system you are handling or a maintenance that starts soon, stands below the list, under For you.",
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

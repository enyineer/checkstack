import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { automationContract } from "./rpc-contract";
import { automationRoutes } from "./routes";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const automationTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "automations",
    title: "Automations",
    promise: "Automations react to events and do the routine work for you.",
    order: 80,
    since: "1.0.0",
    covers: [automationRoutes.routes.list],
    levels: [
    {
      level: "view",
      gate: automationContract.listAutomations,
      promise: "See what runs automatically.",
      steps: [
      {
        id: "list",
        title: "Open automations",
        text: "Automations lists every automation with its trigger, whether it is on and its recent runs.",
        anchor: navAnchor(IaNodes.automations),
        route: automationRoutes.routes.list,
      },
      {
        id: "runs",
        title: "Read a run",
        text: "Open a run to see which steps ran, what they received and why a step was skipped or failed.",
        anchor: navAnchor(IaNodes.automations),
      },
      ],
    },
    {
      level: "operate",
      gate: automationContract.manualRun,
      promise: "See what runs automatically, and run it by hand.",
      steps: [
{
        id: "run",
        title: "Run one now",
        text: "Start an automation manually when you need it, and cancel a run that is still going.",
        anchor: navAnchor(IaNodes.automations),
      },
],
    },
    {
      level: "edit",
      gate: automationContract.createAutomation,
      promise: "See what runs automatically, and build and test your own.",
      steps: [
{
        id: "create",
        title: "Start from a template",
        text: "Pick a template or start blank, choose a trigger, then add the actions it should take.",
        anchor: navAnchor(IaNodes.automations),
        action: { label: "Open automations", gate: automationContract.createAutomation, href: resolveRoute(automationRoutes.routes.list) },
      },
{
        id: "test",
        title: "Test before you turn it on",
        text: "Run the automation against a sample event, read the run, and switch it on once it does what you expect.",
        anchor: navAnchor(IaNodes.automations),
      },
],
    },
    ],
  }),
  ],
});

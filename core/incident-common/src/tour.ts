import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { incidentMessages } from "./messages";
import { incidentContract } from "./rpc-contract";
import { incidentRoutes } from "./routes";
import { problemsRoutes } from "@checkstack/problems-common";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const incidentTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "respond",
    title: incidentMessages.tourTitle,
    promise: "Incidents tell everyone what is broken and what you are doing about it.",
    order: 40,
    since: "1.0.0",
    covers: [incidentRoutes.routes.overview, problemsRoutes.routes.list],
    levels: [
    {
      level: "view",
      gate: incidentContract.listIncidents,
      promise: "Follow what is broken right now.",
      steps: [
      {
        id: "list",
        title: "Open incidents",
        text: "Incidents lists open and past incidents with the systems they affect.",
        anchor: navAnchor(IaNodes.incidents),
        route: incidentRoutes.routes.overview,
      },
      {
        id: "problems",
        title: "See what is failing",
        text: "Problems are opened automatically when a check fails or a signal breaches, and close on their own once it recovers. Each has a permanent page with its evidence and history.",
        anchor: navAnchor(problemsRoutes.routes.list),
        route: problemsRoutes.routes.list,
      },
      {
        id: "updates",
        title: "Read the updates",
        text: "Open an incident to read its timeline: what happened, what was done, and when it was resolved.",
        anchor: navAnchor(IaNodes.incidents),
      },
      ],
    },
    {
      level: "operate",
      gate: incidentContract.createIncident,
      promise: "Follow what is broken, and declare incidents and keep people informed.",
      steps: [
      {
        id: "declare",
        title: "Declare an incident",
        text: "Incidents are opened by people, not automatically. Give it a title, a severity and the systems it affects.",
        anchor: navAnchor(IaNodes.incidents),
        route: incidentRoutes.routes.overview,
        action: { label: "Open incidents", gate: incidentContract.createIncident, href: resolveRoute(incidentRoutes.routes.overview) },
      },
      {
        id: "update",
        title: "Post updates",
        text: "Add an update whenever something changes, so everyone follows along without asking.",
        anchor: navAnchor(IaNodes.incidents),
      },
      {
        id: "resolve",
        title: "Resolve it",
        text: "Resolve the incident when the problem is over. The timeline stays as the record.",
        anchor: navAnchor(IaNodes.incidents),
      },
      ],
    },
    ],
  }),
  ],
});

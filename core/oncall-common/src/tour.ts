import {
  defineTourChapter,
  defineTourContribution,
} from "@checkstack/tips-common";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { oncallContract } from "./rpc-contract";
import { oncallRoutes } from "./routes";

/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const oncallTourContribution = defineTourContribution({
  chapters: [
    defineTourChapter({
      plugin: pluginMetadata,
      id: "schedules",
      label: "On-call",
      promise:
        "On-call says who answers for a system right now, and who is next when nobody does.",
      order: 47,
      since: "1.0.0",
      covers: [
        oncallRoutes.routes.schedules,
        oncallRoutes.routes.policies,
        oncallRoutes.routes.pages,
      ],
      levels: [
        {
          level: "view",
          gate: oncallContract.listSchedules,
          promise: "Know who to reach.",
          steps: [
            {
              id: "system",
              title: "See who is on call",
              text: "Open Systems and pick one. Its page shows who is on call right now and who is next.",
              anchor: navAnchor(IaNodes.systems),
            },
            {
              id: "schedules",
              title: "Open the schedules",
              text: "Every schedule says who takes turns, in which time zone, and for which systems.",
              anchor: navAnchor(oncallRoutes.routes.schedules),
              route: oncallRoutes.routes.schedules,
            },
            {
              id: "pages",
              title: "Follow the alerts",
              text: "Every alert sent to the people on call is listed here: who was alerted, on which channel, and who answered.",
              anchor: navAnchor(oncallRoutes.routes.pages),
              route: oncallRoutes.routes.pages,
            },
          ],
        },
        {
          level: "edit",
          gate: oncallContract.createSchedule,
          promise:
            "Know who to reach, and plan who takes turns.",
          steps: [
            {
              id: "build",
              title: "Build a schedule",
              text: "Choose who takes turns and when, for example only at night, and see the next 14 days before you save.",
              anchor: navAnchor(oncallRoutes.routes.schedules),
              route: oncallRoutes.routes.schedules,
              action: {
                label: "New on-call schedule",
                gate: oncallContract.createSchedule,
                href: resolveRoute(oncallRoutes.routes.scheduleCreate),
              },
            },
            {
              id: "escalate",
              title: "Add an escalation policy",
              text: "It says who is alerted first, and who is next when nobody answers. Use it with a schedule for a system, a group or a team.",
              anchor: navAnchor(oncallRoutes.routes.policies),
              route: oncallRoutes.routes.policies,
            },
          ],
        },
      ],
    }),
  ],
  exempt: [
    {
      route: oncallRoutes.routes.pagingSync,
      reason:
        "An instance-wide administrator setting (it needs the global policy manage rule, which the chapter's levels do not); documented in the paging sync guide.",
    },
  ],
});

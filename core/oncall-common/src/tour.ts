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
      key: "schedules",
      title: "On-call",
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
              text: "A system's page shows who is on call right now and who is next, so you know who to reach before you start digging.",
              anchor: navAnchor(IaNodes.systems),
            },
            {
              id: "schedules",
              title: "Open the schedules",
              text: "On-call lists every schedule: the rotation, its time zone and where it is attached.",
              anchor: navAnchor(oncallRoutes.routes.schedules),
              route: oncallRoutes.routes.schedules,
            },
            {
              id: "pages",
              title: "Follow the pages",
              text: "Pages lists every alert sent to the people on call: who was reached, on which channel, and who answered.",
              anchor: navAnchor(oncallRoutes.routes.pages),
              route: oncallRoutes.routes.pages,
            },
          ],
        },
        {
          level: "edit",
          gate: oncallContract.createSchedule,
          promise:
            "Know who to reach, and build the rotations and escalation chains behind it.",
          steps: [
            {
              id: "build",
              title: "Build a schedule",
              text: "Stack layers of people who take turns, limit a layer to business hours or nights, and see the next 14 days before you save.",
              anchor: navAnchor(oncallRoutes.routes.schedules),
              route: oncallRoutes.routes.schedules,
              action: {
                label: "New schedule",
                gate: oncallContract.createSchedule,
                href: resolveRoute(oncallRoutes.routes.scheduleCreate),
              },
            },
            {
              id: "escalate",
              title: "Add an escalation policy",
              text: "A policy lists who is reached first and who next when nobody answers. Attach it with a schedule to a system, a group or a team.",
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

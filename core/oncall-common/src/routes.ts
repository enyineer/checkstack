import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the on-call plugin (Incidents > On-call): the
 * schedules index, the schedule editor and the escalation policies.
 */
export const oncallRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    schedules: {
      path: "/",
      ia: {
        parent: IaNodes.incidents,
        label: "On-call schedules",
        icon: "PhoneCall",
        order: 5,
        keywords: ["on-call", "oncall", "rotation", "schedule", "pager", "escalation", "shift"],
      },
    },
    pages: {
      path: "/pages",
      ia: {
        parent: IaNodes.incidents,
        label: "On-call alerts",
        icon: "BellRing",
        order: 6,
        keywords: [
          "page",
          "paging",
          "alert",
          "acknowledge",
          "escalation",
          "on-call",
        ],
      },
    },
    pageDetail: {
      path: "/pages/:pageId",
      ia: { parentRoute: "pages", label: "On-call alert" },
    },
    scheduleCreate: {
      path: "/schedules/new",
      ia: { parentRoute: "schedules", label: "New on-call schedule" },
    },
    scheduleEdit: {
      path: "/schedules/:scheduleId",
      ia: { parentRoute: "schedules", label: "Schedule" },
    },
    policies: {
      path: "/policies",
      ia: {
        parent: IaNodes.incidents,
        label: "Escalation policies",
        icon: "ListOrdered",
        order: 7,
        keywords: ["escalation", "policy", "levels", "steps"],
      },
    },
    pagingSync: {
      path: "/paging-sync",
      ia: {
        parent: IaNodes.incidents,
        label: "Sync with other tools",
        icon: "Share2",
        order: 8,
        keywords: [
          "pagerduty",
          "opsgenie",
          "incident",
          "mirror",
          "sync",
          "paging",
          "paging sync",
          "external",
        ],
      },
    },
    policyCreate: {
      path: "/policies/new",
      ia: { parentRoute: "policies", label: "New escalation policy" },
    },
    policyEdit: {
      path: "/policies/:policyId",
      ia: { parentRoute: "policies", label: "Escalation policy" },
    },
  },
});

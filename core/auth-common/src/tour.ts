import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { authContract } from "./rpc-contract";
import { authRoutes } from "./routes";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const authTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    id: "access",
    label: "Teams and access",
    promise: "Roles decide what you may do, teams decide which systems it applies to.",
    order: 100,
    since: "1.0.0",
    covers: [authRoutes.routes.settings, authRoutes.routes.signIn, authRoutes.routes.profile, authRoutes.routes.apiTokens],
    levels: [
    {
      level: "view",
      gate: authContract.getRoles,
      promise: "Understand your access.",
      steps: [
      {
        id: "profile",
        title: "Your profile",
        text: "Settings, Profile holds your name and sessions. API tokens lets you call Checkstack from scripts as yourself.",
        anchor: navAnchor(IaNodes.settings),
        route: authRoutes.routes.profile,
      },
      {
        id: "access",
        title: "Teams and access",
        text: "Your roles decide what you may do and your teams decide which systems it applies to. Settings, Profile lists your teams; Teams and access appears for people who can change teams, users or roles.",
        anchor: navAnchor(IaNodes.settings),
      },
      ],
    },
    {
      level: "edit",
      gate: authContract.createTeam,
      promise: "Understand your access, and give people access to the right systems.",
      steps: [
      {
        id: "teams",
        title: "Create a team",
        text: "A team owns systems. People on it get a role there, such as Viewer, Responder or Editor, and everything that belongs to a system follows its team.",
        anchor: navAnchor(IaNodes.settings),
        route: authRoutes.routes.settings,
        action: { label: "Open Teams and access", gate: authContract.createTeam, href: resolveRoute(authRoutes.routes.settings) },
      },
      {
        id: "members",
        title: "Add people",
        text: "Add members and set their role per team. Their access changes right away, with no new sign-in.",
        anchor: navAnchor(IaNodes.settings),
      },
      ],
    },
    {
      level: "admin",
      gate: authContract.createCustomRole,
      promise: "Understand your access, manage who has it, and define roles and sign-in.",
      steps: [
      {
        id: "roles",
        title: "Define roles",
        text: "A role says how much somebody may do in each area, from only looking to changing everything. Start from a ready-made role and adjust it.",
        anchor: navAnchor(IaNodes.settings),
        route: authRoutes.routes.settings,
        action: { label: "Open Teams and access", gate: authContract.createCustomRole, href: resolveRoute(authRoutes.routes.settings) },
      },
      {
        id: "signin",
        title: "Set up sign-in",
        text: "Settings, Sign-in turns on single sign-on, LDAP or registration for your organization.",
        anchor: navAnchor(IaNodes.settings),
        route: authRoutes.routes.signIn,
      },
      ],
    },
    ],
  }),
  ],
});

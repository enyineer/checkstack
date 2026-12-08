import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import {
  NavItemSchema,
  NavKeySchema,
  NavLabelSchema,
  NavPreferencesSchema,
  NavTargetSchema,
  RECENT_LIMIT,
  STARRED_LIMIT,
} from "./schemas";

/**
 * Navigation RPC contract: the user's Starred items, Recent items and
 * navigation preferences (default environment).
 *
 * Every procedure is `userType: "user"` with no access rule: this is personal
 * per-user state, always read and written for the SESSION user's own rows
 * (never a user id from the input). It is not team-scopable, so no
 * `instanceAccess` mode applies; the own-user scoping is pinned by the
 * navigation-backend router tests.
 */
export const navigationContract = {
  listStarred: proc({
    ai: {
      effect: "read",
      description:
        "List the pages, systems, dashboards and other items the user starred (their favorites, pinned to the top of the sidebar), in the user's order. A resource item's target carries its qualified resourceType (for example catalog.system) and resourceId; use it to answer questions about the user's own or favorite systems.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(z.array(NavItemSchema)),

  star: proc({
    ai: {
      effect: "mutate",
      description: `Star a page or object so it is pinned to the user's sidebar under Starred (add it to their favorites). Starring an item that is already starred only updates its label. A user can star at most ${STARRED_LIMIT} items.`,
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(z.object({ target: NavTargetSchema, label: NavLabelSchema }))
    .output(NavItemSchema),

  unstar: proc({
    ai: {
      effect: "mutate",
      description:
        "Unstar an item: remove it from the user's Starred sidebar favorites. Pass the item's key from {{tool:navigation.listStarred}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(z.object({ key: NavKeySchema }))
    .output(z.void()),

  reorderStarred: proc({
    ai: {
      effect: "mutate",
      description:
        "Reorder the user's Starred sidebar favorites. Pass every item key from {{tool:navigation.listStarred}} in the new order; unknown keys are ignored.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(z.object({ keys: z.array(NavKeySchema).max(STARRED_LIMIT) }))
    .output(z.void()),

  listRecent: proc({
    ai: {
      effect: "read",
      description: `List the pages and objects the user visited recently (their recent history in the sidebar), newest first, at most ${RECENT_LIMIT}. A resource item's target carries its qualified resourceType and resourceId.`,
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(z.array(NavItemSchema)),

  recordVisit: proc({
    ai: {
      exclude:
        "UI telemetry the app shell records on every navigation to fill the Recent list; it is not a user action an agent should take.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(z.object({ target: NavTargetSchema, label: NavLabelSchema }))
    .output(z.void()),

  getPreferences: proc({
    ai: {
      effect: "read",
      description:
        "Get the user's navigation preferences: the user's default environment, which the app's environment picker selects when they open the app (null means the organization's default environment is used).",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(NavPreferencesSchema),

  setPreferences: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the user's navigation preferences, such as their default environment for the app's environment picker. Only the fields you pass change; pass defaultEnvironmentId null to fall back to the organization's default. Find environment ids with {{tool:catalog.listEnvironments}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(NavPreferencesSchema.partial())
    .output(NavPreferencesSchema),
};

export type NavigationContract = typeof navigationContract;

/**
 * Client definition for type-safe `forPlugin` usage:
 * `const client = rpcApi.forPlugin(NavigationApi);`
 */
export const NavigationApi = createClientDefinition(
  navigationContract,
  pluginMetadata,
);

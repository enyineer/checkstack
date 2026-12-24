import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { navigationAccess } from "./access";
import { findabilitySettings } from "./findability-settings";
import {
  FindabilityReportInputSchema,
  FindabilityReportSchema,
  FindabilityStatusSchema,
  RecordFindabilityInputSchema,
} from "./findability";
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
 *
 * The findability procedures are the exception: the admin settings, report
 * and clear are gated on `navigation.findability.manage` (instance-wide
 * aggregate data, deliberately not team-scoped), and the client's ingest
 * stores counters without any user id.
 */
export const navigationContract = {
  listStarred: proc({
    ai: {
      label: "List starred items",
      effect: "read",
      description:
        "List the pages, systems, dashboards and other items the user starred (their favorites, pinned to the top of the sidebar), in the user's order. A resource item's target carries its qualified resourceType (for example catalog.system) and resourceId; use it to answer questions about the user's own or favorite systems.",
    },
    userType: "user",
    access: [],
  }).output(z.array(NavItemSchema)),

  star: proc({
    ai: {
      label: "Star an item",
      effect: "mutate",
      description: `Star a page or object so it is pinned to the user's sidebar under Starred (add it to their favorites). Starring an item that is already starred only updates its label. A user can star at most ${STARRED_LIMIT} items.`,
    },
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        target: NavTargetSchema.describe(
          "The page (routeId and params) or resource (resourceType and resourceId) to star.",
        ),
        label: NavLabelSchema.describe("Name shown in the sidebar."),
      }),
    )
    .output(NavItemSchema),

  unstar: proc({
    ai: {
      label: "Unstar an item",
      effect: "mutate",
      description:
        "Unstar an item: remove it from the user's Starred sidebar favorites. Pass the item's key from {{tool:navigation.listStarred}}.",
    },
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        key: NavKeySchema.describe("Key of the item to unstar."),
      }),
    )
    .output(z.void()),

  reorderStarred: proc({
    ai: {
      label: "Reorder starred items",
      effect: "mutate",
      description:
        "Reorder the user's Starred sidebar favorites. Pass every item key from {{tool:navigation.listStarred}} in the new order; unknown keys are ignored.",
    },
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        keys: z
          .array(NavKeySchema)
          .max(STARRED_LIMIT)
          .describe("Item keys in the new order."),
      }),
    )
    .output(z.void()),

  listRecent: proc({
    ai: {
      label: "List recent items",
      effect: "read",
      description: `List the pages and objects the user visited recently (their recent history in the sidebar), newest first, at most ${RECENT_LIMIT}. A resource item's target carries its qualified resourceType and resourceId.`,
    },
    userType: "user",
    access: [],
  }).output(z.array(NavItemSchema)),

  recordVisit: proc({
    docs: {
      summary: "Record a page or object visit for the caller's Recent list",
      description: "UI telemetry the app shell sends on every navigation.",
      sideEffects: [
        "Adds or refreshes the item in the caller's own Recent history.",
      ],
      notes: [
        "Per-user and capped to the most recent items.",
      ],
      idempotent: true,
    },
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
      label: "Get navigation preferences",
      effect: "read",
      description:
        "Get the user's navigation preferences: the user's default environment, which the app's environment picker selects when they open the app (null means the organization's default environment is used).",
    },
    userType: "user",
    access: [],
  }).output(NavPreferencesSchema),

  setPreferences: proc({
    ai: {
      label: "Set navigation preferences",
      effect: "mutate",
      description:
        "Change the user's navigation preferences, such as their default environment for the app's environment picker. Only the fields you pass change; pass defaultEnvironmentId null to fall back to the organization's default. Find environment ids with {{tool:catalog.listEnvironments}}.",
    },
    userType: "user",
    access: [],
  })
    .input(NavPreferencesSchema.partial())
    .output(NavPreferencesSchema),

  getFindabilityStatus: proc({
    docs: {
      summary: "Tell the app shell whether to count searches and page visits",
      description: "Lets the shell skip counting when the search and navigation statistics are off. Agents read the full settings with `navigation.getFindabilitySettings`.",
    },
    ai: {
      exclude:
        "Tells the app shell whether to count searches and page visits; agents read the full settings with navigation.getFindabilitySettings.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(FindabilityStatusSchema),

  recordFindability: proc({
    docs: {
      summary: "Record a batch of search and navigation counts from the app shell",
      sideEffects: [
        "Adds the counts while the search and navigation statistics are on.",
      ],
      notes: [
        "Returns `accepted` to say whether the batch was taken.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Counts the app shell sends in batches while the search and navigation statistics are on; it is not a user action an agent should take.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(RecordFindabilityInputSchema)
    .output(z.object({ accepted: z.boolean() })),

  ...findabilitySettings.procedures,

  getFindabilityReport: proc({
    ai: {
      label: "Get search and navigation statistics",
      effect: "read",
      description:
        "Read the search and navigation statistics: which pages are dead ends (not found, quick back-outs, empty states), which pages are slowest to reach from app start or Home, where palette searches led and which searches led nowhere. Aggregate counts only, for the last N days.",
    },
    userType: "user",
    access: [navigationAccess.findability],
    instanceAccess: { by: "global" },
  })
    .input(FindabilityReportInputSchema)
    .output(FindabilityReportSchema),

  clearFindabilityData: proc({
    ai: {
      label: "Delete search and navigation statistics",
      effect: "destructive",
      description:
        "Delete every stored count of the search and navigation statistics. The settings stay as they are. Cannot be undone.",
    },
    userType: "user",
    access: [navigationAccess.findability],
    instanceAccess: { by: "global" },
  }).output(z.object({ deletedRows: z.number().int().min(0) })),
};

/**
 * Client definition for type-safe `forPlugin` usage:
 * `const client = rpcApi.forPlugin(NavigationApi);`
 */
export const NavigationApi = createClientDefinition({ plugin: pluginMetadata, contract: navigationContract });

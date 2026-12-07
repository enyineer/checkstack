import { z } from "zod";
import { proc, settingsGroupSchema } from "@checkstack/common";

// =============================================================================
// SCHEMAS
// =============================================================================

/**
 * Schema for a search result displayed in the command palette.
 */
export const SearchResultSchema = z.object({
  id: z.string(),
  /**
   * `entity` (a system, incident, ...), `command` (an action or destination)
   * or `setting` (a settings page, section or field; `route` is its deep link).
   */
  type: z.enum(["entity", "command", "setting"]),
  title: z.string(),
  subtitle: z.string().optional(),
  /** Icon name (resolved by frontend) */
  iconName: z.string().optional(),
  category: z.string(),
  /** Route to navigate to when the result is selected */
  route: z.string().optional(),
  /** For commands: keyboard shortcuts */
  shortcuts: z.array(z.string()).optional(),
  /** Access rule IDs required to see this result */
  requiredAccessRules: z.array(z.string()).optional(),
  /**
   * Team-capability gate. When present, a caller who lacks the global
   * `requiredAccessRules` is STILL shown this item if a team of theirs can
   * create/manage `objectType` (or its `parentType`). Keeps team-scoped users
   * from losing commands they are authorized to run - see `filterByAccessRules`.
   */
  manageCapability: z
    .object({ objectType: z.string(), parentType: z.string().optional() })
    .optional(),
});

export type SearchResult = z.infer<typeof SearchResultSchema>;

/**
 * Schema for a registered command.
 * Commands are searchable and can have global keyboard shortcuts.
 */
export const CommandSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().optional(),
  /** Cross-platform keyboard shortcuts, e.g. ["meta+shift+i", "ctrl+shift+i"] */
  shortcuts: z.array(z.string()).optional(),
  category: z.string(),
  /** Icon name (resolved by frontend) */
  iconName: z.string().optional(),
  /** Route to navigate to when the command is executed */
  route: z.string(),
  /** Access rule IDs required to see/execute this command */
  requiredAccessRules: z.array(z.string()).optional(),
  /**
   * Team-capability gate. When present, a caller who lacks the global
   * `requiredAccessRules` is STILL shown this item if a team of theirs can
   * create/manage `objectType` (or its `parentType`). Keeps team-scoped users
   * from losing commands they are authorized to run - see `filterByAccessRules`.
   */
  manageCapability: z
    .object({ objectType: z.string(), parentType: z.string().optional() })
    .optional(),
});

export type Command = z.infer<typeof CommandSchema>;

/** One section of a settings page as returned by `findSettings`. */
export const FoundSettingsSectionSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
  /** Deep link: `/settings/<page>/<section>`. */
  path: z.string(),
  /** Searchable field labels of the section. */
  fields: z.array(z.string()),
  /** AI tools (`<pluginId>.<procedure>`) that read or change this section. */
  tools: z.array(z.string()),
});

/** A settings page the caller may open, as returned by `findSettings`. */
export const FoundSettingsPageSchema = z.object({
  id: z.string(),
  group: settingsGroupSchema,
  label: z.string(),
  description: z.string(),
  /** Deep link: `/settings/<page>`. */
  path: z.string(),
  /** `Settings / <Group> / <Page>`. */
  breadcrumb: z.string(),
  /** Visible sections only (sections the caller cannot open are omitted). */
  sections: z.array(FoundSettingsSectionSchema),
});

export type FoundSettingsPage = z.infer<typeof FoundSettingsPageSchema>;

// =============================================================================
// RPC CONTRACT
// =============================================================================

/**
 * Command palette RPC contract.
 * Provides search functionality across all registered providers.
 */
export const commandContract = {
  /**
   * Search across all registered search providers.
   * Returns results filtered by user access rules.
   */
  search: proc({
    ai: {
      exclude:
        "Command-palette plumbing (navigation entries and commands for the UI). Agents use the dedicated read tools and {{tool:command.findSettings}} instead.",
    },
    operationType: "query",
    userType: "public",
    access: [],
  })
    .input(z.object({ query: z.string() }))
    .output(z.array(SearchResultSchema)),

  /**
   * Get all registered commands (for browsing without a query).
   * Returns commands filtered by user access rules.
   */
  getCommands: proc({
    ai: {
      exclude:
        "Command-palette plumbing (keyboard shortcuts and UI commands). Agents use the dedicated tools for each action instead.",
    },
    operationType: "query",
    userType: "public",
    access: [],
  }).output(z.array(SearchResultSchema)),

  /**
   * Find where a setting lives. Lists the settings pages (and their sections)
   * the CALLER can open on this instance, optionally narrowed by a free-text
   * query and a group, with deep links and the AI tools that change each
   * section. Gate-filtered with the same rules the settings UI applies.
   */
  findSettings: proc({
    ai: {
      effect: "read",
      description:
        "Find where a setting lives in Settings (profile, notifications, appearance, API tokens, teams and access, sign-in, secrets, integrations, GitOps, telemetry sources, queue and cache, script packages, satellites, plugins) and which tools change it. Pass a query like 'rotation' or 'retention'; returns deep links you can give the user plus the tool names for each section. Only lists what the caller can open.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [],
  })
    .input(
      z
        .object({
          query: z.string().max(200).optional(),
          group: settingsGroupSchema.optional(),
          limit: z.number().int().min(1).max(50).optional(),
        })
        .optional(),
    )
    .output(z.object({ pages: z.array(FoundSettingsPageSchema) })),
};

export type CommandContract = typeof commandContract;

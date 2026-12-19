import { filterGuestCommands } from "./guest-commands";
import {
  type RpcContext,
  type Logger,
  implementContract,
} from "@checkstack/backend-api";
import { extractErrorMessage, gateNamesTeamManagers } from "@checkstack/common";
import {
  commandContract,
  filterByAccessRules,
  type SearchResult,
} from "@checkstack/command-common";
import type { CommandRegistry } from "./registry";
import {
  createFilterAccessibleIds,
  type SearchContext,
  type SearchPrincipal,
} from "@checkstack/command-backend-api";
import {
  collectGateResourceTypes,
  findVisibleSettings,
  getResolvedSettingsPages,
  getSettingsKeywordContributions,
  visibleSettingsKeywords,
  settingsSearchResults,
} from "./settings-registry";
import type {
  ResolvedSettingsPage,
  GatePrincipal,
} from "@checkstack/common";

/**
 * Creates the command router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */
/**
 * The rules to filter a caller's results by: the signed-in principal's rules,
 * or the Anonymous role's for a guest (fail closed to none).
 */
async function resolveCallerRules(context: RpcContext): Promise<string[]> {
  if (context.user) return getUserAccessRules(context);
  try {
    return await context.auth.getAnonymousAccessRules();
  } catch {
    return [];
  }
}

/** Guests also lose commands without rules (see `filterGuestCommands`). */
function applyGuestCommandRule<
  T extends { type: string; requiredAccessRules?: string[] },
>({
  items,
  context,
  callerRules,
}: {
  items: T[];
  context: RpcContext;
  callerRules: string[];
}): T[] {
  if (context.user) return items;
  return filterGuestCommands({ items, anonymousRules: callerRules });
}

const os = implementContract(commandContract);

/**
 * Extract access rules from the context user.
 * Only RealUser and ApplicationUser have access rules; ServiceUser doesn't.
 */
function getUserAccessRules(context: RpcContext): string[] {
  const user = context.user;
  if (!user) return [];
  if (user.type === "user" || user.type === "application") {
    return user.accessRules ?? [];
  }
  // ServiceUser has no accesss array - treated as having all access
  // but for search filtering, return empty (no filtering applied)
  return [];
}

/**
 * Resolve which of the `manageCapability` types declared by the candidate items
 * the caller can actually create/manage through a TEAM grant.
 *
 * Without this the palette filters on global rules only, so a team-scoped user
 * (a create-capability grant, no global `*.manage`) loses the very commands they
 * are allowed to run. Only the DISTINCT declared types are probed - a handful per
 * request - and `includeCreator` matches the `type-scoped` middleware, so a team
 * member who may CREATE the type qualifies before owning an instance.
 * Fails CLOSED: an auth error yields no team types, leaving global-rule gating.
 */
async function resolveManageableTypes({
  context,
  items,
  logger,
}: {
  context: RpcContext;
  items: SearchResult[];
  logger: Logger;
}): Promise<Set<string>> {
  const declared = new Set<string>();
  for (const item of items) {
    const capability = item.manageCapability;
    if (!capability) continue;
    declared.add(capability.objectType);
    if (capability.parentType) declared.add(capability.parentType);
  }
  return probeTeamGrantTypes({ context, types: declared, logger });
}

/**
 * Which of `types` the caller can create or manage through a TEAM grant.
 * Probes only the given (distinct, few) types. Fails CLOSED per type.
 */
async function probeTeamGrantTypes({
  context,
  types,
  logger,
}: {
  context: RpcContext;
  types: ReadonlySet<string>;
  logger: Logger;
}): Promise<Set<string>> {
  const user = context.user;
  if (!user || (user.type !== "user" && user.type !== "application")) {
    return new Set();
  }
  if (types.size === 0) return new Set();

  const granted = await Promise.all(
    [...types].map(async (objectType) => {
      try {
        const { hasGrant } = await context.auth.hasAnyTypeGrant({
          userId: user.id,
          userType: user.type as "user" | "application",
          objectType,
          action: "manage",
          includeCreator: true,
        });
        return hasGrant ? objectType : null;
      } catch (error) {
        logger.debug(
          `command palette: type-grant probe failed for ${objectType}: ${extractErrorMessage(error)}`,
        );
        return null;
      }
    }),
  );

  return new Set(granted.filter((t): t is string => t !== null));
}

/**
 * The settings-gate principal for the caller: access rules, team membership
 * and the team-grant types the registered settings gates depend on.
 */
async function resolveSettingsPrincipal({
  context,
  logger,
  isTeamManager,
}: {
  context: RpcContext;
  logger: Logger;
  isTeamManager: IsTeamManager;
}): Promise<GatePrincipal> {
  const user = context.user;
  const isHuman = user?.type === "user" || user?.type === "application";
  const teamCount =
    user && (user.type === "user" || user.type === "application")
      ? (user.teamIds?.length ?? 0)
      : 0;
  const pages = getResolvedSettingsPages();
  const managesAnyTeam =
    user?.type === "user" && gatesNeedTeamManager({ pages })
      ? await probeTeamManager({ userId: user.id, logger, isTeamManager })
      : false;
  return {
    isAuthenticated: isHuman,
    accessRules: getUserAccessRules(context),
    isInAnyTeam: teamCount > 0 || managesAnyTeam,
    managesAnyTeam,
    manageableTypes: await probeTeamGrantTypes({
      context,
      types: collectGateResourceTypes({ pages }),
      logger,
    }),
  };
}

/** Looks up whether a user manages at least one team (auth S2S). */
export type IsTeamManager = (params: { userId: string }) => Promise<boolean>;

function gatesNeedTeamManager({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): boolean {
  return pages.some((page) =>
    page.sections.some((section) =>
      gateNamesTeamManagers({ gate: section.gate }),
    ),
  );
}

/** Fails closed: an auth outage hides the manager-only page, never reveals it. */
async function probeTeamManager({
  userId,
  logger,
  isTeamManager,
}: {
  userId: string;
  logger: Logger;
  isTeamManager: IsTeamManager;
}): Promise<boolean> {
  try {
    return await isTeamManager({ userId });
  } catch (error) {
    logger.debug(
      `command palette: team-manager probe failed: ${extractErrorMessage(error)}`,
    );
    return false;
  }
}

/** Per-provider budget before its `signal` aborts. */
const PROVIDER_TIMEOUT_MS = 5000;
/** Results the palette shows per provider. */
const PROVIDER_RESULT_LIMIT = 50;
/** English-only in 1.0. */
const DEFAULT_LOCALE = "en";

function searchPrincipalOf({ context }: { context: RpcContext }): SearchPrincipal {
  const user = context.user;
  if (!user) return { kind: "anonymous" };
  return { kind: user.type, id: "id" in user ? user.id : user.type };
}

/** Run one provider; a failure or timeout yields no results, never a failed palette. */
async function runProvider({
  provider,
  query,
  base,
  logger,
  onlyCommands,
}: {
  provider: ReturnType<CommandRegistry["list"]>[number];
  query: string;
  base: Omit<SearchContext, "signal">;
  logger: Logger;
  onlyCommands?: boolean;
}): Promise<SearchResult[]> {
  try {
    const results = await provider.search({
      query,
      context: { ...base, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) },
    });
    const filtered = onlyCommands
      ? results.filter((r) => r.type === "command")
      : results;
    return filtered
      .toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, onlyCommands ? undefined : PROVIDER_RESULT_LIMIT);
  } catch (error) {
    logger.error(
      `Search provider ${provider.id} failed: ${extractErrorMessage(error)}`,
    );
    return [];
  }
}

export const createCommandRouter = ({
  logger,
  registry,
  isTeamManager,
}: {
  logger: Logger;
  registry: CommandRegistry;
  isTeamManager: IsTeamManager;
}) => {
  /**
   * Search across all registered search providers.
   * Results are aggregated from all providers, filtered by access rules,
   * and returned in priority order.
   */
  const search = os.search.handler(async ({ input, context }) => {
    const providers = registry.list();
    const query = input.query.toLowerCase().trim();

    // Get user access rules for filtering (the Anonymous role's for guests)
    const userAccessRules = await resolveCallerRules(context);
    const base = {
      principal: searchPrincipalOf({ context }),
      locale: DEFAULT_LOCALE,
      limit: PROVIDER_RESULT_LIMIT,
      userAccessRules,
      filterAccessibleIds: createFilterAccessibleIds({
        user: context.user,
        auth: context.auth,
      }),
    };

    // Execute all provider searches in parallel
    const providerResults = await Promise.all(
      providers.map((provider) =>
        runProvider({ provider, query, base, logger }),
      ),
    );

    // Settings pages/sections/fields the caller can open (gate-filtered here,
    // so they carry no requiredAccessRules). Skipped for an empty query: the
    // palette's empty state lists commands, not every settings page.
    if (query.length > 0) {
      try {
        const principal = await resolveSettingsPrincipal({ context, logger, isTeamManager });
        providerResults.push(
          settingsSearchResults({
            pages: getResolvedSettingsPages(),
            principal,
            query,
          }),
        );
      } catch (error) {
        logger.error(`Settings search failed: ${extractErrorMessage(error)}`);
      }
    }

    // Flatten, then filter by the global rules OR a team grant on a declared
    // manageCapability type (so team-scoped users keep their commands).
    const allResults = providerResults.flat();
    const manageableTypes = await resolveManageableTypes({
      context,
      items: allResults,
      logger,
    });
    return applyGuestCommandRule({
      items: filterByAccessRules({
        items: allResults,
        userAccessRules,
        manageableTypes,
      }),
      context,
      callerRules: userAccessRules,
    });
  });

  /**
   * Get all registered commands for browsing.
   * Returns commands filtered by user access rules.
   */
  const getCommands = os.getCommands.handler(async ({ context }) => {
    const providers = registry.list();
    const userAccessRules = await resolveCallerRules(context);
    const base = {
      principal: searchPrincipalOf({ context }),
      locale: DEFAULT_LOCALE,
      limit: PROVIDER_RESULT_LIMIT,
      userAccessRules,
      filterAccessibleIds: createFilterAccessibleIds({
        user: context.user,
        auth: context.auth,
      }),
    };

    // Empty query = return all items; only commands feed this endpoint.
    const providerResults = await Promise.all(
      providers.map((provider) =>
        runProvider({ provider, query: "", base, logger, onlyCommands: true }),
      ),
    );

    const allCommands = providerResults.flat();
    const manageableTypes = await resolveManageableTypes({
      context,
      items: allCommands,
      logger,
    });
    return applyGuestCommandRule({
      items: filterByAccessRules({
        items: allCommands,
        userAccessRules,
        manageableTypes,
      }),
      context,
      callerRules: userAccessRules,
    });
  });

  /**
   * Agent-facing settings discovery: the settings pages the caller can open,
   * ranked by an optional query, with deep links and per-section AI tools.
   */
  const findSettings = os.findSettings.handler(async ({ input, context }) => {
    const principal = await resolveSettingsPrincipal({ context, logger, isTeamManager });
    return {
      pages: findVisibleSettings({
        pages: getResolvedSettingsPages(),
        principal,
        query: input?.query,
        group: input?.group,
        limit: input?.limit,
      }),
    };
  });

  /** Runtime settings keywords for the pages the caller can open. */
  const getSettingsKeywords = os.getSettingsKeywords.handler(async ({ context }) => {
    const principal = await resolveSettingsPrincipal({ context, logger, isTeamManager });
    return {
      keywords: visibleSettingsKeywords({
        pages: getResolvedSettingsPages(),
        principal,
        contributions: getSettingsKeywordContributions(),
      }),
    };
  });

  return os.router({
    search,
    getCommands,
    findSettings,
    getSettingsKeywords,
  });
};

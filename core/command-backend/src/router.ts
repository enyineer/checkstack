import {
  type RpcContext,
  type Logger,
  implementContract,
} from "@checkstack/backend-api";
import {
  evaluateGate,
  extractErrorMessage,
  gateNamesTeamManagers,
  gateTeamNeeds,
  NO_TEAM_GRANTS,
  teamGrantTypes,
  type Gate,
  type GatePrincipal,
  type TeamGrantLevel,
  type TeamGrantTypes,
} from "@checkstack/common";
import {
  commandContract,
  type SearchResult,
} from "@checkstack/command-common";
import type { CommandRegistry, GatedSearchResult } from "./registry";
import {
  createFilterAccessibleIds,
  type SearchContext,
  type SearchPrincipal,
} from "@checkstack/command-backend-api";
import {
  findVisibleSettings,
  getResolvedSettingsPages,
  getSettingsKeywordContributions,
  visibleSettingsKeywords,
  settingsSearchResults,
} from "./settings-registry";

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

/**
 * PURE: the results the caller receives. A gate is evaluated exactly like a
 * route's (global rules, or a team grant at the level the backend checks). A
 * command WITHOUT a gate is for signed-in callers: it usually leads to a page
 * that needs an account, so a guest never sees it. Entity results carry no
 * gate, their provider filtered each object already.
 */
export function visibleResults({
  results,
  principal,
}: {
  results: readonly GatedSearchResult[];
  principal: GatePrincipal;
}): SearchResult[] {
  return results
    .filter(({ gate, result }) =>
      gate
        ? evaluateGate({ gate, principal })
        : result.type !== "command" || principal.isAuthenticated,
    )
    .map(({ result }) => result);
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
 * The team grants (of the ones the gates ask about) the caller holds. Asks the
 * auth service the same questions the RPC middleware asks when the command's
 * procedure is called, one per distinct type and level. Fails CLOSED per
 * question: an auth outage hides a command, it never reveals one.
 */
async function resolveTeamGrants({
  context,
  gates,
  logger,
}: {
  context: RpcContext;
  gates: readonly Gate[];
  logger: Logger;
}): Promise<TeamGrantTypes> {
  const user = context.user;
  if (!user || (user.type !== "user" && user.type !== "application")) {
    return NO_TEAM_GRANTS;
  }
  // Grants are held by teams: whoever is in none holds none.
  if (user.teamIds?.length === 0) return NO_TEAM_GRANTS;
  const caller = { userId: user.id, userType: user.type };
  const needs = gateTeamNeeds({ gate: { any: gates } });
  const held = await Promise.all(
    needs.map(async ({ type, level }) => {
      try {
        if (level === "create") {
          const { hasCapability } = await context.auth.hasCreateCapability({
            ...caller,
            objectType: type,
          });
          return hasCapability;
        }
        const { hasGrant } = await context.auth.hasAnyTypeGrant({
          ...caller,
          objectType: type,
          action: level,
        });
        return hasGrant;
      } catch (error) {
        logger.debug(
          `command palette: team grant lookup failed for ${type} (${level}): ${extractErrorMessage(error)}`,
        );
        return false;
      }
    }),
  );
  const typesAt = (level: TeamGrantLevel): string[] =>
    needs.filter((need, index) => held[index] && need.level === level).map((need) => need.type);
  return teamGrantTypes({
    read: typesAt("read"),
    operate: typesAt("operate"),
    manage: typesAt("manage"),
    create: typesAt("create"),
  });
}

/** The facts `gates` are evaluated against, for a user, an application or a guest. */
async function resolvePrincipal({
  context,
  gates,
  logger,
  isTeamManager,
}: {
  context: RpcContext;
  gates: readonly Gate[];
  logger: Logger;
  isTeamManager: IsTeamManager;
}): Promise<GatePrincipal> {
  const user = context.user;
  const teamCount =
    user && (user.type === "user" || user.type === "application")
      ? (user.teamIds?.length ?? 0)
      : 0;
  const managesAnyTeam =
    user?.type === "user" && gates.some((gate) => gateNamesTeamManagers({ gate }))
      ? await probeTeamManager({ userId: user.id, logger, isTeamManager })
      : false;
  const withoutGrants: GatePrincipal = {
    isAuthenticated: user?.type === "user" || user?.type === "application",
    accessRules: await resolveCallerRules(context),
    isInAnyTeam: teamCount > 0 || managesAnyTeam,
    managesAnyTeam,
    teamGrants: NO_TEAM_GRANTS,
  };
  // Every page load comes through here, and each question is a request to the
  // auth service. A grant can only open a gate, so nothing is asked about the
  // gates that are open already.
  const closed = gates.filter((gate) => !evaluateGate({ gate, principal: withoutGrants }));
  return {
    ...withoutGrants,
    teamGrants: await resolveTeamGrants({ context, gates: closed, logger }),
  };
}

const gatesOf = (results: readonly GatedSearchResult[]): Gate[] =>
  results.flatMap(({ gate }) => (gate ? [gate] : []));

const settingsGates = (): Gate[] =>
  getResolvedSettingsPages().flatMap((page) =>
    page.sections.map((section) => section.gate),
  );

/** Looks up whether a user manages at least one team (auth S2S). */
export type IsTeamManager = (params: { userId: string }) => Promise<boolean>;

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
}): Promise<GatedSearchResult[]> {
  try {
    const results = await provider.search({
      query,
      context: { ...base, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) },
    });
    const filtered = onlyCommands
      ? results.filter(({ result }) => result.type === "command")
      : results;
    return filtered
      .toSorted((a, b) => (b.result.score ?? 0) - (a.result.score ?? 0))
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

    const gatedResults = providerResults.flat();
    const results = visibleResults({
      results: gatedResults,
      principal: await resolvePrincipal({
        context,
        gates: gatesOf(gatedResults),
        logger,
        isTeamManager,
      }),
    });
    // Settings pages/sections/fields the caller can open. Skipped for an empty
    // query: the palette's empty state lists commands, not every settings page.
    if (query.length === 0) return results;
    try {
      const settings = settingsSearchResults({
        pages: getResolvedSettingsPages(),
        principal: await resolvePrincipal({
          context,
          gates: settingsGates(),
          logger,
          isTeamManager,
        }),
        query,
      });
      return [...results, ...settings];
    } catch (error) {
      logger.error(`Settings search failed: ${extractErrorMessage(error)}`);
      return results;
    }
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

    const commands = providerResults.flat();
    return visibleResults({
      results: commands,
      principal: await resolvePrincipal({
        context,
        gates: gatesOf(commands),
        logger,
        isTeamManager,
      }),
    });
  });

  /**
   * Agent-facing settings discovery: the settings pages the caller can open,
   * ranked by an optional query, with deep links and per-section AI tools.
   */
  const findSettings = os.findSettings.handler(async ({ input, context }) => {
    const principal = await resolvePrincipal({
      context,
      gates: settingsGates(),
      logger,
      isTeamManager,
    });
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
    const principal = await resolvePrincipal({
      context,
      gates: settingsGates(),
      logger,
      isTeamManager,
    });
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

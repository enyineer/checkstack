import { and, or, type AnyColumn, type SQL } from "drizzle-orm";
import {
  isEmptyReadScope,
  isRuleGranted,
  UNRESTRICTED_READ_SCOPE,
  type ReadScope,
} from "@checkstack/common";
import {
  readScopeSql,
  type AuthUser,
  type AuthService,
} from "@checkstack/backend-api";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
} from "@checkstack/healthcheck-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

/**
 * Authorization of the DETAILED run history (`getDetailedHistory`, `getRunById`,
 * `getRunCaptures`, `getDetailedAggregatedHistory`). Their contract `access` is
 * deliberately empty (the OR below is not expressible declaratively), so THIS
 * module is the authorization for them. Pinned by `history-access.test.ts`.
 *
 * A run belongs to a check and a system. The caller may read it when
 *
 * - a team role lets them manage the CHECK, or the SYSTEM (a system's owning
 *   team sees every run of it, whoever owns the check); or
 * - they manage health checks, or systems, through a global rule and neither the
 *   check nor the system is private to teams they are not on. A private object
 *   ignores global rules here exactly as it does everywhere else.
 *
 * Trusted services read everything.
 */
const CONFIGURATION_MANAGE_RULE =
  healthCheckAccess.configuration.manage.qualifiedId;
/** The parent convention: the parent's own global `{resourceType}.{action}` rule. */
const SYSTEM_MANAGE_RULE = `${catalogResourceTypes.system}.manage`;

/** A user/application principal (the only kinds that can hold team grants). */
type GrantHolder = AuthUser & { type: "user" | "application" };

const isGrantHolder = (user: AuthUser): user is GrantHolder =>
  user.type === "user" || user.type === "application";

const holds = ({ user, rule }: { user: GrantHolder; rule: string }): boolean =>
  isRuleGranted({ granted: user.accessRules ?? [], rule });

/** Runs whose check AND system are inside both scopes. */
export interface HistoryClause {
  configuration: ReadScope;
  system: ReadScope;
}

export type HistoryScope =
  /** Runs matching ANY clause (never empty). */
  | { kind: "scoped"; clauses: HistoryClause[] }
  /** No global rule and no team grant of either kind: the read is forbidden. */
  | { kind: "forbidden" };

/**
 * The scope of the run-history FEED for this caller. An auth error is thrown:
 * an empty scope would read as "no runs".
 */
export async function resolveHistoryScope({
  auth,
  user,
}: {
  auth: Pick<AuthService, "resolveReadScope">;
  user: AuthUser | undefined;
}): Promise<HistoryScope> {
  if (!user) return { kind: "forbidden" };
  if (user.type === "service") {
    return {
      kind: "scoped",
      clauses: [
        {
          configuration: UNRESTRICTED_READ_SCOPE,
          system: UNRESTRICTED_READ_SCOPE,
        },
      ],
    };
  }
  if (!isGrantHolder(user)) return { kind: "forbidden" };

  const scopeOf = ({
    type,
    action,
    hasGlobalAccess,
  }: {
    type: "configuration" | "system";
    action: "read" | "manage";
    hasGlobalAccess: boolean;
  }) =>
    auth.resolveReadScope({
      userId: user.id,
      userType: user.type,
      objectType:
        type === "configuration"
          ? healthCheckResourceTypes.configuration
          : catalogResourceTypes.system,
      action,
      hasGlobalAccess,
    });
  const clause = async (parts: {
    configuration: Promise<ReadScope>;
    system: Promise<ReadScope>;
  }): Promise<HistoryClause> => {
    const [configuration, system] = await Promise.all([
      parts.configuration,
      parts.system,
    ]);
    return { configuration, system };
  };
  const everything = Promise.resolve(UNRESTRICTED_READ_SCOPE);

  const clauses = await Promise.all([
    clause({
      configuration: scopeOf({ type: "configuration", action: "manage", hasGlobalAccess: false }),
      system: everything,
    }),
    clause({
      configuration: everything,
      system: scopeOf({ type: "system", action: "manage", hasGlobalAccess: false }),
    }),
    // The rule opens the caller's own side; the other side only has to be no
    // secret to them.
    ...(holds({ user, rule: CONFIGURATION_MANAGE_RULE })
      ? [
          clause({
            configuration: scopeOf({ type: "configuration", action: "manage", hasGlobalAccess: true }),
            system: scopeOf({ type: "system", action: "read", hasGlobalAccess: true }),
          }),
        ]
      : []),
    ...(holds({ user, rule: SYSTEM_MANAGE_RULE })
      ? [
          clause({
            configuration: scopeOf({ type: "configuration", action: "read", hasGlobalAccess: true }),
            system: scopeOf({ type: "system", action: "manage", hasGlobalAccess: true }),
          }),
        ]
      : []),
  ]);
  const matching = clauses.filter(
    ({ configuration, system }) =>
      !isEmptyReadScope({ scope: configuration }) &&
      !isEmptyReadScope({ scope: system }),
  );
  return matching.length === 0
    ? { kind: "forbidden" }
    : { kind: "scoped", clauses: matching };
}

/**
 * The feed's row filter, or `undefined` when every run is visible. No clause
 * matches nothing (never the full feed).
 */
export function historyClausesSql({
  clauses,
  configurationColumn,
  systemColumn,
}: {
  clauses: readonly HistoryClause[];
  configurationColumn: AnyColumn;
  systemColumn: AnyColumn;
}): SQL | undefined {
  const branches = clauses.map(({ configuration, system }) =>
    and(
      readScopeSql({ scope: configuration, column: configurationColumn }),
      readScopeSql({ scope: system, column: systemColumn }),
    ),
  );
  if (branches.length === 0) {
    return readScopeSql({ scope: { kind: "ids", ids: [] }, column: systemColumn });
  }
  // `or` drops an undefined branch, which here means "every run".
  return branches.includes(undefined) ? undefined : or(...branches);
}

/**
 * The same decision for ONE (check, system) pair, behind the single-run and
 * single-check reads. FAILS CLOSED on an auth error.
 */
export async function canReadRunScope({
  auth,
  user,
  configurationId,
  systemId,
}: {
  auth: Pick<AuthService, "check">;
  user: AuthUser | undefined;
  configurationId: string;
  systemId: string;
}): Promise<boolean> {
  if (!user) return false;
  if (user.type === "service") return true;
  if (!isGrantHolder(user)) return false;

  const may = async ({
    type,
    action,
    hasGlobalAccess,
  }: {
    type: "configuration" | "system";
    action: "read" | "manage";
    hasGlobalAccess: boolean;
  }) => {
    const { hasAccess } = await auth.check({
      userId: user.id,
      userType: user.type,
      ...(type === "configuration"
        ? {
            objectType: healthCheckResourceTypes.configuration,
            objectId: configurationId,
          }
        : { objectType: catalogResourceTypes.system, objectId: systemId }),
      action,
      hasGlobalAccess,
    });
    return hasAccess;
  };

  try {
    if (
      (await may({ type: "configuration", action: "manage", hasGlobalAccess: false })) ||
      (await may({ type: "system", action: "manage", hasGlobalAccess: false }))
    ) {
      return true;
    }
    if (
      holds({ user, rule: CONFIGURATION_MANAGE_RULE }) &&
      (await may({ type: "configuration", action: "manage", hasGlobalAccess: true })) &&
      (await may({ type: "system", action: "read", hasGlobalAccess: true }))
    ) {
      return true;
    }
    return (
      holds({ user, rule: SYSTEM_MANAGE_RULE }) &&
      (await may({ type: "system", action: "manage", hasGlobalAccess: true })) &&
      (await may({ type: "configuration", action: "read", hasGlobalAccess: true }))
    );
  } catch {
    // SECURITY: fail closed - an auth outage must not widen access.
    return false;
  }
}

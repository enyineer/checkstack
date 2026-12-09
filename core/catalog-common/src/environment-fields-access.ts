import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import { catalogAccess, catalogResourceTypes } from "./access";
import type { CatalogAccessAuth, CatalogAccessCaller } from "./caller-access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Who may read an environment's key/value fields (`metadata`).
 *
 * Environments themselves (id, name, description, members) stay a public
 * browse facet. Their FIELDS are visible exactly to callers who could attach a
 * system to the environment, plus those who may edit it:
 *
 * - Attaching (`setSystemEnvironments`) is authorized by MANAGE on the parent
 *   SYSTEM only, never by a grant on the environment. So a caller who manages
 *   at least one system (the global `catalog.system.manage` rule, or a team
 *   manage grant on any system) may attach EVERY environment and therefore
 *   reads every environment's fields.
 * - A caller who may edit environments (global `catalog.environment.manage`,
 *   or an owner/editor grant on a specific environment) reads the fields of the
 *   environments they can edit.
 * - Services read everything (trusted backend-to-backend).
 * - Anyone else (anonymous, plain viewers, users granted only on other plugins'
 *   resources) gets the environment without its fields.
 *
 * The decision is split into a PURE verdict (`decideEnvironmentFieldsScope`,
 * pinned by `environment-fields-access.test.ts`) and the async resolver that
 * feeds it from the auth service. Handlers MUST go through
 * `resolveVisibleEnvironmentFieldIds` + `redactEnvironmentFields`, so the read
 * rule cannot drift from the attach rule.
 */
export type EnvironmentFieldsScope = "all" | "manageable-only" | "none";

const SYSTEM_MANAGE_RULE = qualifyAccessRuleId(
  pluginMetadata,
  catalogAccess.system.manage,
);
const ENVIRONMENT_MANAGE_RULE = qualifyAccessRuleId(
  pluginMetadata,
  catalogAccess.environment.manage,
);

/**
 * Pure verdict. `manageable-only` means "only the environments the caller
 * holds a manage grant on" (resolved per id by the caller of this function).
 */
export function decideEnvironmentFieldsScope({
  principal,
  accessRules,
  managesAnySystem,
}: {
  principal: "service" | "anonymous" | "user";
  /** The caller's GLOBAL access rules (ignored for service / anonymous). */
  accessRules: readonly string[];
  /** Whether the caller holds a team MANAGE grant on at least one system. */
  managesAnySystem: boolean;
}): EnvironmentFieldsScope {
  if (principal === "service") return "all";
  // Anonymous callers hold no team grants and can never attach a system.
  if (principal === "anonymous") return "none";
  if (
    isRuleGranted({ granted: accessRules, rule: SYSTEM_MANAGE_RULE }) ||
    isRuleGranted({ granted: accessRules, rule: ENVIRONMENT_MANAGE_RULE })
  ) {
    return "all";
  }
  if (managesAnySystem) return "all";
  return "manageable-only";
}

/** The auth-service slice the resolver needs (`AuthService` satisfies it). */
export type EnvironmentFieldsAuth = Pick<
  CatalogAccessAuth,
  "listAccessibleObjectIds"
> & {
  hasAnyTypeGrant(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    action: "read" | "operate" | "manage";
    includeCreator?: boolean;
  }): Promise<{ hasGrant: boolean }>;
};

/**
 * The ids (from `environmentIds`) whose fields the caller may read. Fails
 * CLOSED: an auth-service error yields an empty set.
 */
export async function resolveVisibleEnvironmentFieldIds({
  user,
  auth,
  environmentIds,
}: {
  user: CatalogAccessCaller;
  auth: EnvironmentFieldsAuth;
  environmentIds: Iterable<string>;
}): Promise<Set<string>> {
  const unique = [...new Set(environmentIds)];
  if (unique.length === 0) return new Set();
  try {
    const principal =
      user === undefined
        ? "anonymous"
        : user.type === "service"
          ? "service"
          : "user";
    const accessRules =
      user && user.type !== "service" ? (user.accessRules ?? []) : [];
    const preliminary = decideEnvironmentFieldsScope({
      principal,
      accessRules,
      managesAnySystem: false,
    });
    if (preliminary !== "manageable-only") {
      return preliminary === "all" ? new Set(unique) : new Set();
    }
    // Only a real user/application reaches here (service/anonymous returned).
    if (!user || user.type === "service") return new Set();
    const { hasGrant } = await auth.hasAnyTypeGrant({
      userId: user.id,
      userType: user.type,
      objectType: catalogResourceTypes.system,
      action: "manage",
    });
    const scope = decideEnvironmentFieldsScope({
      principal,
      accessRules,
      managesAnySystem: hasGrant,
    });
    if (scope === "all") return new Set(unique);
    const editable = await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType: catalogResourceTypes.environment,
      objectIds: unique,
      action: "manage",
      hasGlobalAccess: false,
    });
    return new Set(editable);
  } catch {
    // SECURITY: fail closed - never return fields on an auth error.
    return new Set();
  }
}

/**
 * Strip `metadata` from environments whose id is not in `visibleIds` and mark
 * them `fieldsHidden: true`, so the UI can tell "has no fields" from "you may
 * not read its fields".
 */
export function redactEnvironmentFields<
  E extends { id: string; metadata: Record<string, unknown> | null },
>({
  environments,
  visibleIds,
}: {
  environments: E[];
  visibleIds: ReadonlySet<string>;
}): Array<E & { fieldsHidden?: boolean }> {
  return environments.map((environment) =>
    visibleIds.has(environment.id)
      ? environment
      : { ...environment, metadata: null, fieldsHidden: true },
  );
}

/** Resolve the caller's verdict and redact in one step (handler helper). */
export async function scopeEnvironmentFieldsForCaller<
  E extends { id: string; metadata: Record<string, unknown> | null },
>({
  user,
  auth,
  environments,
}: {
  user: CatalogAccessCaller;
  auth: EnvironmentFieldsAuth;
  environments: E[];
}): Promise<Array<E & { fieldsHidden?: boolean }>> {
  if (environments.length === 0) return environments;
  const visibleIds = await resolveVisibleEnvironmentFieldIds({
    user,
    auth,
    environmentIds: environments.map((e) => e.id),
  });
  return redactEnvironmentFields({ environments, visibleIds });
}

import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import type { AuthUser } from "@checkstack/backend-api";
import {
  automationAccess,
  pluginMetadata,
} from "@checkstack/automation-common";
import {
  authorizeSecretReferences,
  type SecretReferenceAuthorization,
} from "@checkstack/secrets-common";

/**
 * Handler-enforced write authorization for automations that no
 * `instanceAccess` mode can express. Pinned by `write-access.test.ts` and
 * surfaced through `accessNote` on `createAutomation` / `updateAutomation`.
 */

const QUALIFIED_MANAGE_RULE = qualifyAccessRuleId(
  pluginMetadata,
  automationAccess.manage,
);

/**
 * Does the caller hold the GLOBAL automation manage rule? Wildcard admins and
 * trusted services do; a team-scoped manager (grant only) does not.
 */
export function hasGlobalAutomationManage(user: AuthUser | undefined): boolean {
  if (!user) return false;
  if (user.type === "service") return true;
  const rules = user.accessRules ?? [];
  return isRuleGranted({ granted: rules, rule: QUALIFIED_MANAGE_RULE });
}

/**
 * PURE: may the caller save `next` (an automation definition) over `previous`
 * with respect to `${{ secrets.NAME }}` references (action configs, including
 * script actions' `secretEnv`)? Delegates to the secrets platform's decision,
 * supplying the automation "global manage" verdict.
 */
export function resolveAutomationSecretReferenceAccess({
  user,
  previous,
  next,
}: {
  user: AuthUser | undefined;
  previous: unknown;
  next: unknown;
}): SecretReferenceAuthorization {
  return authorizeSecretReferences({
    principal: user,
    holdsGlobalManage: hasGlobalAutomationManage(user),
    previous,
    next,
  });
}

/**
 * PURE: which `runAs` (if any) must the caller be able to BIND for this
 * update? Closes the confused-deputy gap where only an explicitly supplied
 * `runAs` was checked: a caller who could not bind the EXISTING service
 * account could still rewrite the actions it runs with that authority.
 *
 * - An explicit `runAs` in the input is always checked (unchanged behavior).
 * - Otherwise, when the definition CHANGES and the automation already runs as
 *   an account, that effective account is re-checked against the caller.
 * - Name/description/group/status-only edits re-check nothing.
 * - Trusted services (GitOps apply) are exempt: they carry no access rules
 *   and are trusted like the platform itself.
 */
export function resolveRunAsToRecheck({
  user,
  inputRunAs,
  existingRunAs,
  definitionChanged,
}: {
  user: AuthUser | undefined;
  inputRunAs: string | undefined;
  existingRunAs: string | null | undefined;
  definitionChanged: boolean;
}):
  | { kind: "none" }
  | { kind: "explicit"; runAs: string }
  | { kind: "existing"; runAs: string } {
  if (inputRunAs !== undefined) return { kind: "explicit", runAs: inputRunAs };
  if (user?.type === "service") return { kind: "none" };
  if (!definitionChanged || !existingRunAs) return { kind: "none" };
  return { kind: "existing", runAs: existingRunAs };
}

/**
 * Structural equality of two JSON-like definitions, insensitive to object key
 * order (the stored definition and an editor round-trip may order keys
 * differently).
 */
export function definitionsEqual({
  a,
  b,
}: {
  a: unknown;
  b: unknown;
}): boolean {
  return stableStringify(a) === stableStringify(b);
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sortKeys(item));
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).toSorted()) {
      const child = (value as Record<string, unknown>)[key];
      if (child === undefined) continue;
      sorted[key] = sortKeys(child);
    }
    return sorted;
  }
  return value;
}

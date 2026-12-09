import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import { secretsAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { collectSecretNames, SECRET_NAME_REGEX } from "./secret-field";
import { normalizeSecretEnvValue } from "./env-mapping";

/**
 * Write-time authorization for `${{ secrets.NAME }}` REFERENCES.
 *
 * A secret reference is resolved at run time with no notion of who authored
 * it, so the authorization happens when a configuration that carries one is
 * SAVED. This module is the platform-owned, domain-agnostic decision: each
 * owning plugin (health checks, automations, ...) calls it from its own
 * create/update handler and supplies its OWN "caller holds the global manage
 * rule for the resource being saved" verdict. The secrets platform never
 * imports a domain package.
 *
 * Only references NEWLY ADDED compared to the previously stored version are
 * checked, so existing configurations keep saving and running untouched.
 */

/** Fully-qualified id of the reference rule: `secrets.secret-reference.operate`. */
export const SECRET_USE_ACCESS_RULE_ID = qualifyAccessRuleId(
  pluginMetadata,
  secretsAccess.reference,
);

/**
 * The id this rule had before the access redesign (a verb hidden in the
 * resource name). It is no longer registered; role rows that still carry it are
 * rewritten to {@link SECRET_USE_ACCESS_RULE_ID} by the role migration. Until
 * that has run, a principal holding it is still honoured so nobody loses access.
 */
export const LEGACY_SECRET_USE_ACCESS_RULE_ID = "secrets.secret.use.manage";

/** Key under which consumers declare a least-privilege secret->env mapping. */
const SECRET_ENV_KEY = "secretEnv";

/**
 * Collect every secret name a configuration value references: every
 * `${{ secrets.NAME }}` template anywhere in the tree, plus the tolerated bare
 * secret names inside any `secretEnv` mapping (a bare name there resolves
 * exactly like the template - see `secretEnvValueSchema`). Schema-free on
 * purpose, so it covers every consumer's config shape without importing it.
 */
export function collectSecretReferenceNames({
  value,
}: {
  value: unknown;
}): string[] {
  const names = new Set<string>(collectSecretNames({ value }));
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (node === null || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      if (key === SECRET_ENV_KEY && isPlainRecord(child)) {
        for (const mapped of Object.values(child)) {
          if (typeof mapped !== "string") continue;
          if (!SECRET_NAME_REGEX.test(mapped)) continue;
          for (const name of collectSecretNames({
            value: normalizeSecretEnvValue(mapped),
          })) {
            names.add(name);
          }
        }
      }
      walk(child);
    }
  };
  walk(value);
  return [...names].toSorted();
}

/**
 * The secret names `next` references that `previous` did not. `previous` is
 * the stored version (undefined for a create).
 */
export function findAddedSecretReferences({
  previous,
  next,
}: {
  previous: unknown;
  next: unknown;
}): string[] {
  const before = new Set(collectSecretReferenceNames({ value: previous }));
  return collectSecretReferenceNames({ value: next }).filter(
    (name) => !before.has(name),
  );
}

/**
 * The minimal principal shape the decision needs (structurally compatible with
 * `AuthUser` from `@checkstack/backend-api`, without depending on it).
 */
export interface SecretReferencePrincipal {
  type: string;
  accessRules?: readonly string[];
}

/**
 * Whether a principal holds the `secrets.secret-reference.operate` rule (or
 * `*`), or its pre-redesign id `secrets.secret.use.manage` until roles migrate.
 */
export function holdsSecretUseRule(
  principal: SecretReferencePrincipal | undefined,
): boolean {
  const rules = principal?.accessRules ?? [];
  return (
    isRuleGranted({ granted: rules, rule: SECRET_USE_ACCESS_RULE_ID }) ||
    rules.includes(LEGACY_SECRET_USE_ACCESS_RULE_ID)
  );
}

export type SecretReferenceAuthorization =
  | { allowed: true }
  | { allowed: false; secretNames: string[]; message: string };

/**
 * PURE decision: may this caller save `next` (replacing `previous`)?
 *
 * - No newly added reference -> allowed (existing references are untouched).
 * - A trusted service principal (GitOps apply, S2S) -> allowed. GitOps repo
 *   contributors are trusted to the same degree as the platform itself.
 * - The caller holds the GLOBAL manage rule of the resource being saved
 *   (`holdsGlobalManage`, decided by the owning plugin) -> allowed.
 * - The caller holds `secrets.secret-reference.operate` (or `*`) -> allowed.
 * - Otherwise denied, naming every newly referenced secret.
 */
export function authorizeSecretReferences({
  principal,
  holdsGlobalManage,
  previous,
  next,
}: {
  principal: SecretReferencePrincipal | undefined;
  holdsGlobalManage: boolean;
  previous: unknown;
  next: unknown;
}): SecretReferenceAuthorization {
  const added = findAddedSecretReferences({ previous, next });
  if (added.length === 0) return { allowed: true };
  if (principal?.type === "service") return { allowed: true };
  if (principal && holdsGlobalManage) return { allowed: true };
  if (holdsSecretUseRule(principal)) return { allowed: true };
  return {
    allowed: false,
    secretNames: added,
    message: formatSecretReferenceDenial({ secretNames: added }),
  };
}

/** Human-readable FORBIDDEN message naming the rejected secret(s). */
export function formatSecretReferenceDenial({
  secretNames,
}: {
  secretNames: string[];
}): string {
  const list = secretNames.map((name) => `"${name}"`).join(", ");
  const noun = secretNames.length === 1 ? "secret" : "secrets";
  return (
    `You are not allowed to reference the ${noun} ${list}. Referencing a ` +
    `secret requires the global manage permission for this resource or the ` +
    `"${SECRET_USE_ACCESS_RULE_ID}" permission. Ask an administrator to grant ` +
    `it, or to add the reference for you.`
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

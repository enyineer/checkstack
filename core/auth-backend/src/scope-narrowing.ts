import { isRuleGranted } from "@checkstack/common";
import { MCP_WRITE_TOOLS_SCOPES } from "@checkstack/auth-common";

/**
 * OAuth scope narrowing (introspect-time) for the AI platform OAuth AS.
 *
 * Scope strings ARE qualified access-rule IDs (the same vocabulary
 * `autoAuthMiddleware` enforces), plus a thin two-bundle umbrella layer:
 * - `checkstack:read`  -> every registered `*.read` rule.
 * - `checkstack:write` -> every registered `*.read`, `*.operate` and `*.manage`
 *   rule (operate = act on existing things: acknowledge, run now, post an update).
 *
 * Bundles are expanded from the LIVE access-rule catalog (never a hand-kept
 * list) BEFORE intersection, so a bundle can still only ever narrow.
 *
 * The single invariant (LOCKED, decision 4): the narrowed set is always a
 * subset of the principal's real rules. A token can only NARROW a principal,
 * never widen it. This module is pure so the invariant is property/fuzz-tested
 * (`scope-narrowing.test.ts`) without any DB.
 */

/** The two curated umbrella scopes (decision §12). */
export const SCOPE_BUNDLE = {
  read: "checkstack:read",
  write: "checkstack:write",
} as const;

/**
 * The scopes that expand to write rules: the `all` marker
 * (`checkstack:write`) and the `non-destructive` marker
 * (`checkstack:write:safe`). Both grant read/operate/manage; the RPC middleware
 * separately caps the EFFECT of a call by the connection's level. The `none`
 * marker (`checkstack:write:none`) expands to nothing.
 */
const WRITE_BUNDLE_SCOPES = new Set<string>([
  SCOPE_BUNDLE.write,
  MCP_WRITE_TOOLS_SCOPES["non-destructive"],
]);

/** The admin wildcard rule (mirrors `enrichUser`'s admin -> `["*"]`). */
const ADMIN_WILDCARD = "*";

function isReadRule(ruleId: string): boolean {
  return ruleId.endsWith(".read");
}

function isOperateRule(ruleId: string): boolean {
  return ruleId.endsWith(".operate");
}

function isManageRule(ruleId: string): boolean {
  return ruleId.endsWith(".manage");
}

/**
 * Expand the bundle umbrella scopes against the live catalog. Raw access-rule
 * IDs pass through unchanged; unknown bundle strings are dropped (a client
 * cannot invent a scope that maps to nothing useful).
 */
export function expandBundles({
  requested,
  catalog,
}: {
  /** The token's granted scope strings (raw IDs and/or bundle IDs). */
  requested: readonly string[];
  /** All currently-registered qualified access-rule IDs. */
  catalog: readonly string[];
}): string[] {
  const expanded = new Set<string>();
  for (const scope of requested) {
    if (scope === SCOPE_BUNDLE.read) {
      for (const id of catalog) if (isReadRule(id)) expanded.add(id);
    } else if (WRITE_BUNDLE_SCOPES.has(scope)) {
      for (const id of catalog) {
        if (isReadRule(id) || isOperateRule(id) || isManageRule(id)) {
          expanded.add(id);
        }
      }
    } else {
      // Raw access-rule ID — keep verbatim (validated by the intersection).
      // Unknown markers (e.g. `checkstack:write:none`) map to nothing here.
      expanded.add(scope);
    }
  }
  return [...expanded];
}

/**
 * The access rules a token's scopes stand for, whether or not its user holds
 * them. It bounds what the token may do with the user's TEAM roles, which are
 * not rules of theirs. Never contains the wildcard: a token always names what it
 * may do.
 */
export function grantedRulesOf({
  requested,
  catalog,
}: {
  requested: readonly string[];
  catalog: readonly string[];
}): string[] {
  return expandBundles({ requested, catalog }).filter(
    (rule) => rule !== ADMIN_WILDCARD,
  );
}

/**
 * Narrow a token's granted scopes against the principal's LIVE rules.
 *
 * `narrowed = expandBundles(requested) ∩ effective(principalRules)`, where
 * "effective" honors level implication (manage > operate > read).
 *
 * Guarantees (proven by the property test):
 * - every narrowed rule is granted by the principal's rules — never widens.
 * - the result never contains the bare `"*"` wildcard (admin tokens carry the
 *   concrete expanded set, so a leaked admin token is not a god-token).
 */
export function narrowScopes({
  requested,
  principalRules,
  catalog,
}: {
  requested: readonly string[];
  principalRules: readonly string[];
  catalog: readonly string[];
}): string[] {
  const expanded = expandBundles({ requested, catalog });
  const narrowed = new Set<string>();
  for (const rule of expanded) {
    if (rule === ADMIN_WILDCARD) continue; // never propagate the god-scope
    // The ceiling is the principal's EFFECTIVE rules: the wildcard, the exact
    // id, or a higher level of the same noun (manage implies operate and read),
    // so a role holding only `x.y.manage` can still carry `x.y.read`. Only
    // rules in the live catalog (or granted verbatim and held) survive.
    if (principalRules.includes(ADMIN_WILDCARD)) {
      if (catalog.includes(rule)) narrowed.add(rule);
    } else if (isRuleGranted({ granted: principalRules, rule })) {
      narrowed.add(rule);
    }
  }
  return [...narrowed];
}

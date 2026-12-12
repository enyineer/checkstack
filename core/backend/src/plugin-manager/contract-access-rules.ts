import type { AnyContractRouter } from "@orpc/contract";
import type { AccessRule } from "@checkstack/common";

/**
 * Every access rule a contract uses, de-duplicated by qualified id, in first-use
 * order. `rpc.registerRouter` registers the rules this returns, so a plugin only
 * calls `registerAccessRules` for rules that no procedure uses.
 */
export function collectContractAccessRules({
  contract,
}: {
  contract: AnyContractRouter;
}): AccessRule[] {
  const seen = new Map<string, AccessRule>();
  for (const procedure of Object.values(contract as Record<string, unknown>)) {
    if (!procedure || typeof procedure !== "object") continue;
    const orpc = (procedure as Record<string, unknown>)["~orpc"] as
      | { meta?: { access?: AccessRule[] } }
      | undefined;
    for (const rule of orpc?.meta?.access ?? []) {
      if (!seen.has(rule.qualifiedId)) seen.set(rule.qualifiedId, rule);
    }
  }
  return [...seen.values()];
}

/** A rule as stored in the access-rule registry: `id` is the qualified id. */
export type RegisteredAccessRule = AccessRule & { pluginId: string };

/**
 * Rules of `contract` that `pluginId` OWNS and that are not registered yet,
 * already in registered form. A rule owned by another plugin (a contract may
 * reference e.g. a health-check rule) is never registered here: its owner
 * registers it, and boot validation fails when no loaded plugin did.
 */
export function newOwnedContractRules({
  pluginId,
  contract,
  registered,
}: {
  pluginId: string;
  contract: AnyContractRouter;
  registered: readonly RegisteredAccessRule[];
}): RegisteredAccessRule[] {
  const known = new Set(registered.map((rule) => rule.id));
  return collectContractAccessRules({ contract })
    .filter((rule) => rule.pluginId === pluginId && !known.has(rule.qualifiedId))
    .map((rule) => ({ ...rule, id: rule.qualifiedId, pluginId }));
}

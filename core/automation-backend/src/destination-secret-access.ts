import { ORPCError } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import { isStoredSecretMarker } from "@checkstack/common";
import type { AutomationDefinition } from "@checkstack/automation-common";
import {
  dedupeDestinationSecretConflicts,
  scanDestinationSecretScope,
  type DestinationSecretConflicts,
} from "@checkstack/secrets-backend";
import {
  holdsSecretUseRule,
  SECRET_USE_ACCESS_RULE_ID,
} from "@checkstack/secrets-common";
import {
  collectProviderActions,
  createStepPairing,
  type GetActionSchema,
} from "./action-config-secrets";
import { hasGlobalAutomationManage } from "./write-access";

/**
 * Write-time guard against redirecting a STORED step credential (the
 * automation twin of the health-check rule in
 * `healthcheck-backend/src/destination-secret-access.ts`).
 *
 * An update that changes a step's `x-destination` field (e.g. the webhook URL)
 * while keeping a stored secret of that step (an untouched marker, a blank /
 * absent field, the same `${{ secrets.NAME }}` reference, or a marker copied
 * from another step) would send that credential to the new destination. That
 * needs the global automation manage rule, `secrets.secret-reference.operate`
 * (or `*`), or a trusted service (GitOps apply, S2S). Otherwise the update is
 * FORBIDDEN until the secret is re-entered or cleared.
 *
 * The check is per step: a step's secrets are only ever sent by that step. A
 * step with no stored counterpart (new, duplicated, moved without an id)
 * compares against nothing, so any destination it has counts as changed.
 *
 * Handler-enforced; pinned by `destination-secret-access.test.ts` and
 * surfaced via `accessNote` on `updateAutomation`.
 */
export function findAutomationDestinationSecretConflicts({
  stored,
  incoming,
  getActionSchema,
}: {
  stored: AutomationDefinition;
  incoming: AutomationDefinition;
  getActionSchema: GetActionSchema;
}): DestinationSecretConflicts {
  const partnerOf = createStepPairing(stored);
  const conflicts: DestinationSecretConflicts = {
    changedDestinations: [],
    keptSecrets: [],
  };
  for (const located of collectProviderActions(incoming.actions)) {
    const schema = getActionSchema(located.node.action);
    if (!schema) continue;
    const step: DestinationSecretConflicts = {
      changedDestinations: [],
      keptSecrets: [],
    };
    scanDestinationSecretScope({
      schema,
      incoming: located.node.config,
      stored: partnerOf(located)?.config,
      prefix: `${located.path}.config`,
      result: step,
      isStoredHandle: isStoredSecretMarker,
    });
    // Only a conflict when the SAME step keeps a secret and moves.
    if (step.changedDestinations.length > 0 && step.keptSecrets.length > 0) {
      conflicts.changedDestinations.push(...step.changedDestinations);
      conflicts.keptSecrets.push(...step.keptSecrets);
    }
  }
  return dedupeDestinationSecretConflicts(conflicts);
}

export type AutomationDestinationSecretAuthorization =
  | { allowed: true }
  | {
      allowed: false;
      secretFields: string[];
      destinationFields: string[];
      message: string;
    };

const leafName = (path: string): string => path.slice(path.lastIndexOf(".") + 1);

/** PURE decision for an automation update. */
export function resolveAutomationDestinationSecretAccess({
  user,
  stored,
  incoming,
  getActionSchema,
}: {
  user: AuthUser | undefined;
  stored: AutomationDefinition;
  incoming: AutomationDefinition;
  getActionSchema: GetActionSchema;
}): AutomationDestinationSecretAuthorization {
  const { changedDestinations, keptSecrets } =
    findAutomationDestinationSecretConflicts({ stored, incoming, getActionSchema });
  if (changedDestinations.length === 0 || keptSecrets.length === 0) {
    return { allowed: true };
  }
  // Covers services, `*` and the global automation manage rule.
  if (hasGlobalAutomationManage(user)) return { allowed: true };
  if (holdsSecretUseRule(user)) return { allowed: true };
  const secrets = [...new Set(keptSecrets.map((path) => leafName(path)))].join(", ");
  const destinations = [
    ...new Set(changedDestinations.map((path) => leafName(path))),
  ].join(", ");
  return {
    allowed: false,
    secretFields: keptSecrets,
    destinationFields: changedDestinations,
    message:
      `Re-enter ${secrets} when changing ${destinations}. A stored secret is ` +
      `only kept across a destination change for callers with the global ` +
      `manage permission for automations or the "${SECRET_USE_ACCESS_RULE_ID}" ` +
      `permission.`,
  };
}

/** Throwing wrapper used by the router: FORBIDDEN naming the field paths. */
export function assertAutomationDestinationSecretsAllowed(
  input: Parameters<typeof resolveAutomationDestinationSecretAccess>[0],
): void {
  const verdict = resolveAutomationDestinationSecretAccess(input);
  if (!verdict.allowed) {
    throw new ORPCError("FORBIDDEN", {
      message: verdict.message,
      data: {
        secretFields: verdict.secretFields,
        destinationFields: verdict.destinationFields,
      },
    });
  }
}

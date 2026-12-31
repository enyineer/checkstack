import { ORPCError } from "@orpc/server";
import { mergeConfigSecrets, type AuthUser } from "@checkstack/backend-api";
import type { AutomationDefinition } from "@checkstack/automation-common";
import {
  authorizeStoredSecretUse,
  type StoredSecretAuthorization,
} from "@checkstack/secrets-common";
import {
  collectProviderActions,
  createStepPairing,
  type GetActionSchema,
} from "./action-config-secrets";
import { hasGlobalAutomationManage } from "./write-access";

/**
 * Write-time and test-time guard against sending a STORED step secret
 * somewhere new (the automation side of the shared rule in
 * `@checkstack/secrets-common`).
 *
 * A secret is authorized per USE, not per name: the same step, the same field,
 * the same destination and the same text that can read it. Adding the reference
 * to another step, changing the address it goes to, or changing the script that
 * reads it from `secretEnv` is a new use. That needs the global automation
 * manage rule, `secrets.secret-reference.operate` (or `*`), or a trusted
 * service (GitOps apply, S2S). Otherwise the secret has to be typed again.
 *
 * The check is per step: a step's secrets are only ever read by that step.
 *
 * Handler-enforced; pinned by `destination-secret-access.test.ts` and surfaced
 * via `accessNote` on `updateAutomation` and `testStep`.
 */
interface StepConfig {
  action: string;
  config: Record<string, unknown>;
}

/**
 * PURE: may the caller save or test this ONE step?
 *
 * Allowed when the step uses its secrets just as some stored step of the same
 * action does, so renaming, moving or copying a step is no new use. A blank
 * secret field keeps the secret of `partner` (the stored step a save merges
 * this one with), so it is filled in from there before anything is compared.
 */
export function resolveStepSecretAccess({
  user,
  path,
  step,
  stored,
  partner,
  getActionSchema,
}: {
  user: AuthUser | undefined;
  /** Prefix of the reported field paths. */
  path: string;
  step: StepConfig;
  stored: AutomationDefinition;
  partner?: StepConfig;
  getActionSchema: GetActionSchema;
}): StoredSecretAuthorization {
  const schema = getActionSchema(step.action);
  if (!schema) return { allowed: true };
  const incoming = mergeConfigSecrets({
    schema,
    incoming: step.config,
    stored: partner?.config,
  });
  const sameAction = collectProviderActions(stored.actions)
    .map(({ node }) => node)
    .filter((node) => node.action === step.action);
  // The partner first (it words the refusal), and nothing last: a step that
  // uses no stored secret passes without any counterpart.
  const verdicts = [partner, ...sameAction, undefined].map((candidate) =>
    authorizeStoredSecretUse({
      principal: user,
      holdsGlobalManage: hasGlobalAutomationManage(user),
      scopes: [{ path, schema, stored: candidate?.config, incoming }],
    }),
  );
  if (verdicts.some((verdict) => verdict.allowed)) return { allowed: true };
  return verdicts[partner || sameAction.length === 0 ? 0 : 1] ?? { allowed: true };
}

/** PURE decision for an automation update: every step, all fields at once. */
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
}): StoredSecretAuthorization {
  const partnerOf = createStepPairing(stored);
  const refused = collectProviderActions(incoming.actions)
    .map((located) =>
      resolveStepSecretAccess({
        user,
        path: `${located.path}.config`,
        step: located.node,
        stored,
        partner: partnerOf(located),
        getActionSchema,
      }),
    )
    .filter((verdict) => !verdict.allowed);
  const [first] = refused;
  if (!first) return { allowed: true };
  return {
    ...first,
    secretFields: refused.flatMap((verdict) => verdict.secretFields),
    destinationFields: refused.flatMap((verdict) => verdict.destinationFields),
  };
}

/** Throws FORBIDDEN naming the field paths of a refused verdict. */
export function assertStoredSecretUseAllowed(
  verdict: StoredSecretAuthorization,
): void {
  if (verdict.allowed) return;
  throw new ORPCError("FORBIDDEN", {
    message: verdict.message,
    data: {
      secretFields: verdict.secretFields,
      destinationFields: verdict.destinationFields,
    },
  });
}

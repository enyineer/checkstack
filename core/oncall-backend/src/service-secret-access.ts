import {
  filterIdsByReadScope,
  isRuleGranted,
  type ReadScope,
} from "@checkstack/common";
import { oncallAccess } from "@checkstack/oncall-common";
import { SECRET_USE_ACCESS_RULE_ID } from "@checkstack/secrets-common";
import type { AttachCaller } from "./attach-access";

/**
 * Who may name a secret as the alert hand-off service key of an attachment.
 *
 * The key is sent to the schedule's external provider, so naming a secret is
 * USING it: the same platform rule as `${{ secrets.NAME }}` references applies
 * (`authorizeSecretReferences`): a trusted service, a holder of the GLOBAL
 * manage rule of the resource being saved (schedules), or a holder of
 * `secrets.secret-reference.operate`. A team grant on a schedule or system is
 * NOT enough, otherwise a team manager could send any platform secret to an
 * external API. On top of that the secret must be one the caller may READ
 * (their secrets read scope), and it must exist.
 *
 * Only a CHANGED secret is checked: an attachment that keeps its stored secret
 * keeps saving for whoever may manage it. Clearing the secret is always fine.
 * Pure; pinned per principal kind by `service-secret-access.test.ts`.
 */
export type ServiceSecretVerdict =
  | { allowed: true }
  | { allowed: false; reason: "forbidden" | "unreadable" | "unknown-secret" };

export function decideServiceSecret({
  caller,
  secretName,
  previousSecretName,
  secretReadScope,
  secretExists,
}: {
  caller: AttachCaller;
  secretName: string | null;
  previousSecretName: string | null;
  secretReadScope: ReadScope;
  secretExists: boolean;
}): ServiceSecretVerdict {
  if (secretName === null) return { allowed: true };
  if (secretName === previousSecretName) return { allowed: true };
  if (caller.kind === "other") return { allowed: false, reason: "forbidden" };
  if (caller.kind === "user") {
    const mayUse =
      isRuleGranted({
        granted: caller.accessRules,
        rule: SECRET_USE_ACCESS_RULE_ID,
      }) ||
      isRuleGranted({
        granted: caller.accessRules,
        rule: oncallAccess.schedule.manage.qualifiedId,
      });
    if (!mayUse) return { allowed: false, reason: "forbidden" };
    if (
      filterIdsByReadScope({ scope: secretReadScope, ids: [secretName] })
        .length === 0
    ) {
      return { allowed: false, reason: "unreadable" };
    }
  }
  if (!secretExists) return { allowed: false, reason: "unknown-secret" };
  return { allowed: true };
}

/** The user-facing message of a refused verdict. */
export function serviceSecretDenial({
  reason,
}: {
  reason: "forbidden" | "unreadable" | "unknown-secret";
}): string {
  switch (reason) {
    case "forbidden": {
      return (
        "You are not allowed to use a secret as the alert service key. It " +
        `needs the global schedule manage permission or "${SECRET_USE_ACCESS_RULE_ID}".`
      );
    }
    case "unreadable": {
      return "You cannot use that secret: it is not one you may read.";
    }
    case "unknown-secret": {
      return "The secret does not exist.";
    }
  }
}

/**
 * Of `names`, the secrets the caller may name as a service key (the verdict of
 * {@link decideServiceSecret} for each). Used by the editor's picker, so it
 * offers exactly what a save would accept.
 */
export function usableServiceSecrets({
  caller,
  names,
  secretReadScope,
}: {
  caller: AttachCaller;
  names: readonly string[];
  secretReadScope: ReadScope;
}): string[] {
  return names.filter(
    (name) =>
      decideServiceSecret({
        caller,
        secretName: name,
        previousSecretName: null,
        secretReadScope,
        secretExists: true,
      }).allowed,
  );
}

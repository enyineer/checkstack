import {
  filterIdsByReadScope,
  isRuleGranted,
  type ReadScope,
} from "@checkstack/common";
import { SECRET_USE_ACCESS_RULE_ID } from "@checkstack/secrets-common";
import {
  OUTBOUND_PROXY_MANAGE_RULE_ID,
  type MirrorRule,
} from "@checkstack/outbound-proxy-common";

/**
 * Who may name a secret as the credentials of a mirror rule.
 *
 * The secret's value is sent to the mirror host, so naming it is USING it: the
 * same platform rule as `${{ secrets.NAME }}` references applies. A trusted
 * service, a holder of the GLOBAL outbound-network manage rule, or a holder of
 * `secrets.secret-reference.operate` may; on top of that the secret must be
 * one the caller may READ (their secrets read scope) and it must exist.
 *
 * Only a CHANGED secret name is checked: a rule that keeps its stored secret
 * keeps saving. Clearing the secret is always fine. Pure; pinned per principal
 * kind by `mirror-secret-access.test.ts`.
 */
export type MirrorCaller =
  | { kind: "service" }
  | { kind: "user"; accessRules: readonly string[] }
  | { kind: "other" };

export type MirrorSecretVerdict =
  | { allowed: true }
  | {
      allowed: false;
      reason: "forbidden" | "unreadable" | "unknown-secret";
      secretName: string;
    };

/** Map an RPC context user onto a {@link MirrorCaller}. */
export function mirrorCallerOf(
  user:
    | { type: "service" }
    | { type: "user"; accessRules?: readonly string[] }
    | { type: string }
    | undefined,
): MirrorCaller {
  if (!user) return { kind: "other" };
  if (user.type === "service") return { kind: "service" };
  if (user.type === "user") {
    const rules = "accessRules" in user ? user.accessRules : undefined;
    return { kind: "user", accessRules: rules ?? [] };
  }
  return { kind: "other" };
}

/** The secret names a rule list names that the stored list did not. */
export function addedSecretNames({
  previous,
  next,
}: {
  previous: ReadonlyArray<Pick<MirrorRule, "id" | "credentialsSecretName">>;
  next: ReadonlyArray<Pick<MirrorRule, "id" | "credentialsSecretName">>;
}): string[] {
  const before = new Map(
    previous.map((rule) => [rule.id, rule.credentialsSecretName]),
  );
  const added = new Set<string>();
  for (const rule of next) {
    const name = rule.credentialsSecretName;
    if (name !== undefined && before.get(rule.id) !== name) added.add(name);
  }
  return [...added];
}

export function decideMirrorSecrets({
  caller,
  previous,
  next,
  secretReadScope,
  existingSecretNames,
}: {
  caller: MirrorCaller;
  previous: ReadonlyArray<Pick<MirrorRule, "id" | "credentialsSecretName">>;
  next: ReadonlyArray<Pick<MirrorRule, "id" | "credentialsSecretName">>;
  secretReadScope: ReadScope;
  existingSecretNames: readonly string[];
}): MirrorSecretVerdict {
  for (const secretName of addedSecretNames({ previous, next })) {
    if (caller.kind === "other")
      return { allowed: false, reason: "forbidden", secretName };
    if (caller.kind === "user") {
      const mayUse =
        isRuleGranted({
          granted: caller.accessRules,
          rule: SECRET_USE_ACCESS_RULE_ID,
        }) ||
        isRuleGranted({
          granted: caller.accessRules,
          rule: OUTBOUND_PROXY_MANAGE_RULE_ID,
        });
      if (!mayUse) return { allowed: false, reason: "forbidden", secretName };
      if (
        filterIdsByReadScope({ scope: secretReadScope, ids: [secretName] })
          .length === 0
      ) {
        return { allowed: false, reason: "unreadable", secretName };
      }
    }
    if (!existingSecretNames.includes(secretName)) {
      return { allowed: false, reason: "unknown-secret", secretName };
    }
  }
  return { allowed: true };
}

/** The user-facing message of a refused verdict. */
export function mirrorSecretDenial({
  verdict,
}: {
  verdict: Extract<MirrorSecretVerdict, { allowed: false }>;
}): string {
  switch (verdict.reason) {
    case "forbidden": {
      return `You are not allowed to use a secret as mirror credentials. It needs the outbound network manage permission or "${SECRET_USE_ACCESS_RULE_ID}".`;
    }
    case "unreadable": {
      return `You cannot use the secret "${verdict.secretName}": it is not one you may read.`;
    }
    case "unknown-secret": {
      return `The secret "${verdict.secretName}" does not exist. Create it under Settings > Secrets first.`;
    }
  }
}

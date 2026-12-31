import { countLabel } from "@checkstack/common";

import type { IdentityAuditAction } from "@checkstack/auth-common";
import type { ConfirmActionOptions } from "@checkstack/ui";

/** Selected requests an admin can still decide (pending and not expired). */
export function decidableRequestIds({
  requests,
  selectedIds,
}: {
  requests: readonly { id: string; status: string; expired: boolean }[];
  selectedIds: ReadonlySet<string>;
}): string[] {
  return requests
    .filter((r) => selectedIds.has(r.id) && r.status === "pending" && !r.expired)
    .map((r) => r.id);
}

/** The question before an outside account is linked to a person here. */
export function linkAccountsQuestion({ count }: { count: number }): ConfirmActionOptions {
  return {
    action: "link",
    type: "accounts",
    name: count === 1 ? "these accounts" : `the accounts of ${countLabel({ count, singular: "request" })}`,
    effect:
      count === 1
        ? "Whoever owns the outside account can then sign in as this person. Only do this when you know it is theirs: a matching email is not proof."
        : "Whoever owns the outside accounts can then sign in as these people. Only do this when you know the accounts are theirs: a matching email is not proof.",
  };
}

/**
 * One line of the account history: "Alex Rivera confirmed the email of Omar
 * Said". Pure, so every kind of event is a full sentence.
 */
export function accountHistorySentence({
  action,
  actorName,
  targetName,
}: {
  action: IdentityAuditAction;
  actorName: string | undefined;
  targetName: string | undefined;
}): string {
  const actor = actorName ?? "Somebody";
  const target = targetName ?? "a deleted user";
  const sentences: Record<IdentityAuditAction, string> = {
    "email-marked-verified": `${actor} confirmed the email of ${target}`,
    "link-request-approved": `${actor} linked an outside account to ${target}`,
    "link-request-denied": `${actor} refused to link an outside account to ${target}`,
    "link-request-approved-by-owner": `${target} linked an outside account with a code`,
    "link-request-reported-not-me": `${target} reported a link request as not theirs`,
    "sign-in-method-connected": `${target} connected a sign-in method`,
    "linked-invited-user": `${target} signed in for the first time`,
    "password-login-re-enabled": `${actor} turned signing in with a password back on in an emergency`,
    "admin-set-password-removed": `${target} took over the account, so the password set by an administrator no longer works`,
    "password-added": `${target} added a password to their account`,
    "email-deduplicated": `Checkstack renamed a duplicate email address of ${target}`,
    "user-disabled": `${actor} disabled ${target}`,
    "user-enabled": `${actor} enabled ${target}`,
    "user-access-revoked": `${actor} revoked access of ${target}`,
    "channel-identity-vouched": `${actor} confirmed a chat account of ${target}`,
    "channel-identity-disconnected": `${actor} disconnected a chat account of ${target}`,
    "team-sync-applied": `${actor} updated the teams from the company directory`,
  };
  return sentences[action];
}

/** One line summarizing a decide call's per-request results. */
export function decisionToastText({
  results,
}: {
  results: readonly { outcome: string }[];
}): string {
  const count = (outcome: string) =>
    results.filter((r) => r.outcome === outcome).length;
  const parts: string[] = [];
  const approved = count("approved");
  const denied = count("denied");
  if (approved > 0) parts.push(`${approved} approved`);
  if (denied > 0) parts.push(`${denied} denied`);
  const skipped = results.length - approved - denied;
  if (skipped > 0) {
    parts.push(
      `${skipped} skipped (expired, already decided, already connected elsewhere or the user has more access than you)`,
    );
  }
  return parts.length > 0 ? `${parts.join(", ")}.` : "Nothing to decide.";
}

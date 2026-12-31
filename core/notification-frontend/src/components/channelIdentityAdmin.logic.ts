/**
 * Pure helpers behind the admin Identity block of a personal channel: the
 * sign-in status sentence, the coverage line, and the discovery form draft.
 */
import { requiredMessage } from "@checkstack/common";
import type {
  ChannelIdentityAdmin,
  IdentityDiscovery,
} from "@checkstack/notification-common";

/** The Test sign-in result in plain words. */
export function loginStatusText({
  login,
  channel,
}: {
  login: ChannelIdentityAdmin["login"];
  channel: string;
}): { tone: "success" | "warning" | "neutral"; text: string } {
  switch (login.status) {
    case "available": {
      return { tone: "success", text: `Sign in with ${channel} is available.` };
    }
    case "unavailable": {
      return {
        tone: "warning",
        text: `Sign in with ${channel} is not available on this server${login.reason ? ` (${login.reason})` : ""}. People confirm with a code from their ${channel} inbox instead.`,
      };
    }
    case "not-configured": {
      return {
        tone: "neutral",
        text: `Sign in with ${channel} is off: no sign-in client is configured. People confirm with a code instead.`,
      };
    }
    default: {
      const probe =
        login.probe === "no-oauth-server"
          ? ` The ${channel} OAuth server looks switched off.`
          : login.probe === "unreachable"
            ? ` ${channel} could not be reached.`
            : "";
      return {
        tone: "neutral",
        text: `Not tested yet. Press Test sign-in; until it passes, people confirm with a code.${probe}`,
      };
    }
  }
}

/** "312 connected, 25 waiting to confirm, 3 not found". */
export function coverageText({ coverage }: { coverage: ChannelIdentityAdmin["coverage"] }): string {
  const parts = [
    `${coverage.active} connected`,
    `${coverage.suggested} waiting to confirm`,
    ...(coverage.paused > 0 ? [`${coverage.paused} paused`] : []),
    `${coverage.notFound} not found`,
  ];
  return parts.join(", ");
}

/** The discovery form: the match field split into a known field or an annotation. */
export interface DiscoveryDraft {
  mode: IdentityDiscovery["mode"];
  /** A known field path, or `custom`. */
  field: string;
  customKey: string;
  providerId: string;
  vouch: boolean;
}

export const CUSTOM_FIELD = "custom";

export function draftFromDiscovery({
  discovery,
  admin,
}: {
  discovery: IdentityDiscovery;
  admin: Pick<ChannelIdentityAdmin, "directoryFields" | "emailField" | "customField">;
}): DiscoveryDraft {
  const field = discovery.directoryField ?? admin.emailField ?? admin.directoryFields[0]?.path ?? "";
  const known = admin.directoryFields.some((f) => f.path === field);
  const prefix = admin.customField?.prefix;
  return {
    mode: discovery.mode,
    field: known || !prefix ? field : CUSTOM_FIELD,
    customKey: !known && prefix && field.startsWith(prefix) ? field.slice(prefix.length) : "",
    providerId: discovery.providerId ?? "",
    vouch: discovery.vouch,
  };
}

/** The discovery settings to save, or the reason the draft cannot be saved. */
export function discoveryFromDraft({
  draft,
  admin,
}: {
  draft: DiscoveryDraft;
  admin: Pick<ChannelIdentityAdmin, "customField">;
}): { ok: true; discovery: IdentityDiscovery } | { ok: false; error: string } {
  if (draft.mode === "off") return { ok: true, discovery: { mode: "off", vouch: false } };
  let directoryField = draft.field;
  if (draft.field === CUSTOM_FIELD) {
    const key = draft.customKey.trim();
    if (!admin.customField || key.length === 0) {
      return { ok: false, error: requiredMessage({ field: "the annotation to match on" }) };
    }
    directoryField = `${admin.customField.prefix}${key}`;
  }
  if (draft.mode === "account" && draft.providerId.trim().length === 0) {
    return { ok: false, error: "Enter the sign-in provider whose account id is matched (for example ldap)." };
  }
  return {
    ok: true,
    discovery: {
      mode: draft.mode,
      directoryField,
      ...(draft.mode === "account" ? { providerId: draft.providerId.trim() } : {}),
      vouch: draft.mode === "account" && draft.vouch,
    },
  };
}

/**
 * Whether saving the draft would change the stored matching. Fields the chosen
 * mode does not use are not saved, so they do not count; a draft that cannot be
 * saved yet does.
 */
export function discoveryDraftDirty({
  draft,
  stored,
  admin,
}: {
  draft: DiscoveryDraft;
  stored: DiscoveryDraft;
  admin: Pick<ChannelIdentityAdmin, "customField">;
}): boolean {
  if (JSON.stringify(draft) === JSON.stringify(stored)) return false;
  const next = discoveryFromDraft({ draft, admin });
  const before = discoveryFromDraft({ draft: stored, admin });
  return !next.ok || !before.ok || JSON.stringify(next.discovery) !== JSON.stringify(before.discovery);
}

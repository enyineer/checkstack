/**
 * Pure helpers behind the personal-channel identity panels (your channels,
 * and the admin Identity block). Kept out of the components so every state and
 * message is unit-tested.
 */
import type {
  ConfirmIdentityCodeResult,
  IdentitySource,
  MyChannelIdentity,
  StartIdentityCodeResult,
} from "@checkstack/notification-common";

/** What the person sees for one personal channel. */
export type IdentityView =
  | "connected"
  | "paused"
  | "suggested"
  | "snoozed"
  | "connect";

export function identityView({
  identity,
  now = new Date(),
}: {
  identity: Pick<MyChannelIdentity, "status" | "snoozedUntil">;
  now?: Date;
}): IdentityView {
  switch (identity.status) {
    case "active": {
      return "connected";
    }
    case "paused": {
      return "paused";
    }
    case "suggested": {
      return identity.snoozedUntil && identity.snoozedUntil > now ? "snoozed" : "suggested";
    }
    default: {
      return "connect";
    }
  }
}

/** How an active identity was proven, as a short phrase. */
export function sourceLabel({
  source,
  channel,
}: {
  source: IdentitySource | undefined;
  channel: string;
}): string {
  switch (source) {
    case "login": {
      return `signed in with ${channel}`;
    }
    case "code": {
      return `confirmed with a code`;
    }
    case "vouched": {
      return "matched by your administrator";
    }
    case "legacy": {
      return "kept from your previous settings";
    }
    case "legacy-guess": {
      return `found in ${channel} with your email`;
    }
    default: {
      return "connected";
    }
  }
}

/**
 * The "Email not verified" notice for channels that use the account email
 * (directly, or to find the person in a directory). `undefined` when the email
 * is fine.
 */
export function emailNotice({
  emailVerified,
  emailIsPlaceholder,
}: {
  emailVerified: boolean;
  emailIsPlaceholder: boolean;
}): string | undefined {
  if (emailIsPlaceholder) {
    return "Your account has no real email address (your directory did not provide one), so Checkstack cannot find you by email. Enter your address below, or ask an admin.";
  }
  if (!emailVerified) {
    return "Email not verified: sign in once with your company login, or ask an admin.";
  }
  return undefined;
}

/** The next step after asking for a code. */
export type CodeStep =
  | { kind: "enter-code"; challengeId: string; sentTo: string }
  | { kind: "error"; message: string };

export function afterStartCode({
  result,
  channel,
}: {
  result: StartIdentityCodeResult;
  channel: string;
}): CodeStep {
  switch (result.status) {
    case "sent": {
      return { kind: "enter-code", challengeId: result.challengeId, sentTo: result.sentTo };
    }
    case "rate-limited": {
      const minutes = Math.max(1, Math.ceil(result.retryAfterMs / 60_000));
      return {
        kind: "error",
        message: `Too many codes were requested. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      };
    }
    case "not-found":
    case "invalid-input":
    case "taken":
    case "send-failed": {
      return { kind: "error", message: result.message || `${channel} could not send a code.` };
    }
  }
}

/** The outcome of typing the code back. */
export type ConfirmOutcome =
  | { kind: "connected"; message: string }
  | { kind: "retry"; message: string }
  | { kind: "restart"; message: string };

export function afterConfirmCode({
  result,
}: {
  result: ConfirmIdentityCodeResult;
}): ConfirmOutcome {
  switch (result.status) {
    case "connected": {
      return { kind: "connected", message: `Connected as ${result.address}.` };
    }
    case "wrong-code": {
      return {
        kind: "retry",
        message: `That code is not right. ${result.attemptsLeft} attempt${result.attemptsLeft === 1 ? "" : "s"} left.`,
      };
    }
    case "expired": {
      return { kind: "restart", message: "The code expired. Send a new one." };
    }
    case "locked": {
      return { kind: "restart", message: "Too many wrong codes. Send a new one." };
    }
    case "taken": {
      return {
        kind: "restart",
        message: "This address is already connected to another Checkstack account. Ask an administrator if it is yours.",
      };
    }
    case "other-user":
    case "not-found": {
      return { kind: "restart", message: "This code is not valid anymore. Send a new one." };
    }
  }
}

/**
 * What a redirect back brought in the URL: `?identity...` after a sign-in,
 * `?error=` when connecting an account failed.
 */
export type IdentityReturn =
  | { kind: "connected"; strategyId: string; address?: string }
  | { kind: "test-passed"; address?: string }
  | { kind: "error"; message: string };

const RETURN_PARAMS = ["identityConnected", "identityAddress", "identityError", "identityTest", "error"];

export function readIdentityReturn({ search }: { search: string }): IdentityReturn | undefined {
  const params = new URLSearchParams(search);
  const address = params.get("identityAddress") ?? undefined;
  const error = params.get("identityError") ?? params.get("error");
  if (error) return { kind: "error", message: error };
  if (params.get("identityTest") === "passed") return { kind: "test-passed", ...(address ? { address } : {}) };
  const connected = params.get("identityConnected");
  if (connected) return { kind: "connected", strategyId: connected, ...(address ? { address } : {}) };
  return undefined;
}

/** The search string without the sign-in return parameters. */
export function stripIdentityReturn({ search }: { search: string }): string {
  const params = new URLSearchParams(search);
  for (const key of RETURN_PARAMS) params.delete(key);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

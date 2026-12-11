import type {
  ConfirmLinkCodeResult,
  LinkCodeChannel,
  PendingLink,
  SendLinkCodeResult,
} from "@checkstack/auth-common";
import type { AuthErrorChrome, AuthErrorView } from "./sign-in-methods.logic";

/**
 * What the "Waiting for approval" page shows for the pending sign-in of this
 * browser. Pure, so every branch is pinned by `link-by-code.logic.test.ts`.
 */
export type LinkCodePanelView =
  /** This browser has no pending sign-in (no cookie, decided, expired). */
  | { kind: "none" }
  /** No confirmed channel: only an administrator can approve. */
  | { kind: "admin-only"; providerName: string; assertedIdentity: string }
  | {
      kind: "offer";
      providerName: string;
      assertedIdentity: string;
      channels: LinkCodeChannel[];
      /** A code is open: show the code field. */
      codeSentTo: LinkCodeChannel | undefined;
    };

export function linkCodePanelView({
  pending,
}: {
  pending: PendingLink | undefined;
}): LinkCodePanelView {
  if (!pending || pending.status === "none") return { kind: "none" };
  const { providerName, assertedIdentity, channels, codeSent } = pending;
  if (channels.length === 0) {
    return { kind: "admin-only", providerName, assertedIdentity };
  }
  return {
    kind: "offer",
    providerName,
    assertedIdentity,
    channels,
    codeSentTo: codeSent
      ? channels.find((c) => c.id === codeSent.channelId)
      : undefined,
  };
}

/** How often the waiting page re-reads its pending sign-in. */
export const PENDING_LINK_POLL_MS = 5000;

/**
 * Poll the pending sign-in only while it is still waiting, so the page learns
 * about a denial (or the end of the flow) without a reload. Stops once the
 * request is decided, expired or absent.
 */
export function pendingLinkPollInterval({
  pending,
}: {
  pending: PendingLink | undefined;
}): number | false {
  return pending?.status === "pending" ? PENDING_LINK_POLL_MS : false;
}

/**
 * The auth error page for a waiting sign-in, after its live status is known.
 * A denied request ("This wasn't me" or an administrator) replaces "Waiting
 * for approval" with a declined state whose only way forward is to start
 * again from the sign-in page; everything else keeps the waiting view.
 */
export function linkWaitingPage({
  view,
  chrome,
  pending,
}: {
  view: AuthErrorView;
  chrome: AuthErrorChrome;
  pending: PendingLink | undefined;
}): { view: AuthErrorView; chrome: AuthErrorChrome } {
  if (!view.linkPending) return { view, chrome };
  if (pending?.status === "none" && pending.denied === true) {
    return {
      view: {
        title: "This request was declined",
        message:
          "The owner of the existing account or an administrator blocked this sign-in, so it was not connected. If that was a mistake, start again from the sign-in page.",
        suggestConnect: false,
        linkPending: false,
      },
      chrome: {
        heading: "Sign-in declined",
        description: "This sign-in was not connected to the existing account",
        alertVariant: "error",
      },
    };
  }
  return { view, chrome };
}

/** Text for a code that could not be sent. */
export function sendLinkCodeErrorText({
  result,
}: {
  result: Extract<SendLinkCodeResult, { ok: false }>;
}): string {
  switch (result.reason) {
    case "no-pending-link": {
      return "This sign-in is no longer waiting. Start it again from the sign-in page.";
    }
    case "unknown-channel": {
      return "That channel is no longer available. Pick another one.";
    }
    case "rate-limited": {
      const minutes = Math.max(1, Math.ceil((result.retryAfterMs ?? 0) / 60_000));
      return `Too many codes were requested. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
    }
    case "delivery-failed": {
      return "The code could not be delivered. Try another channel or ask an administrator to approve.";
    }
  }
}

/** Text for a code that was not accepted. */
export function confirmLinkCodeErrorText({
  result,
}: {
  result: Extract<ConfirmLinkCodeResult, { ok: false }>;
}): string {
  switch (result.reason) {
    case "wrong": {
      const left = result.attemptsLeft ?? 0;
      return `That code is not correct. ${left} attempt${left === 1 ? "" : "s"} left.`;
    }
    case "expired": {
      return "The code expired. Send a new one.";
    }
    case "locked": {
      return "Too many wrong codes. Send a new one.";
    }
    case "no-code": {
      return "No code is open for this sign-in. Send a new one.";
    }
    case "no-pending-link": {
      return "This sign-in is no longer waiting. Start it again from the sign-in page.";
    }
    case "identity-owned-by-other-user": {
      return "This sign-in is already connected to a different Checkstack account.";
    }
  }
}

/** Result text of "This wasn't me". */
export function notMeOutcomeText({
  outcome,
}: {
  outcome: "denied" | "already-denied" | "not-pending";
}): string {
  switch (outcome) {
    case "denied": {
      return "Blocked. The sign-in cannot connect to your account, any code that was sent no longer works, and your administrators can see the report.";
    }
    case "already-denied": {
      return "This request was already denied.";
    }
    case "not-pending": {
      return "This request was already approved. If that was not you, disconnect the sign-in method under Settings > Profile > Sign-in methods and tell an administrator.";
    }
  }
}

/** Keep only the digits a person typed (spaces and dashes are fine). */
export function normalizeTypedCode({ value }: { value: string }): string {
  return value.replaceAll(/\D/g, "").slice(0, 6);
}

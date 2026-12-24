import {
  type AuthClientFlow,
  ACCOUNT_NOT_LINKED_CODE,
  BOOTSTRAP_CONNECT_REFUSED_CODE,
  BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
  isPlaceholderEmail,
  IDENTITY_OWNED_BY_OTHER_USER_MESSAGE,
  LINK_INTENT_PARAM,
  LINK_REQUEST_PENDING_CODE,
  LINK_REQUEST_PENDING_MESSAGE,
  REGISTRATION_CLOSED_CODE,
  SIGN_IN_MESSAGE_CODE,
  pluginMetadata as authPluginMetadata,
} from "@checkstack/auth-common";
import { SIGN_IN_FAILED } from "./auth-failure.logic";

/** The client flow of an enabled strategy, as `getEnabledStrategies` serves it. */
export type ClientFlow = AuthClientFlow;

/** How the Sign-in methods card connects a strategy. */
export type ConnectPlan =
  | { kind: "oauth" }
  | { kind: "redirect"; target: string }
  | {
      kind: "form";
      target: string;
      fields: Extract<ClientFlow, { type: "form" }>["fields"];
    }
  | { kind: "unsupported" };

/**
 * Pick the connect mechanism for a strategy. OAuth providers use better-auth's
 * `linkSocial`; redirect (SAML) and form (LDAP) strategies carry a link intent
 * minted by `auth.createLinkIntent`.
 */
export function planConnect({
  clientFlow,
  supportsConnect,
}: {
  clientFlow: ClientFlow | undefined;
  supportsConnect: boolean;
}): ConnectPlan {
  if (!supportsConnect || !clientFlow) return { kind: "unsupported" };
  if (clientFlow.type === "oauth") return { kind: "oauth" };
  if (clientFlow.type === "redirect") {
    return { kind: "redirect", target: clientFlow.target };
  }
  if (clientFlow.type === "form") {
    return { kind: "form", target: clientFlow.target, fields: clientFlow.fields };
  }
  return { kind: "unsupported" };
}

/** The redirect target with the link intent appended as a query parameter. */
export function connectRedirectUrl({
  target,
  token,
  origin,
}: {
  target: string;
  token: string;
  origin: string;
}): string {
  const url = new URL(target, origin);
  url.searchParams.set(LINK_INTENT_PARAM, token);
  // Keep same-origin targets relative so the browser stays on this host.
  return url.origin === origin
    ? `${url.pathname}${url.search}${url.hash}`
    : url.toString();
}

export type EmailVerificationState = "verified" | "unverified" | "placeholder";

export function emailVerificationState({
  emailVerified,
  emailIsPlaceholder,
}: {
  emailVerified: boolean;
  emailIsPlaceholder: boolean;
}): EmailVerificationState {
  if (emailIsPlaceholder) return "placeholder";
  return emailVerified ? "verified" : "unverified";
}

export interface AuthErrorView {
  title: string;
  message: string;
  /** Show "sign in with your existing method, then connect" guidance. */
  suggestConnect: boolean;
  /**
   * A link request is waiting: the page offers "Send me a code" so the owner
   * of the existing account can approve it (when this browser holds the flow).
   */
  linkPending: boolean;
}

/**
 * The card around an auth error view. A pending link request is not an error:
 * the sign-in worked and waits for approval, so the page must not read
 * "Authentication error" with a red alert (it tells people something broke
 * and hides the "Send me a code" path below it).
 */
export interface AuthErrorChrome {
  heading: string;
  /** Only when it adds something the alert below does not already say. */
  description?: string;
  alertTone: "danger" | "info";
}

export function authErrorChrome({
  view,
}: {
  view: Pick<AuthErrorView, "linkPending">;
}): AuthErrorChrome {
  if (view.linkPending) {
    return {
      heading: "Almost there",
      alertTone: "info",
    };
  }
  return {
    heading: "Sign-in failed",
    alertTone: "danger",
  };
}

/**
 * After a form strategy (LDAP) connected: the connect is a plain `fetch` to
 * the strategy's endpoint, not an oRPC mutation, so nothing invalidated the
 * auth queries. Refresh ALL of them, not only the method list: a connect also
 * verifies the email when the provider asserts the stored address, and the
 * profile's "Not verified" badge reads it from `getCurrentUserProfile`.
 */
export async function refreshAfterFormConnect({
  refreshPlugin,
}: {
  /** `usePluginQueryInvalidation()`. */
  refreshPlugin: (plugin: { pluginId: string }) => Promise<void>;
}): Promise<void> {
  await refreshPlugin(authPluginMetadata);
}

const refused = ({ message }: { message: string }): AuthErrorView => ({
  title: "Sign-in failed",
  message,
  suggestConnect: false,
  linkPending: false,
});

const LINK_PENDING: AuthErrorView = {
  title: "Waiting for approval",
  message:
    "An account with this email address already exists. Checkstack does not connect accounts by email, so the owner of that account or an administrator has to approve this sign-in.",
  suggestConnect: true,
  linkPending: true,
};

const REGISTRATION_CLOSED = refused({
  message: "Only an administrator can create accounts here. Ask one if you need access.",
});

const SIGN_IN_CANCELED = refused({
  message: "The sign-in was canceled. Try again if you want to sign in.",
});

/** Every code of `?error=` that has words of its own. */
const VIEW_BY_CODE: ReadonlyMap<string, AuthErrorView> = new Map([
  [LINK_REQUEST_PENDING_CODE, LINK_PENDING],
  [
    ACCOUNT_NOT_LINKED_CODE,
    {
      title: "Account not connected",
      message:
        "An account with this email address already exists, but this sign-in is not connected to it.",
      suggestConnect: true,
      linkPending: false,
    },
  ],
  [
    // A Connect from an account still on its administrator-set password: the
    // sign-in method itself works, but the link must not attach an identity
    // that would survive the real person's takeover. Not a pending request and
    // not "connect from settings" (that loops straight back here).
    BOOTSTRAP_CONNECT_REFUSED_CODE,
    {
      title: "Connect not allowed yet",
      message: BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
      suggestConnect: false,
      linkPending: false,
    },
  ],
  [REGISTRATION_CLOSED_CODE, REGISTRATION_CLOSED],
]);

/**
 * What the sign-in error page says. `error` is the `?error=` of the address:
 * anybody can write it into a link, so it only ever picks one of our own texts
 * and is never shown. `message` is the sentence of a sign-in method, taken from
 * the cookie its redirect set (`sign-in-message.ts`).
 */
export function describeAuthError({
  error,
  message,
}: {
  error: string | undefined;
  message?: string | undefined;
}): AuthErrorView {
  const code = error?.toLowerCase() ?? "";
  const known = VIEW_BY_CODE.get(code);
  if (known) return known;
  // Providers write it in different ways ("access_denied", "user_denied").
  if (/(?:access|user)_denied/.test(code)) return SIGN_IN_CANCELED;
  if (error !== SIGN_IN_MESSAGE_CODE || !message) {
    return refused({ message: SIGN_IN_FAILED });
  }
  if (message === LINK_REQUEST_PENDING_MESSAGE) return LINK_PENDING;
  if (message === IDENTITY_OWNED_BY_OTHER_USER_MESSAGE) {
    return { ...refused({ message }), title: "Already connected" };
  }
  return refused({ message });
}

/**
 * The selected users an admin can mark verified: not yet verified and not a
 * directory placeholder (placeholders are never verified).
 */
export function verifiableUserIds({
  users,
  selectedIds,
}: {
  users: readonly { id: string; email: string; emailVerified?: boolean }[];
  selectedIds: ReadonlySet<string>;
}): string[] {
  return users
    .filter(
      (u) =>
        selectedIds.has(u.id) &&
        !u.emailVerified &&
        !isPlaceholderEmail({ email: u.email }),
    )
    .map((u) => u.id);
}

import {
  ACCOUNT_NOT_LINKED_CODE,
  BOOTSTRAP_CONNECT_REFUSED_CODE,
  BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
  isPlaceholderEmail,
  IDENTITY_OWNED_BY_OTHER_USER_MESSAGE,
  LINK_INTENT_PARAM,
  LINK_REQUEST_PENDING_CODE,
  LINK_REQUEST_PENDING_MESSAGE,
  pluginMetadata as authPluginMetadata,
} from "@checkstack/auth-common";

/** The client flow of an enabled strategy, as `getEnabledStrategies` serves it. */
export type ClientFlow =
  | { type: "oauth" }
  | { type: "redirect"; target: string }
  | {
      type: "form";
      target: string;
      fields: {
        name: string;
        label: string;
        type: "text" | "password";
        placeholder?: string;
      }[];
    }
  | { type: "credential" };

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
  if (!supportsConnect) return { kind: "unsupported" };
  if (!clientFlow || clientFlow.type === "oauth") return { kind: "oauth" };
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
  description: string;
  alertVariant: "error" | "info";
}

export function authErrorChrome({
  view,
}: {
  view: Pick<AuthErrorView, "linkPending">;
}): AuthErrorChrome {
  if (view.linkPending) {
    return {
      heading: "Almost there",
      description: "Your sign-in worked and is waiting for approval",
      alertVariant: "info",
    };
  }
  return {
    heading: "Authentication error",
    description: "We encountered a problem during sign-in",
    alertVariant: "error",
  };
}

/** The slice of the react-query client {@link refreshAfterFormConnect} needs. */
export interface QueryInvalidator {
  invalidateQueries(filters: { queryKey: readonly unknown[] }): Promise<void>;
}

/**
 * After a form strategy (LDAP) connected: the connect is a plain `fetch` to
 * the strategy's endpoint, not an oRPC mutation, so nothing invalidated the
 * auth queries. Refresh ALL of them, not only the method list: a connect also
 * verifies the email when the provider asserts the stored address, and the
 * profile's "Not verified" badge reads it from `getCurrentUserProfile`.
 */
export async function refreshAfterFormConnect({
  queryClient,
}: {
  queryClient: QueryInvalidator;
}): Promise<void> {
  await queryClient.invalidateQueries({
    queryKey: [[authPluginMetadata.pluginId]],
  });
}

export const CONNECT_HINT_TEXT =
  "Sign in with the method you already use, then connect this one under Settings > Profile > Sign-in methods.";

/**
 * Map the `error` query parameter of the auth error page to what the user
 * sees. better-auth sends codes (`link_request_pending`); strategies that
 * redirect themselves send a message with spaces encoded as underscores.
 */
export function describeAuthError({
  error,
}: {
  error: string | undefined;
}): AuthErrorView {
  const failed = "Sign-in failed";
  if (!error) {
    return {
      title: failed,
      message: "An unexpected error occurred during authentication.",
      suggestConnect: false,
      linkPending: false,
    };
  }
  const code = error.toLowerCase();
  const decoded = error.replaceAll("_", " ");

  if (
    code === LINK_REQUEST_PENDING_CODE ||
    decoded === LINK_REQUEST_PENDING_MESSAGE
  ) {
    return {
      title: "Waiting for approval",
      message:
        "An account with this email address already exists. Checkstack does not connect accounts by email, so the owner of that account or an administrator has to approve this sign-in.",
      suggestConnect: true,
      linkPending: true,
    };
  }
  if (code === ACCOUNT_NOT_LINKED_CODE) {
    return {
      title: "Account not connected",
      message:
        "An account with this email address already exists, but this sign-in is not connected to it.",
      suggestConnect: true,
      linkPending: false,
    };
  }
  if (code === BOOTSTRAP_CONNECT_REFUSED_CODE) {
    // A Connect from an account still on its administrator-set password: the
    // sign-in method itself works, but the link must not attach an identity
    // that would survive the real person's takeover. Not a pending request and
    // not "connect from settings" (that loops straight back here).
    return {
      title: "Connect not allowed yet",
      message: BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
      suggestConnect: false,
      linkPending: false,
    };
  }
  if (decoded === IDENTITY_OWNED_BY_OTHER_USER_MESSAGE) {
    return { title: "Already connected", message: decoded, suggestConnect: false, linkPending: false };
  }
  if (decoded.includes("Registration is currently disabled")) {
    return {
      title: failed,
      message:
        "Registration is currently disabled. Please contact an administrator if you need access.",
      suggestConnect: false,
      linkPending: false,
    };
  }
  if (code.includes("access_denied") || code.includes("user_denied")) {
    return {
      title: failed,
      message:
        "Authorization was cancelled. Please try again if you wish to sign in.",
      suggestConnect: false,
      linkPending: false,
    };
  }
  if (code.includes("unknown")) {
    return {
      title: failed,
      message:
        "An unexpected error occurred. Please try again or contact support if the problem persists.",
      suggestConnect: false,
      linkPending: false,
    };
  }
  return { title: failed, message: decoded, suggestConnect: false, linkPending: false };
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

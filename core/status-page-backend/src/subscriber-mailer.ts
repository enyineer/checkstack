import type { RpcClient } from "@checkstack/backend-api";
import { NotificationApi } from "@checkstack/notification-common";

/**
 * Outbound email for anonymous status-page subscribers.
 *
 * Status-page subscribers are RAW email addresses (not auth accounts), so this
 * delivers through notification-backend's `sendRawEmail` primitive (which drives
 * every enabled EMAIL strategy, e.g. SMTP, straight to the address) rather than
 * `sendTransactional` (which resolves recipients from auth accounts by userId).
 * Every message carries a mandatory unsubscribe link.
 */
export interface SubscriberMailer {
  /** Deliver an email to a raw address. Throws when it did not go out. */
  sendRaw(args: {
    to: string;
    subject: string;
    /** Markdown body; the email strategy wraps it in the configured layout. */
    body: string;
    /** Mandatory unsubscribe URL appended to the message. */
    unsubscribeUrl: string;
  }): Promise<void>;
}

/**
 * Real mailer: sends via notification-backend's `sendRawEmail` using the trusted
 * service RPC client (so it bypasses the per-user auth-account resolution).
 * Throws unless at least one email channel took the mail, naming what each of
 * them answered, so the queue job that sends it is retried.
 */
export function createNotificationSubscriberMailer({
  rpcClient,
}: {
  rpcClient: RpcClient;
}): SubscriberMailer {
  return {
    async sendRaw({ to, subject, body, unsubscribeUrl }) {
      const { deliveredCount, results } = await rpcClient
        .forPlugin(NotificationApi)
        .sendRawEmail({ to, subject, body, unsubscribeUrl });
      if (deliveredCount > 0) return;
      throw new Error(
        results.length === 0
          ? "no email channel is enabled"
          : results
              .map(({ strategyId, error }) => `${strategyId}: ${error ?? "not sent"}`)
              .join("; "),
      );
    },
  };
}

/** Where the page lives in this Checkstack, also for somebody not signed in. */
function pageAddress({ baseUrl, slug }: { baseUrl: string; slug: string }): string {
  return `${baseUrl.replace(/\/$/, "")}/statuspage/view/${encodeURIComponent(slug)}`;
}

/**
 * The address a reader of the page opens: its own domain when that is verified
 * and serves the page, otherwise the page's public path in this Checkstack.
 */
export function publicPageUrl({
  baseUrl,
  page,
}: {
  baseUrl: string;
  page: {
    slug: string;
    visibility: string;
    customDomain: string | null;
    customDomainVerifiedAt: Date | null;
  };
}): string {
  return page.customDomain &&
    page.customDomainVerifiedAt &&
    page.visibility === "public"
    ? `https://${page.customDomain}`
    : pageAddress({ baseUrl, slug: page.slug });
}

/** Build the public verification / unsubscribe URLs for a page's base origin. */
export function subscriberUrls({
  baseUrl,
  slug,
  verificationToken,
  unsubscribeToken,
}: {
  baseUrl: string;
  slug: string;
  verificationToken: string;
  unsubscribeToken: string;
}): { verifyUrl: string; unsubscribeUrl: string } {
  const view = pageAddress({ baseUrl, slug });
  return {
    verifyUrl: `${view}?verify=${encodeURIComponent(verificationToken)}`,
    unsubscribeUrl: `${view}?unsubscribe=${encodeURIComponent(unsubscribeToken)}`,
  };
}

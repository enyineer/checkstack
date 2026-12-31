import {
  OUTWARD_STALE_AFTER_SECONDS,
  type JobSpec,
  type WorkerSpec,
} from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Mails to the subscribers of a status page are queue jobs, one per recipient:
 * nobody waits for the mail server, a restart loses none, and a mail that
 * failed is sent again to that one recipient. A job names the subscriber's row,
 * never the address.
 */

/** Something happened to systems a status page may show. */
export const NoticeSchema = z.object({
  title: z.string(),
  /** Markdown body (includes the update text). */
  body: z.string(),
  /** Concrete affected catalog system ids. */
  systemIds: z.array(z.string()),
  /** What the notification reports for each system, where it says so. */
  systemStatuses: z.record(z.string(), z.string()).optional(),
  /**
   * The notification's SOURCE plugin id (the alert type's `ownerPlugin`),
   * mapped to a subscriber category to honor each subscriber's category scope.
   */
  sourcePluginId: z.string(),
  /**
   * The catalog ENVIRONMENT id an env-scoped change (a per-environment health
   * transition) originated in. When set, a page that publishes a SPECIFIC
   * environment set is skipped unless it publishes this environment - so a
   * `development` failure never reaches a prod-only page's subscribers. Absent
   * for env-less sources (incident, maintenance, system-rollup health), which
   * are delivered to every page that surfaces the system.
   */
  originEnvironmentId: z.string().optional(),
  /** The same for every attempt: nobody gets one notification twice. */
  deliveryKey: z.string(),
});
/**
 * A notification that may reach a page's subscribers. Its texts are sent as they
 * are only when the owning widget has no `publicMessage` (see
 * `WidgetSubscriptionCategory`).
 */
export type Notice = z.infer<typeof NoticeSchema>;

export const SubscriberMailSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("update"),
    subscriberId: z.string(),
    /** Names this mail: of two mails with one key the subscriber gets the first. */
    deliveryKey: z.string(),
    title: z.string(),
    body: z.string(),
  }),
  z.object({
    /**
     * What the subscriber's row says now: the link that confirms the address,
     * the link that confirms a change, or that the address was subscribed.
     */
    kind: z.enum(["confirm", "change", "welcome"]),
    subscriberId: z.string(),
  }),
]);
export type SubscriberMail = z.infer<typeof SubscriberMailSchema>;

/** Where the subscriber service puts work it does not do itself. */
export interface SubscriberQueue {
  enqueueNotice(args: { notice: Notice }): Promise<void>;
  enqueueMail(args: { mail: SubscriberMail }): Promise<void>;
}

/** The ids are persisted: queue names derive from them. */
export const noticeWorker = {
  id: "subscriber-notices",
  label: "Find who a status page tells about an update",
  staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
} satisfies WorkerSpec;

export const subscriberMailWorker = {
  id: "subscriber-mails",
  label: "Send a mail to a status page subscriber",
  // About 17 minutes of a mail server that does not answer.
  retries: 9,
  staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
} satisfies WorkerSpec;

/** How long it is remembered who got a notification; far beyond any retry. */
export const SENT_MAILS_KEPT_DAYS = 7;

export const sentMailsCleanupJob = {
  id: "sent-mails-cleanup",
  label: "Forget which subscribers got old updates",
  cron: "23 3 * * *",
} satisfies JobSpec;

export function subscriberMailJobId({ mail }: { mail: SubscriberMail }): string {
  return mail.kind === "update"
    ? `update-${mail.deliveryKey}-${mail.subscriberId}`
    : `${mail.kind}-${mail.subscriberId}`;
}

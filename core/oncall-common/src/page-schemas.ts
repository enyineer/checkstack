import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";
import { OnCallUserSchema } from "./schemas";
import { PAGE_STATUSES } from "./paging";

export const PageStatusSchema = z.enum(PAGE_STATUSES);

export const PAGE_STATUS_LABELS: Record<
  (typeof PAGE_STATUSES)[number],
  string
> = {
  open: "Waiting for acknowledgement",
  acknowledged: "Acknowledged",
  resolved: "Resolved",
  expired: "Expired, nobody answered",
};

/** Where a page came from. */
export const PageSourceSchema = z.enum([
  /** A problem opened on a system with an escalation policy. */
  "problem",
  /** Someone pressed "Page on-call". */
  "manual",
  /** The "Page on-call for system" automation action. */
  "automation",
]);
export type PageSource = z.infer<typeof PageSourceSchema>;

/** Where an acknowledgement came from. */
export const PageAckViaSchema = z.enum([
  "ui",
  /** A chat button (Slack, Discord, Telegram) or the notification itself. */
  "notification",
  /** A key press or spoken answer in a phone call. */
  "voice",
  /** Home triage "Acknowledge" for the system. */
  "triage",
  "automation",
  /** The external incident system a page is synced to (PagerDuty, Opsgenie, ...). */
  "external",
]);
export type PageAckVia = z.infer<typeof PageAckViaSchema>;

export const PageSchema = z.object({
  id: ResourceIdSchema,
  systemId: ResourceIdSchema,
  /** Resolved at read time; null when the system no longer exists. */
  systemName: z.string().max(200).nullable(),
  /** The problem this page is about, when it was raised for one. */
  problemId: ResourceIdSchema.nullable(),
  incidentId: ResourceIdSchema.nullable(),
  title: z.string().max(300),
  severity: z.string().max(20).nullable(),
  status: PageStatusSchema,
  source: PageSourceSchema,
  policyId: ResourceIdSchema.nullable(),
  policyName: z.string().max(100).nullable(),
  /** Zero based level the page is at, and how many passes over the chain were completed. */
  currentLevel: z.number().int().min(0),
  cycle: z.number().int().min(0),
  /** When the next escalation fires while the page is open. */
  nextEscalationAt: z.date().nullable(),
  openedAt: z.date(),
  openedBy: OnCallUserSchema.nullable(),
  acknowledgedAt: z.date().nullable(),
  acknowledgedBy: OnCallUserSchema.nullable(),
  acknowledgedVia: z.string().max(30).nullable(),
  resolvedAt: z.date().nullable(),
  expiredAt: z.date().nullable(),
  /**
   * The caller was paged on this page, so they may acknowledge THIS page even
   * without the operate rule (see `acknowledgeNotifiedPage`).
   */
  notifiedMe: z.boolean().default(false),
});
export type Page = z.infer<typeof PageSchema>;

export const PAGE_EVENT_TYPES = [
  "opened",
  "notified",
  "delivered",
  "delivery_failed",
  "escalated",
  "skipped_level",
  "acknowledged",
  /** Somebody declined the page on a phone call. */
  "declined",
  /** Somebody asked on a phone call to send the page on to the next level. */
  "escalate_requested",
  "resolved",
  "expired",
  "responder_assigned",
  "note",
  /** Mirroring the page to an external incident system failed (a retry follows, or it gave up). */
  "sync_failed",
] as const;
export const PageEventTypeSchema = z.enum(PAGE_EVENT_TYPES);
export type PageEventType = z.infer<typeof PageEventTypeSchema>;

export const PageEventSchema = z.object({
  id: ResourceIdSchema,
  at: z.date(),
  type: PageEventTypeSchema,
  level: z.number().int().min(0).nullable(),
  cycle: z.number().int().min(0).nullable(),
  /** The person the event is about (notified, acknowledged, assigned). */
  user: OnCallUserSchema.nullable(),
  /** The delivery channel ("In app", "Slack", "Phone call") for delivery events. */
  channel: z.string().max(100).nullable(),
  detail: z.string().max(1000).nullable(),
});
export type PageTimelineEvent = z.infer<typeof PageEventSchema>;

/** Where a page is mirrored in an external incident system, and how that is going. */
export const PageSyncLinkSchema = z.object({
  targetId: ResourceIdSchema,
  targetName: z.string().max(100),
  providerLabel: z.string().max(200),
  /**
   * `synced`: every event reached the provider; `pending`: events are waiting
   * for delivery or a retry; `failed`: an event gave up after its retries.
   */
  state: z.enum(["synced", "pending", "failed"]),
  /** The external id, once the first sync succeeded. */
  externalId: z.string().max(300).nullable(),
  /** Link to the incident in the external system. */
  url: z.string().max(2000).nullable(),
  /** Why the last delivery failed (never a secret); null when nothing failed. */
  lastError: z.string().max(1000).nullable(),
});
export type PageSyncLink = z.infer<typeof PageSyncLinkSchema>;

export const PageDetailSchema = z.object({
  page: PageSchema,
  /** Oldest first. */
  events: z.array(PageEventSchema).max(2000),
  /** One entry per sync target the page is mirrored to. */
  syncLinks: z.array(PageSyncLinkSchema).max(50).default([]),
});
export type PageDetail = z.infer<typeof PageDetailSchema>;

export const PAGE_FILTERS = ["active", "history", "all"] as const;
export const PageFilterSchema = z.enum(PAGE_FILTERS);
export type PageFilter = z.infer<typeof PageFilterSchema>;

export const ListPagesInputSchema = z
  .object({
    /** `active`: open and acknowledged; `history`: resolved and expired. */
    filter: PageFilterSchema.default("active"),
    systemId: ResourceIdSchema.optional(),
    limit: z.number().int().min(1).max(200).default(100),
  })
  .default({ filter: "active", limit: 100 });
export type ListPagesInput = z.input<typeof ListPagesInputSchema>;

export const PageSystemInputSchema = z.object({
  systemId: ResourceIdSchema,
  /** The problem the page is about, to link it and resolve the page with it. */
  problemId: ResourceIdSchema.optional(),
  incidentId: ResourceIdSchema.optional(),
  /** Shown in the page; defaults to "On-call page for <system>". */
  message: z.string().trim().min(1).max(300).optional(),
});
export type PageSystemInput = z.input<typeof PageSystemInputSchema>;

export const PageSystemOutputSchema = z.object({
  pageId: ResourceIdSchema,
  /** False when an open page for the same system and problem already existed. */
  created: z.boolean(),
});

/** What can answer a page; a client may only claim the first three. */
export const PageAckClientViaSchema = z.enum(["ui", "notification", "voice"]);

export const PageRefInputSchema = z.object({
  /** The page's system (the access decision is made on it). */
  systemId: ResourceIdSchema,
  pageId: ResourceIdSchema,
});
export type PageRefInput = z.infer<typeof PageRefInputSchema>;

export const AcknowledgePageInputSchema = PageRefInputSchema.extend({
  via: PageAckClientViaSchema.default("ui"),
});

export const AcknowledgeNotifiedPageInputSchema = z.object({
  pageId: ResourceIdSchema,
  via: PageAckClientViaSchema.default("ui"),
});

/** Params of the `oncall.acknowledge-page` notification acknowledge action. */
export const ACKNOWLEDGE_PAGE_ACTION_ID = "oncall.acknowledge-page";
export const AcknowledgePageActionParamsSchema = z.object({
  systemId: ResourceIdSchema,
  pageId: ResourceIdSchema,
});
export type AcknowledgePageActionParams = z.infer<
  typeof AcknowledgePageActionParamsSchema
>;

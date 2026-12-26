import { z } from "zod";
import {
  ResourceIdSchema,
  defineForm,
  field,
  registryConfig,
  partialUpdate,
} from "@checkstack/common";
import { HttpUrlSchema } from "./widget-types";
import { statusWidgetConfigRegistry } from "./widget-editor-parts";
import { OverallStatusSummarySchema } from "./overall-status";
import {
  SubscriptionCategoryDescriptorSchema,
  SubscriptionCategoryIdSchema,
} from "./subscription-categories";

/**
 * Page visibility. `public` = anyone (gated by the anonymous `published.read`
 * grant). `authenticated` = any logged-in user (an internal status page). Higher
 * tiers (password / IP / SSO) are a later phase.
 */
export const StatusPageVisibilitySchema = z.enum(["public", "authenticated"]);
export type StatusPageVisibility = z.infer<typeof StatusPageVisibilitySchema>;

/**
 * Per-page branding. Colors are HSL triples ("226 63% 38%") to match the
 * design tokens. The brand color is the page's LINK color (links and the
 * focus ring); it never repaints the filled button (ink) or status colors.
 */
export const StatusPageThemeSchema = z.object({
  brandColorHsl: z
    .string()
    .max(32)
    .regex(/^\d{1,3} \d{1,3}% \d{1,3}%$/)
    .describe(
      'Brand color as an HSL triple, e.g. "226 63% 38%". Used as the page link color (links and focus ring) only; buttons and status colors are unchanged.',
    )
    .optional(),
  logoUrl: HttpUrlSchema.optional(),
  mode: z.enum(["light", "dark", "auto"]).default("auto"),
});
export type StatusPageTheme = z.infer<typeof StatusPageThemeSchema>;

/** A theme change: an omitted field keeps its value, `null` clears it. */
export const UpdateStatusPageThemeSchema = z.object({
  brandColorHsl: StatusPageThemeSchema.shape.brandColorHsl
    .unwrap()
    .nullable()
    .optional(),
  logoUrl: StatusPageThemeSchema.shape.logoUrl.unwrap().nullable().optional(),
  mode: partialUpdate(StatusPageThemeSchema).shape.mode,
});
export type UpdateStatusPageTheme = z.infer<typeof UpdateStatusPageThemeSchema>;

/** The theme after an update. */
export function applyThemeUpdate({
  current,
  update,
}: {
  current: StatusPageTheme;
  update: UpdateStatusPageTheme;
}): StatusPageTheme {
  const { brandColorHsl = current.brandColorHsl, logoUrl = current.logoUrl } =
    update;
  return {
    mode: update.mode ?? current.mode,
    ...(brandColorHsl ? { brandColorHsl } : {}),
    ...(logoUrl ? { logoUrl } : {}),
  };
}

/**
 * One block in a STORED page layout (what a page returns). `config` stays
 * opaque here so a stored block always reads back; writes go through
 * {@link StatusPageLayoutInputSchema}, whose config is validated per widget
 * type. `label` is an optional public heading for the block.
 */
export const StatusPageBlockSchema = z.object({
  id: ResourceIdSchema,
  type: z.string().min(1).max(100),
  label: z.string().trim().max(160).optional(),
  config: z.unknown(),
});
export type StatusPageBlock = z.infer<typeof StatusPageBlockSchema>;

/** Block ids are client-generated; a layout cannot carry one twice. */
function rejectDuplicateBlockIds(
  blocks: ReadonlyArray<{ id: string }>,
  ctx: z.RefinementCtx,
): void {
  // Two blocks with the same id would break React keys + per-block ops.
  const seen = new Set<string>();
  for (const block of blocks) {
    if (seen.has(block.id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate block id: ${block.id}`,
      });
    }
    seen.add(block.id);
  }
}

export const StatusPageLayoutSchema = z
  .array(StatusPageBlockSchema)
  .max(100)
  .superRefine(rejectDuplicateBlockIds);
export type StatusPageLayout = z.infer<typeof StatusPageLayoutSchema>;

/**
 * One block of a layout being WRITTEN. `config` belongs to the widget type
 * named by `type`: `updateStatusPage` and its AI dry run validate it against
 * that widget's config schema (from `listWidgetTypes`) and report every issue
 * with its path. New widget types need no contract change.
 */
export const StatusPageBlockInputSchema = StatusPageBlockSchema.extend({
  config: registryConfig({
    registry: statusWidgetConfigRegistry,
    typeKey: "type",
  })
    .describe(
      "The widget's config, shaped by its configSchema from listWidgetTypes. Omitted means the widget's defaults.",
    )
    .optional(),
});

export const StatusPageLayoutInputSchema = z
  .array(StatusPageBlockInputSchema)
  .max(100)
  .superRefine(rejectDuplicateBlockIds);

/** Slug: lowercase, url-safe; the public page lives at /statuspage/view/<slug>. */
export const StatusPageSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(63)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes");

/**
 * DNS label of the TXT record an operator adds to prove ownership of a custom
 * domain: `<prefix>.<domain>` must contain the page's verification token.
 */
export const CUSTOM_DOMAIN_TXT_PREFIX = "_checkstack-verify";

/** The TXT record name an operator must create to verify `domain`. */
export function customDomainTxtRecordName(domain: string): string {
  return `${CUSTOM_DOMAIN_TXT_PREFIX}.${domain}`;
}

/**
 * A custom domain (FQDN) a status page can be served on, e.g.
 * `status.acme.com`. No scheme, port, path, or wildcard; 2+ dotted labels, each
 * starting/ending alphanumeric. Stored lowercased by the backend.
 */
export const CustomDomainSchema = z
  .string()
  .trim()
  .min(3)
  .max(253)
  .regex(
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/i,
    "Enter a domain like status.example.com (no scheme, port or path).",
  );

/** Custom-domain state surfaced to the builder. */
export const CustomDomainInfoSchema = z.object({
  domain: z.string(),
  /** The DNS TXT record the operator must add to verify ownership. */
  verification: z.object({
    recordName: z.string(),
    recordValue: z.string(),
  }),
  /** True once DNS ownership has been verified (the domain then routes). */
  verified: z.boolean(),
  verifiedAt: z.string().nullable(),
});
export type CustomDomainInfo = z.infer<typeof CustomDomainInfoSchema>;

/** Default per-page cap on NEW email subscribers accepted per rolling hour. */
export const DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA = 50;
/** Sane ceiling an admin may raise the per-page hourly new-subscriber quota to. */
export const EMAIL_SUBSCRIBERS_HOURLY_QUOTA_MAX = 5000;
/**
 * Per-page hourly quota on NEW email subscribers: a positive integer, capped at a
 * sane ceiling. Stored as null to mean "use the platform default"
 * ({@link DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA}), so existing pages are
 * unchanged. Setting it LOW simply tightens the cap (fewer verification emails
 * accepted per rolling hour); it never disables the per-(page,email) cooldown and
 * never rejects <= 0 (the schema forbids that).
 */
export const EmailSubscribersHourlyQuotaSchema = z
  .number()
  .int()
  .positive()
  .max(EMAIL_SUBSCRIBERS_HOURLY_QUOTA_MAX);

/**
 * The builder's subscriber rate-limit form: empty uses the platform default
 * ({@link DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA}), stored as null.
 */
export const subscriberRateLimitForm = defineForm(
  z.object({
    emailSubscribersHourlyQuota: field
      .number({
        label: "New subscribers per hour",
        description: `Caps verification emails from this page. Leave empty for the default (${DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA}).`,
        unit: "subscribers",
        min: 1,
        max: EMAIL_SUBSCRIBERS_HOURLY_QUOTA_MAX,
        integer: true,
      })
      .optional(),
  }),
);

/** Full admin-facing status page (the builder's working copy). */
export const StatusPageSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  visibility: StatusPageVisibilitySchema,
  theme: StatusPageThemeSchema,
  draftLayout: StatusPageLayoutSchema,
  publishedLayout: StatusPageLayoutSchema.nullable(),
  published: z.boolean(),
  publishedAt: z.string().nullable(),
  /** Custom domain config, or null when the page is served only at /statuspage/view/<slug>. */
  customDomain: CustomDomainInfoSchema.nullable(),
  /** Per-page opt-in for anonymous email subscriptions (default off). */
  emailSubscriptionsEnabled: z.boolean(),
  /** Per-page hourly cap on NEW email subscribers; null uses the default. */
  emailSubscribersHourlyQuota: EmailSubscribersHourlyQuotaSchema.nullable(),
  /**
   * Whether new subscribers must confirm their email (double opt-in) before
   * receiving updates. Default true; when false, new subscribers are active
   * immediately without a verification email.
   */
  emailVerificationRequired: z.boolean(),
  /**
   * Catalog environment ids this page publishes, or null for "all environments"
   * (the backward-compatible default). A non-empty set restricts the page:
   * status, incidents, maintenances and uptime are omitted for systems in none
   * of these environments. A system in several environments is included when the
   * page publishes ANY of them (the multi-environment caveat).
   */
  publishedEnvironmentIds: z.array(z.string()).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StatusPage = z.infer<typeof StatusPageSchema>;

/** Lightweight summary for the list view. */
export const StatusPageSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  visibility: StatusPageVisibilitySchema,
  published: z.boolean(),
  publishedAt: z.string().nullable(),
  /** Custom domain (FQDN) if configured, else null. Verified state lives on the full page. */
  customDomain: z.string().nullable(),
  updatedAt: z.string(),
});
export type StatusPageSummary = z.infer<typeof StatusPageSummarySchema>;

// ===========================================================================
// Email subscribers (anonymous double-opt-in to incident updates)
// ===========================================================================

/** A subscriber email address (trimmed, lowercased by the backend). */
export const SubscriberEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address.")
  .max(254);

/**
 * What came of a subscription request.
 *
 * `tryLater`: the page took as many new subscribers as it may in this hour. It
 * is answered BEFORE the address is looked up, so it says nothing about the
 * address. Every other request gets `ok`, also for an address that is already
 * subscribed or a page that does not exist.
 */
export const SubscribeResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reason: z.enum(["tryLater"]) }),
]);
export type SubscribeResult = z.infer<typeof SubscribeResultSchema>;

/**
 * What came of opening a link from a subscription mail.
 *
 * - `unknown`: the link belongs to no subscription (any more), for example
 *   because a newer mail replaced it or the address was unsubscribed;
 * - `closed`: the subscription exists, but the page no longer sends mails.
 *
 * Only the holder of the secret link ever learns anything here.
 */
export const SubscriptionLinkResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reason: z.enum(["unknown", "closed"]) }),
]);
export type SubscriptionLinkResult = z.infer<typeof SubscriptionLinkResultSchema>;

/** Admin-facing subscriber row (never exposes the raw tokens). */
export const StatusPageSubscriberSchema = z.object({
  id: z.string(),
  email: z.string(),
  verified: z.boolean(),
  createdAt: z.string(),
  verifiedAt: z.string().nullable(),
  /**
   * Update categories this subscriber opted into, or null for a legacy row
   * (created before granular scope existed) which receives EVERY category.
   */
  categories: z.array(SubscriptionCategoryIdSchema).nullable(),
  /**
   * Concrete catalog system ids this subscriber restricted to, or null/empty
   * for "all systems the page surfaces".
   */
  systemIds: z.array(z.string()).nullable(),
});
export type StatusPageSubscriber = z.infer<typeof StatusPageSubscriberSchema>;

/**
 * A system a visitor can scope a subscription to, as surfaced by the page's
 * event-feed widgets (id + public display name). The public subscribe form
 * offers exactly these; the backend clamps a submitted `systemIds` to this set
 * so the endpoint never confirms or denies which systems a page hides.
 */
export const SubscribableSystemSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type SubscribableSystem = z.infer<typeof SubscribableSystemSchema>;

// ===========================================================================
// Public output (the ONLY shape the public surface ever receives)
// ===========================================================================

/**
 * A block as rendered publicly: its type + optional label + the resolver's
 * field-allow-listed `data` DTO. `data` is `unknown` at the contract boundary
 * (each widget type defines its own DTO); the resolver validates against the
 * per-type DTO schema before emitting.
 */
export const ResolvedBlockSchema = z.object({
  id: z.string(),
  type: z.string(),
  label: z.string().optional(),
  /** Version of the widget's `data` shape (its `dtoVersion`); consumers branch on it. Absent means 1. */
  dtoVersion: z.number().int().min(1).optional(),
  data: z.unknown(),
});
export type ResolvedBlock = z.infer<typeof ResolvedBlockSchema>;

/**
 * A frontend renderer remote a page needs because one of its blocks is a
 * THIRD-PARTY widget type whose renderer is not bundled. The minimal
 * custom-domain public bundle loads exactly these (and no others) so it can draw
 * the block; built-in widgets never appear here. `packageName` is the owning
 * frontend plugin's npm package (served at `/assets/plugins/<packageName>/`).
 */
export const RendererRemoteSchema = z.object({
  widgetTypeId: z.string(),
  packageName: z.string(),
});
export type RendererRemote = z.infer<typeof RendererRemoteSchema>;

/**
 * The saved DRAFT layout resolved with real data, for the builder's preview
 * (the same public-safe block DTOs the published page shows). The draft
 * already passed the save-time system gate, so it shows nothing the page
 * could not publish.
 */
export const StatusPagePreviewSchema = z.object({
  blocks: z.array(ResolvedBlockSchema),
  generatedAt: z.string(),
});
export type StatusPagePreview = z.infer<typeof StatusPagePreviewSchema>;

export const PublishedStatusPageSchema = z.object({
  slug: z.string(),
  title: z.string(),
  theme: StatusPageThemeSchema,
  blocks: z.array(ResolvedBlockSchema),
  /**
   * Page-wide rollup of the blocks' statuses (`rollupOverallStatus`), derived by
   * the resolver from the resolved blocks above. Drives the public header banner.
   */
  overallStatus: OverallStatusSummarySchema,
  /**
   * Renderer remotes this page needs for third-party widget types (deduped).
   * Empty for built-in-only pages. The public bundle loads exactly these.
   */
  rendererRemotes: z.array(RendererRemoteSchema).default([]),
  /**
   * Whether the page accepts anonymous email subscriptions. The public bundle
   * only renders the subscribe form when true (the endpoints also fail closed).
   */
  emailSubscriptionsEnabled: z.boolean().default(false),
  /**
   * Whether a new subscriber first has to open a link in a mail. Decides what
   * the form tells the visitor after "Subscribe".
   */
  emailConfirmationRequired: z.boolean().default(true),
  /**
   * Systems this page surfaces through its event-feed widgets, so the subscribe
   * form can offer a per-system scope. Deduped and derived from the SAME live
   * scope resolution the fan-out uses (never a parallel source), so the picker
   * only offers what the page actually shows. Empty when the page has no
   * system-scoped widgets (the form then offers "all systems" only).
   */
  subscribableSystems: z.array(SubscribableSystemSchema).default([]),
  /**
   * The update categories the subscribe form offers: those the page's own
   * widgets feed (each declared by the plugin that owns the notifications).
   * Empty when no block of the page declares one.
   */
  subscriptionCategories: z.array(SubscriptionCategoryDescriptorSchema).default([]),
  /** When the resolver assembled this snapshot (drives client cache hints). */
  generatedAt: z.string(),
});
export type PublishedStatusPage = z.infer<typeof PublishedStatusPageSchema>;

/**
 * Status pages that show one catalog system, with the label each shows it
 * under. Backs the system hub's "Affected downstream" (status page components).
 */
export const StatusPageSystemReferencesSchema = z.object({
  pages: z.array(
    z.object({
      /** Status page id. */
      id: z.string(),
      name: z.string(),
      slug: z.string(),
      /** Whether the page is published (publicly reachable). */
      published: z.boolean(),
      /** The page's components that show the system. */
      components: z.array(
        z.object({
          /** Widget type id, e.g. `healthcheck.system-status`. */
          widgetType: z.string(),
          /** The public label the component shows for the system. */
          label: z.string(),
        }),
      ),
    }),
  ),
});
export type StatusPageSystemReferences = z.infer<
  typeof StatusPageSystemReferencesSchema
>;

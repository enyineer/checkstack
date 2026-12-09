import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { statusPageAccess, statusPageResourceTypes } from "./access";
import {
  StatusPageSchema,
  StatusPageSummarySchema,
  StatusPageVisibilitySchema,
  StatusPageThemeSchema,
  StatusPageLayoutSchema,
  StatusPageSlugSchema,
  PublishedStatusPageSchema,
  CustomDomainSchema,
  SubscriberEmailSchema,
  StatusPageSubscriberSchema,
  EmailSubscribersHourlyQuotaSchema,
  StatusPageSystemReferencesSchema,
} from "./schemas";
import { SubscriptionCategorySchema } from "./subscription-categories";
import {
  WidgetTypeDescriptorSchema,
  IncidentDtoItemSchema,
  MaintenanceDtoItemSchema,
} from "./widget-types";

const TitleSchema = z.string().trim().min(1).max(160);

export const statusPageContract = {
  // ----- Admin builder (authenticated, team-scoped) -----

  listStatusPages: proc({
    ai: {
      effect: "read",
      description:
        "List status pages the caller can see, with title, slug, visibility and published state. Use this to find a status page id.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    instanceAccess: { listKey: "pages" },
  })
    .input(z.object({}).optional())
    .output(z.object({ pages: z.array(StatusPageSummarySchema) })),

  listSystemReferences: proc({
    ai: {
      effect: "read",
      description:
        "List the status pages that show one system, and under which public label, including whether each page is published. Use it to tell how far an outage reaches the public. Get the system id from {{tool:catalog.listSystems}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    // Post-filter to the pages the caller can read.
    instanceAccess: { listKey: "pages" },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(StatusPageSystemReferencesSchema),

  getStatusPage: proc({
    ai: {
      effect: "read",
      description:
        "Get one status page with its draft and published layout, theme, visibility, custom domain and subscription settings. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    instanceAccess: { idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema.nullable()),

  createStatusPage: proc({
    ai: {
      effect: "mutate",
      description:
        "Create a status page with a title and a unique slug, optionally owned by a team and limited to some catalog environments. The page starts unpublished; use {{tool:statuspage.publishStatusPage}} to make it live.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    // Create-mode team ownership: middleware resolves the owning team from
    // `teamId` (create-capability grant or global manage) and writes the owner
    // relation keyed by `statuspage.page` / `response.id` post-handler.
    instanceAccess: { create: { teamIdParam: "teamId", idField: "id" } },
  })
    .input(
      z.object({
        title: TitleSchema,
        slug: StatusPageSlugSchema,
        teamId: ResourceIdSchema.optional(),
        // Catalog environment ids to publish; omit/empty = all environments.
        publishedEnvironmentIds: z.array(ResourceIdSchema).max(200).optional(),
      }),
    )
    .output(StatusPageSchema),

  updateStatusPage: proc({
    ai: {
      effect: "mutate",
      description:
        "Update a status page's title, slug, visibility, theme, draft layout, subscription settings or published environments. The theme's brand colour (`brandColorHsl`) is the page's link colour: it styles links and the focus ring only, never buttons or status colours. Changes to the draft layout go live only after {{tool:statuspage.publishStatusPage}}. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    instanceAccess: { idParam: "id" },
  })
    .input(
      z.object({
        id: ResourceIdSchema,
        title: TitleSchema.optional(),
        slug: StatusPageSlugSchema.optional(),
        visibility: StatusPageVisibilitySchema.optional(),
        theme: StatusPageThemeSchema.optional(),
        draftLayout: StatusPageLayoutSchema.optional(),
        emailSubscriptionsEnabled: z.boolean().optional(),
        // Nullable: pass null to reset to the platform default; omit to leave
        // unchanged. Gated by the same `idParam: "id"` page-manage capability as
        // every other field on this proc (no new open surface).
        emailSubscribersHourlyQuota:
          EmailSubscribersHourlyQuotaSchema.nullable().optional(),
        // Toggle double-opt-in verification for new subscribers. Same page-manage
        // gate as every other field on this proc.
        emailVerificationRequired: z.boolean().optional(),
        // Catalog environment ids to publish. Pass an array to set the set (empty
        // array or null both mean "all environments"); omit to leave unchanged.
        // Same page-manage gate as every other field on this proc.
        publishedEnvironmentIds: z.array(ResourceIdSchema).max(200).nullable().optional(),
      }),
    )
    .output(StatusPageSchema),

  /**
   * Snapshot the draft layout into the published layout. The middleware checks
   * `publication` rule (admin, global); the handler additionally verifies the editor can
   * access every resource a widget binds (you cannot publish what you cannot
   * see) and emits an audit event (the deliberate public-exposure record).
   */
  publishStatusPage: proc({
    ai: {
      effect: "mutate",
      description:
        "Publish a status page by snapshotting its draft layout as the live layout, making it visible to its audience. Requires read access to every resource the page widgets bind. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { global: true },
    accessNote: {
      summary:
        "beyond MANAGE on the page, you must additionally be able to READ every " +
        "catalog resource that the page's widgets bind (you cannot publish what " +
        "you cannot see) - each widget's own `assertBindingsReadable`. Behavioral " +
        "tests: status-page-backend service/widget-registry/content-widgets tests.",
    },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema),

  unpublishStatusPage: proc({
    ai: {
      effect: "mutate",
      description:
        "Take a status page offline so visitors can no longer view it; its layout and settings are kept. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    instanceAccess: { idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema),

  deleteStatusPage: proc({
    ai: {
      effect: "destructive",
      description:
        "Permanently delete a status page together with its layout and subscribers. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    instanceAccess: { idParam: "id" },
    deletes: { resourceType: statusPageResourceTypes.page, idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ deleted: z.boolean() })),

  // ----- Custom domain (authenticated, global publication rule) -----

  /**
   * Set (or replace) the page's custom domain. Generates a fresh DNS TXT
   * verification token and clears any prior verification, so the domain does
   * NOT route until `verifyCustomDomain` succeeds. The domain is unique across
   * pages.
   */
  setCustomDomain: proc({
    ai: {
      effect: "mutate",
      description:
        "Set or replace a status page's custom domain. This generates a DNS TXT verification token (returned on the page) and the domain does not route until {{tool:statuspage.verifyCustomDomain}} succeeds.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { global: true },
  })
    .input(z.object({ id: ResourceIdSchema, domain: CustomDomainSchema }))
    .output(StatusPageSchema),

  /**
   * Check the DNS TXT record for the page's custom domain and, if it matches
   * the verification token, mark the domain verified (it then begins routing).
   * Idempotent; safe to call repeatedly while DNS propagates.
   */
  verifyCustomDomain: proc({
    ai: {
      effect: "mutate",
      description:
        "Check the DNS TXT record for a status page's custom domain and mark the domain verified when it matches, which starts routing it. Safe to repeat while DNS propagates.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { global: true },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema),

  /** Remove the page's custom domain (it stops routing immediately). */
  removeCustomDomain: proc({
    ai: {
      effect: "destructive",
      description:
        "Remove a status page's custom domain; it stops routing immediately. Find the page id with {{tool:statuspage.listStatusPages}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { global: true },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema),

  /** Widget catalogue for the builder (built-ins + plugin-contributed types). */
  listWidgetTypes: proc({
    ai: {
      effect: "read",
      description:
        "List the widget types available for status page layouts, including their configuration schemas. Use this before editing a page's draft layout.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    // A no-instance editor catalogue: a team-scoped page editor reaches it too.
    instanceAccess: { typeScoped: {} },
  })
    .input(z.object({}).optional())
    .output(z.object({ widgetTypes: z.array(WidgetTypeDescriptorSchema) })),

  // ----- Public surface (the ONLY public data endpoint) -----

  /**
   * Resolve a PUBLISHED page for the public renderer. `userType: "public"` gated
   * by the anonymous `published.read` grant; NOT team-scoped (team ownership
   * governs editing, not viewing). The handler enforces published + per-page
   * visibility, and returns ONLY the resolved, field-allow-listed widget DTOs —
   * never a generic data API. Returns null when no published page matches.
   */
  getPublishedStatusPage: proc({
    ai: {
      effect: "read",
      description:
        "Get a published status page by slug as its visitors see it (resolved widgets and current statuses). Returns null when no published page matches.",
    },
    operationType: "query",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { global: true },
  })
    .input(z.object({ slug: z.string().max(200) }))
    .output(PublishedStatusPageSchema.nullable()),

  /**
   * Public-safe detail for a single incident item on a published page. GATED to
   * prevent enumeration / IDOR: the handler resolves the page for `slug` (same
   * published + visibility checks as {@link getPublishedStatusPage}) and returns
   * the item ONLY if that page actually surfaces `id` through an incidents
   * widget. Returns the SAME field-allow-listed DTO the widget emits (no
   * `createdBy` / internal fields); null when the page does not expose the id.
   */
  getPublishedIncident: proc({
    ai: {
      effect: "read",
      description:
        "Get the public-safe detail of one incident as shown on a published status page. Returns null unless that page surfaces the incident.",
    },
    operationType: "query",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { global: true },
  })
    .input(z.object({ slug: z.string().max(200), id: ResourceIdSchema }))
    .output(IncidentDtoItemSchema.nullable()),

  /** Public-safe detail for a single maintenance item. See getPublishedIncident. */
  getPublishedMaintenance: proc({
    ai: {
      effect: "read",
      description:
        "Get the public-safe detail of one maintenance as shown on a published status page. Returns null unless that page surfaces the maintenance.",
    },
    operationType: "query",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { global: true },
  })
    .input(z.object({ slug: z.string().max(200), id: ResourceIdSchema }))
    .output(MaintenanceDtoItemSchema.nullable()),

  /**
   * Which of these cross-entity references does this published page surface?
   *
   * Lets a public page render a `#` mention written in an update as a link to
   * the referenced item's PUBLIC detail page. Gated exactly like
   * {@link getPublishedIncident}: a reference resolves only when this page
   * actually publishes the target, so an internal-only incident referenced from
   * a public update stays plain text rather than becoming a link that confirms
   * it exists.
   *
   * Echoes back only the refs that resolve - no titles, no statuses - so it
   * discloses nothing the page does not already show. An unresolvable ref is
   * simply absent, indistinguishable from one that never existed.
   */
  resolvePublicMentions: proc({
    ai: {
      exclude:
        "UI plumbing for the public renderer, which only echoes which cross-references a published page surfaces so mentions become links.",
    },
    operationType: "query",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { global: true },
  })
    .input(
      z.object({
        slug: z.string().max(200),
        refs: z
          .array(z.object({ type: z.string(), id: ResourceIdSchema }))
          .max(200),
      }),
    )
    .output(
      z.object({
        refs: z.array(z.object({ type: z.string(), id: z.string() })),
      }),
    ),

  // ----- Email subscriptions (public, anonymous double-opt-in) -----

  /**
   * Subscribe an email address to a published page's incident updates. Public +
   * anonymous. ALWAYS returns `{ ok: true }` in constant time regardless of
   * whether the page exists, is published, or the address is already subscribed
   * - so it can never be used to enumerate pages or addresses. A verification
   * email (double opt-in) is sent out-of-band; the address receives fan-out only
   * after it confirms.
   *
   * Optional `categories` / `systemIds` scope the subscription (which update
   * kinds, which systems). The backend CLAMPS both to what the page actually
   * offers - unknown categories and systems not surfaced by the page are
   * silently dropped, never rejected - so this endpoint can never be used to
   * probe which systems a page hides. Omitting `categories` defaults to
   * incidents + maintenance; omitting `systemIds` (or clamping to empty) means
   * all systems the page surfaces.
   */
  subscribeToStatusPage: proc({
    ai: {
      exclude:
        "Anonymous visitor flow that sends a verification email to an arbitrary address and deliberately returns a constant response; an operator reviews or removes subscribers through the page admin tools instead.",
    },
    operationType: "mutation",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { global: true },
  })
    .input(
      z.object({
        slug: z.string().max(200),
        email: SubscriberEmailSchema,
        categories: z.array(SubscriptionCategorySchema).max(20).optional(),
        systemIds: z.array(ResourceIdSchema).max(500).optional(),
      }),
    )
    .output(z.object({ ok: z.boolean() })),

  /** Confirm a subscription via its verification token. Constant-time response. */
  verifyStatusPageSubscription: proc({
    ai: {
      exclude:
        "Consumes a one-time verification token delivered by email to the subscriber; the token is credential material that an operator never holds.",
    },
    operationType: "mutation",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { global: true },
  })
    .input(z.object({ token: z.string().min(1).max(500) }))
    .output(z.object({ ok: z.boolean() })),

  /** Unsubscribe via the token embedded in every email. Constant-time response. */
  unsubscribeFromStatusPage: proc({
    ai: {
      exclude:
        "Consumes the unsubscribe token embedded in subscriber emails (credential material); operators remove subscribers with {{tool:statuspage.deleteStatusPageSubscriber}}.",
    },
    operationType: "mutation",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { global: true },
  })
    .input(z.object({ token: z.string().min(1).max(500) }))
    .output(z.object({ ok: z.boolean() })),

  // ----- Subscriber admin (authenticated, global publication rule) -----

  /** List a page's email subscribers (admin). Global publication rule only. */
  listStatusPageSubscribers: proc({
    ai: {
      effect: "read",
      description:
        "List the email subscribers of a status page with their verification state and scope. Find the page id with {{tool:statuspage.listStatusPages}}.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { global: true },
  })
    .input(z.object({ statusPageId: ResourceIdSchema }))
    .output(z.object({ subscribers: z.array(StatusPageSubscriberSchema) })),

  /** Remove a subscriber (admin). Global publication rule only. */
  deleteStatusPageSubscriber: proc({
    ai: {
      effect: "destructive",
      description:
        "Remove an email subscriber from a status page so they stop receiving updates. Find the subscriber id with {{tool:statuspage.listStatusPageSubscribers}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { global: true },
  })
    .route({ method: "DELETE" })
    .input(z.object({ statusPageId: ResourceIdSchema, id: ResourceIdSchema }))
    .output(z.object({ deleted: z.boolean() })),
} as const;

export const StatusPageApi = createClientDefinition(
  statusPageContract,
  pluginMetadata,
);

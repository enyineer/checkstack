import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { statusPageAccess, statusPageResourceTypes } from "./access";
import {
  StatusPageSchema,
  StatusPagePreviewSchema,
  StatusPageSummarySchema,
  PublishedStatusPageSchema,
  CustomDomainSchema,
  SubscribeResultSchema,
  SubscriberEmailSchema,
  SubscriptionLinkResultSchema,
  StatusPageSubscriberSchema,
  StatusPageSystemReferencesSchema,
} from "./schemas";
import { SubscriptionCategoryIdSchema } from "./subscription-categories";
import {
  WidgetTypeDescriptorSchema,
  IncidentDtoItemSchema,
  MaintenanceDtoItemSchema,
} from "./widget-types";
import {
  CreateStatusPageInputSchema,
  UpdateStatusPageInputSchema,
} from "./propose";
import { statusPageAiTools } from "./ai-tools";

export const statusPageContract = {
  // ----- Admin builder (authenticated, team-scoped) -----

  listStatusPages: proc({
    ai: {
      label: "List status pages",
      effect: "read",
      description:
        "List status pages the caller can see, with title, slug, visibility and published state. Use this to find a status page id.",
    },
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(z.object({}).optional())
    .output(z.object({ pages: z.array(StatusPageSummarySchema) })),

  listSystemReferences: proc({
    ai: {
      label: "List system references",
      effect: "read",
      description:
        "List the status pages that show one system, and under which public label, including whether each page is published. Use it to tell how far an outage reaches the public. Get the system id from {{tool:catalog.listSystems}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    // Post-filter to the pages the caller can read.
    instanceAccess: { by: "listFilter" },
  })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(StatusPageSystemReferencesSchema),

  getStatusPage: proc({
    ai: {
      label: "Get status page",
      effect: "read",
      description:
        "Get one status page with its draft and published layout, theme, visibility, custom domain and subscription settings. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema.nullable()),

  previewStatusPage: proc({
    ai: {
      label: "Preview status page",
      effect: "read",
      description:
        "Preview a status page's saved draft with real data: every block of the draft layout resolved exactly as the published page would show it (public-safe data only), before you publish. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPagePreviewSchema.nullable()),

  createStatusPage: proc({
    docs: {
      summary: "Create a status page as a draft",
      sideEffects: [
        "Creates the page and writes an owning-team grant for the creator's team.",
      ],
      notes: [
        "The page is not public until you call `publishStatusPage`.",
        "Agents create pages with `statuspage.propose`, which validates the whole draft first.",
      ],
      idempotent: false,
    },
    // Agents create and edit pages through `statuspage.propose`, which
    // validates the whole draft (every block config against the live widget
    // registry) first and shows it on a confirm card.
    ai: { handTool: statusPageAiTools.propose },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    // Create-mode team ownership: middleware resolves the owning team from
    // `teamId` (create-capability grant or global manage) and writes the owner
    // relation keyed by `statuspage.page` / `response.id` post-handler.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  })
    .input(CreateStatusPageInputSchema)
    .output(StatusPageSchema),

  updateStatusPage: proc({
    docs: {
      summary: "Change a status page's settings or draft layout",
      sideEffects: [
        "Stores the change; layout edits go to the draft, which only goes live when you publish.",
      ],
      notes: [
        "A page inherits access through every system its widgets show, so without the global manage rule you may only add systems you can manage.",
        "Visibility, environments and email settings of a published page are live at once.",
        "Agents change pages with `statuspage.propose`, which validates the whole draft first.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No status page has this id." },
      ],
      idempotent: true,
    },
    ai: { handTool: statusPageAiTools.propose },
    operationType: "mutation",
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    instanceAccess: { by: "id", idParam: "id" },
    accessNote: {
      summary:
        "beyond MANAGE on the page, showing a PUBLISHED page to more people (making " +
        "it public, showing more environments, turning on email updates, no longer " +
        "asking subscribers to confirm) needs the publication rule, and a draft may " +
        "only add systems you can manage and groups you can read in full. " +
        "Behavioral tests: status-page-backend publication-gate and " +
        "team-inheritance tests.",
    },
  })
    .input(UpdateStatusPageInputSchema)
    .output(StatusPageSchema),

  /**
   * Snapshot the draft layout into the published layout. The middleware checks
   * `publication` rule (admin, global); the handler additionally verifies the editor can
   * access every resource a widget binds (you cannot publish what you cannot
   * see) and emits an audit event (the deliberate public-exposure record).
   */
  publishStatusPage: proc({
    docs: {
      summary: "Publish the draft layout as the live status page",
      sideEffects: [
        "Snapshots the draft layout as the published layout and stamps the publish time.",
        "Emits the `statuspage.page.published` hook with every resource the page now exposes, and refreshes cached system references.",
      ],
      notes: [
        "You need access to every system the draft shows.",
        "Publishing again replaces the live snapshot.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Publish status page",
      effect: "mutate",
      names: {
        id: { resource: "statuspage.page", noun: "status page" },
      },
      description:
        "Publish a status page by snapshotting its draft layout as the live layout, making it visible to its audience. Requires read access to every resource the page widgets bind. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { by: "global" },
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
    docs: {
      summary: "Take a status page offline",
      sideEffects: [
        "Clears the published snapshot so the page stops being served; the draft is kept.",
        "Refreshes cached system references.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Unpublish status page",
      effect: "mutate",
      description:
        "Take a status page offline so visitors can no longer view it; its layout and settings are kept. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema),

  deleteStatusPage: proc({
    docs: {
      summary: "Delete a status page and its subscribers",
      sideEffects: [
        "Removes every subscriber, which invalidates their pending verify and unsubscribe tokens, then deletes the page.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete status page",
      effect: "destructive",
      description:
        "Permanently delete a status page together with its layout and subscribers. Find the id with {{tool:statuspage.listStatusPages}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.page.manage],
    instanceAccess: { by: "id", idParam: "id" },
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
    docs: {
      summary: "Attach a custom domain to a status page and get the DNS record to add",
      sideEffects: [
        "Stores the domain as unverified and generates a DNS TXT verification token, returned on the page.",
      ],
      notes: [
        "The domain serves traffic only after `verifyCustomDomain` succeeds, the page is published and the page is public.",
        "Reserved domains are rejected.",
      ],
      errors: [
        { code: "CONFLICT", when: "Another status page already uses this domain." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set custom domain",
      effect: "mutate",
      names: {
        id: { resource: "statuspage.page", noun: "status page" },
      },
      description:
        "Set or replace a status page's custom domain. This generates a DNS TXT verification token (returned on the page) and the domain does not route until {{tool:statuspage.verifyCustomDomain}} succeeds.",
    },
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { by: "global" },
  })
    .input(z.object({ id: ResourceIdSchema, domain: CustomDomainSchema }))
    .output(StatusPageSchema),

  /**
   * Check the DNS TXT record for the page's custom domain and, if it matches
   * the verification token, mark the domain verified (it then begins routing).
   * Idempotent; safe to call repeatedly while DNS propagates.
   */
  verifyCustomDomain: proc({
    docs: {
      summary: "Check the DNS TXT record and mark the custom domain verified",
      sideEffects: [
        "Marks the domain verified when the expected TXT record is found.",
      ],
      notes: [
        "DNS changes can take a few minutes to propagate; retry shortly if it fails.",
      ],
      errors: [
        { code: "BAD_REQUEST", when: "No custom domain is set, or the expected TXT record was not found." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Verify custom domain",
      effect: "mutate",
      names: {
        id: { resource: "statuspage.page", noun: "status page" },
      },
      description:
        "Check the DNS TXT record for a status page's custom domain and mark the domain verified when it matches, which starts routing it. Safe to repeat while DNS propagates.",
    },
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { by: "global" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema),

  /** Remove the page's custom domain (it stops routing immediately). */
  removeCustomDomain: proc({
    docs: {
      summary: "Remove a status page's custom domain",
      sideEffects: [
        "Clears the domain and its verification.",
      ],
      notes: [
        "A removed domain may keep serving the page for up to about a minute per pod because host lookups are cached.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Remove custom domain",
      effect: "destructive",
      names: {
        id: { resource: "statuspage.page", noun: "status page" },
      },
      description:
        "Remove a status page's custom domain; it stops routing immediately. Find the page id with {{tool:statuspage.listStatusPages}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { by: "global" },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(StatusPageSchema),

  /** Widget catalog for the builder (built-ins + plugin-contributed types). */
  listWidgetTypes: proc({
    ai: {
      label: "List status page widget types",
      effect: "read",
      description:
        "List the widget types available for status page layouts on this instance: each type's id, what it shows, its config as JSON Schema (configSchema), its defaults, a complete exampleConfig and the resourceFields that need real ids (for example catalog.system ids from {{tool:catalog.listSystems}}, catalog.group ids from {{tool:catalog.listGroups}}). Call it before drafting a layout for {{tool:statuspage.propose}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.page.read],
    // A no-instance editor catalog: a team-scoped page editor reaches it too.
    instanceAccess: { by: "type" },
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
      label: "Get published status page",
      effect: "read",
      description:
        "Get a published status page by slug as its visitors see it (resolved widgets and current statuses). Returns null when no published page matches.",
    },
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { by: "global" },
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
      label: "Get published incident",
      effect: "read",
      description:
        "Get the public-safe detail of one incident as shown on a published status page. Returns null unless that page surfaces the incident.",
    },
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { by: "global" },
  })
    .input(z.object({ slug: z.string().max(200), id: ResourceIdSchema }))
    .output(IncidentDtoItemSchema.nullable()),

  /** Public-safe detail for a single maintenance item. See getPublishedIncident. */
  getPublishedMaintenance: proc({
    ai: {
      label: "Get published maintenance",
      effect: "read",
      description:
        "Get the public-safe detail of one maintenance as shown on a published status page. Returns null unless that page surfaces the maintenance.",
    },
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { by: "global" },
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
    docs: {
      summary: "Resolve which cross-references a published page can link (public)",
      description: "Echoes back only the references the page actually publishes, with no titles or statuses, so an internal-only incident referenced from a public update stays plain text.",
    },
    ai: {
      exclude:
        "UI plumbing for the public renderer, which only echoes which cross-references a published page surfaces so mentions become links.",
    },
    operationType: "query",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { by: "global" },
  })
    .input(
      z.object({
        slug: z.string().max(200),
        refs: z
          .array(z.object({ type: z.string().max(100), id: ResourceIdSchema }))
          .max(200),
      }),
    )
    .output(
      z.object({
        refs: z.array(
          z.object({
            type: z.string(),
            id: z.string(),
            /** The public detail-page kind the widget that surfaces it declared. */
            detailKind: z.string(),
          }),
        ),
      }),
    ),

  // ----- Email subscriptions (public, anonymous double-opt-in) -----

  /**
   * Subscribe an email address to a published page's incident updates. Public +
   * anonymous. The answer is the same whether or not the page exists, is
   * published, or the address is already subscribed, so it can never be used to
   * enumerate pages or addresses. A verification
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
    docs: {
      summary: "Subscribe an email address to a published status page (public)",
      description: "Anonymous visitor flow. The answer never tells whether the address is subscribed or the page exists. A failure of the server is an error, never a success.",
      sideEffects: [
        "For a published page that accepts subscriptions, stores the subscriber and, when verification is required, sends a verification email; otherwise activates it immediately.",
        "For an address that is already active, mails a link that applies the new categories and systems. Nothing changes before it is opened.",
      ],
      notes: [
        "Answers `ok: false` with reason `tryLater` when the page reached its hourly limit of new subscribers.",
        "Choose categories and systems to limit what the subscriber receives.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Anonymous visitor flow that sends a verification email to an arbitrary address and deliberately returns a constant response; an operator reviews or removes subscribers through the page admin tools instead.",
    },
    operationType: "mutation",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { by: "global" },
  })
    .input(
      z.object({
        slug: z.string().max(200),
        email: SubscriberEmailSchema,
        categories: z.array(SubscriptionCategoryIdSchema).max(20).optional(),
        systemIds: z.array(ResourceIdSchema).max(500).optional(),
      }),
    )
    .output(SubscribeResultSchema),

  /** Confirm a subscription via the token of its verification mail. */
  verifyStatusPageSubscription: proc({
    docs: {
      summary: "Confirm a subscription with the token from the verification email (public)",
      sideEffects: [
        "Marks the subscriber verified so it starts receiving updates.",
      ],
      notes: [
        "The token arrives by email only and does nothing else. Using it again is fine.",
        "Answers `ok: false` with reason `unknown` for a link that belongs to no subscription, and `closed` when the page no longer sends mails.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Consumes a one-time verification token delivered by email to the subscriber; the token is credential material that an operator never holds.",
    },
    operationType: "mutation",
    userType: "public",
    access: [statusPageAccess.published],
    instanceAccess: { by: "global" },
  })
    .input(z.object({ token: z.string().min(1).max(500) }))
    .output(SubscriptionLinkResultSchema),

  /** Unsubscribe via the token embedded in every email. */
  unsubscribeFromStatusPage: proc({
    docs: {
      summary: "Unsubscribe with the token embedded in every status email (public)",
      sideEffects: [
        "Removes the subscriber so it no longer receives updates.",
      ],
      notes: [
        "Works although the page has stopped offering subscriptions or public pages are switched off.",
        "Answers `ok: false` with reason `unknown` when the link belongs to no subscription, for example because it was used before.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Consumes the unsubscribe token embedded in subscriber emails (credential material); operators remove subscribers with {{tool:statuspage.deleteStatusPageSubscriber}}.",
    },
    operationType: "mutation",
    userType: "public",
    // No rule: the token is the authorization, so leaving stays possible after
    // public pages are switched off.
    access: [],
  })
    .input(z.object({ token: z.string().min(1).max(500) }))
    .output(SubscriptionLinkResultSchema),

  // ----- Subscriber admin (authenticated, global publication rule) -----

  /** List a page's email subscribers (admin). Global publication rule only. */
  listStatusPageSubscribers: proc({
    ai: {
      label: "List status page subscribers",
      effect: "read",
      description:
        "List the email subscribers of a status page with their verification state and scope. Find the page id with {{tool:statuspage.listStatusPages}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { by: "global" },
  })
    .input(z.object({ statusPageId: ResourceIdSchema }))
    .output(z.object({ subscribers: z.array(StatusPageSubscriberSchema) })),

  /** Remove a subscriber (admin). Global publication rule only. */
  deleteStatusPageSubscriber: proc({
    ai: {
      label: "Delete status page subscriber",
      effect: "destructive",
      names: {
        id: { noun: "subscriber", read: { procedure: "listStatusPageSubscribers", args: { statusPageId: "statusPageId" }, items: "subscribers", label: "{current.email}" } },
      },
      description:
        "Remove an email subscriber from a status page so they stop receiving updates. Find the subscriber id with {{tool:statuspage.listStatusPageSubscribers}}.",
    },
    userType: "authenticated",
    access: [statusPageAccess.publication],
    // Global-only on purpose: publishing to the internet is an admin decision,
    // not something a team grant on the page confers.
    instanceAccess: { by: "global" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ statusPageId: ResourceIdSchema, id: ResourceIdSchema }))
    .output(z.object({ deleted: z.boolean() })),
} as const;

export const StatusPageApi = createClientDefinition({ plugin: pluginMetadata, contract: statusPageContract });

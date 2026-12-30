import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type {
  SafeDatabase,
  RpcClient,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { withScopedTransaction } from "@checkstack/backend-api";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import {
  DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA,
  clampSubscriptionCategories,
  defaultSubscriptionCategories,
  clampSubscriptionSystemIds,
  type StatusPageLayout,
  type StatusPageSubscriber,
  type SubscribeResult,
  type SubscriptionLinkResult,
} from "@checkstack/status-page-common";
import * as schema from "./schema";
import { acceptsEmailSubscribers, effectivePublishedEnvironmentIds } from "./service";
import { pagePublicSystemLabels } from "./public-system-labels";
import { resolveSurfacedSystemIds } from "./scoped-systems";
import {
  statusPages,
  statusPageSentMails,
  statusPageSubscribers,
  statusPageVerifiedEmails,
} from "./schema";
import {
  SENT_MAILS_KEPT_DAYS,
  type Notice,
  type SubscriberMail,
  type SubscriberQueue,
} from "./subscriber-jobs";
import {
  publicPageUrl,
  subscriberUrls,
  type SubscriberMailer,
} from "./subscriber-mailer";
import type { WidgetResolveContext } from "@checkstack/status-page-backend-api";
import {
  subscriptionCategoryForSource,
  subscriptionCategoryIdOf,
  type WidgetTypeRegistry,
} from "./widget-registry";

type PublicMessage = { title: string; body: string };

/** The statuses a public message can be written about. */
const PublicMessageStatusSchema = z.enum(["healthy", "degraded", "unhealthy"]);

type Db = SafeDatabase<typeof schema>;

/** Do-not-resend window for a confirmation mail (anti email-bombing). */
const VERIFICATION_RESEND_COOLDOWN_MS = 5 * 60_000;

/**
 * Coarse per-PAGE quota on NEW subscribe attempts, on top of the per-(page,email)
 * cooldown. The per-(page,email) cooldown stops re-bombing ONE address; this caps
 * fan-out of verification emails to MANY attacker-chosen addresses for a single
 * page. Enforced by counting subscriber rows CREATED for the page within the
 * window, so it is DURABLE and identical on every pod (never process-local, which
 * would not hold under horizontal scale). The per-hour cap itself is configurable
 * per page (`emailSubscribersHourlyQuota`); a null column uses the default.
 */
const SUBSCRIBE_PAGE_WINDOW_MS = 60 * 60_000;

function newToken(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll(
    "-",
    "",
  );
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A mail to queue about a row just written, and what the row was before. */
interface PendingMail {
  mail: SubscriberMail;
  before: typeof statusPageSubscribers.$inferSelect | undefined;
}

/** What a subscriber hears about. `null` = everything. */
interface SubscriptionScope {
  categories: string[] | null;
  systemIds: string[] | null;
}

function sameIds(a: string[] | null, b: string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && new Set([...a, ...b]).size === new Set(a).size;
}

export interface SubscriberServiceDeps {
  db: Db;
  logger: Logger;
  mailer: SubscriberMailer;
  queue: SubscriberQueue;
  /** Public base URL for verification / unsubscribe links. */
  baseUrl: string;
  /** Widget-type registry, used to resolve a page's live event-feed scope. */
  registry: WidgetTypeRegistry;
  /**
   * Trusted service RPC client for the send-time scope resolution (the widget's
   * own `resolveScopedSystems` reads the catalog with it, exactly as the public
   * page resolve does).
   */
  rpcClient: RpcClient;
  /**
   * Whether anonymous visitors may read public pages. An admin switches public
   * pages off by revoking that rule, and then nothing is mailed about them.
   */
  isPublicAccessAllowed: () => Promise<boolean>;
}

/**
 * Anonymous email-subscriber management for status pages: double-opt-in
 * subscribe, verify, unsubscribe, admin list/remove, and incident fan-out.
 *
 * SECURITY: the public methods (`subscribe` / `verify` / `unsubscribe`) ALWAYS
 * resolve to a uniform `{ ok: true }` and never reveal whether a page, token, or
 * address exists - so they cannot enumerate pages or subscribers. Mails are
 * queue jobs, so the time an answer takes does not tell either.
 */
export class SubscriberService {
  constructor(private readonly deps: SubscriberServiceDeps) {}

  /**
   * True when a NEW subscriber row would exceed the page's rolling-hour quota.
   * Counted over durable rows so the cap is identical on every pod; the cap is the
   * page's configured quota (null -> platform default). Only gates NEW inserts;
   * re-activating an existing row is never quota-limited.
   */
  private async isOverHourlyQuota({
    tx,
    ...input
  }: {
    tx: Pick<Db, "select">;
    statusPageId: string;
    quota: number | null;
  }): Promise<boolean> {
    const quota = input.quota ?? DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA;
    const windowStart = new Date(Date.now() - SUBSCRIBE_PAGE_WINDOW_MS);
    const [recent] = await tx
      .select({ n: count() })
      .from(statusPageSubscribers)
      .where(
        and(
          eq(statusPageSubscribers.statusPageId, input.statusPageId),
          gte(statusPageSubscribers.createdAt, windowStart),
        ),
      );
    return (recent?.n ?? 0) >= quota;
  }

  /** True when the address has proven ownership on ANY page (global registry). */
  private async isEmailGloballyVerified({
    tx,
    email,
  }: {
    tx: Pick<Db, "select">;
    email: string;
  }): Promise<boolean> {
    const [row] = await tx
      .select({ id: statusPageVerifiedEmails.id })
      .from(statusPageVerifiedEmails)
      .where(eq(statusPageVerifiedEmails.email, email))
      .limit(1);
    return row !== undefined;
  }

  /** A memo-backed `cache` fn over the given memo map (shared per resolution). */
  private makeCache(
    memo: Map<string, Promise<unknown>>,
  ): WidgetResolveContext["cache"] {
    return <T,>({
      key,
      loader,
    }: {
      key: string;
      loader: () => Promise<T>;
    }): Promise<T> => {
      const existing = memo.get(key);
      if (existing) return existing as Promise<T>;
      const created = loader();
      memo.set(key, created);
      return created;
    };
  }

  /**
   * A fresh widget-resolve context with its own per-call memo so repeated catalog
   * reads (e.g. group expansion) are fetched once per resolution. `envIds`
   * carries the page's published-environment scope (undefined = all envs), so the
   * widget scope resolvers omit systems outside the selected environments.
   */
  private newResolveContext(envIds?: string[]): WidgetResolveContext {
    return {
      rpcClient: this.deps.rpcClient,
      cache: this.makeCache(new Map<string, Promise<unknown>>()),
      locale: "en",
      now: new Date(),
      publishedEnvironmentIds: envIds,
    };
  }

  /**
   * The scope the caller asked for. An explicit list is clamped: categories to
   * valid values, systemIds to the systems the page CURRENTLY surfaces (else
   * "all", as `null`). The systemIds clamp uses the SAME live scope resolution
   * the fan-out uses, so a subscriber can never restrict to a system the page
   * never emails about, and a hidden system is silently dropped (no
   * enumeration). An omitted field stays `undefined`.
   */
  private async clampRequestedScope(input: {
    slug: string;
    publishedLayout: StatusPageLayout;
    publishedEnvironmentIds?: string[];
    categories?: string[];
    systemIds?: string[];
  }): Promise<Partial<SubscriptionScope>> {
    const categories =
      input.categories === undefined
        ? undefined
        : clampSubscriptionCategories({
            raw: input.categories,
            available: this.deps.registry.listSubscriptionCategories(),
          });

    if (input.systemIds === undefined) return { categories };
    if (input.systemIds.length === 0) return { categories, systemIds: null };
    const surfaced = await resolveSurfacedSystemIds({
      layout: input.publishedLayout,
      registry: this.deps.registry,
      ctx: this.newResolveContext(input.publishedEnvironmentIds),
      logger: this.deps.logger,
      slug: input.slug,
    });
    return {
      categories,
      systemIds: clampSubscriptionSystemIds({
        requested: input.systemIds,
        surfaced,
      }),
    };
  }

  /**
   * The scope to store: an explicit request wins; an omitted field PRESERVES the
   * existing row's value on a re-subscribe (so a legacy `null` = "everything" is
   * not silently narrowed), or falls back to the defaults for a new one.
   */
  private mergeScope({
    requested,
    existing,
  }: {
    requested: Partial<SubscriptionScope>;
    existing: SubscriptionScope | undefined;
  }): SubscriptionScope {
    let { categories, systemIds } = requested;
    if (categories === undefined) {
      categories = existing
        ? existing.categories
        : defaultSubscriptionCategories({
            available: this.deps.registry.listSubscriptionCategories(),
          });
    }
    if (systemIds === undefined) {
      systemIds = existing ? existing.systemIds : null;
    }
    return { categories, systemIds };
  }

  /**
   * Subscribe an address. Idempotent per (page, email). Always resolves
   * `{ ok: true }` regardless of page existence / prior state (enumeration guard).
   *
   * Three flows, decided by the page's `emailVerificationRequired`, then by the
   * global verified-email registry:
   *  - Page does NOT require verification -> create the row ACTIVE, no email, no
   *    registry read/write (the operator's deliberate trust choice).
   *  - Page requires verification AND the address is already globally verified ->
   *    create the row ACTIVE immediately + send a COURTESY email (with a one-click
   *    unsubscribe) so a malicious add is always caught. No verification email.
   *  - Otherwise -> create the row PENDING + send the verification email
   *    (respecting the per-(page,email) resend cooldown).
   *
   * An address that is already active keeps its scope until the change is
   * confirmed through a mailed link, on every page: whoever types an address
   * here has not shown that it is theirs.
   *
   * The per-page hourly quota gates every NEW row; the mandatory unsubscribe link
   * rides every email; a page with subscriptions disabled fails closed.
   */
  async subscribe(input: {
    slug: string;
    email: string;
    /** Update categories to opt into; clamped to valid values, defaults applied. */
    categories?: string[];
    /** Systems to restrict to; clamped to what the page surfaces (else "all"). */
    systemIds?: string[];
  }): Promise<SubscribeResult> {
    const email = input.email.trim().toLowerCase();
    // Only published, public pages that OPTED IN accept subscriptions. A miss
    // (or opt-out) still returns ok (constant outcome) so a prober cannot tell
    // a page apart from a typo or a disabled page (fail closed, no leak).
    const [page] = await this.deps.db
      .select({
        id: statusPages.id,
        slug: statusPages.slug,
        title: statusPages.title,
        publishedLayout: statusPages.publishedLayout,
        publishedEnvironmentIds: statusPages.publishedEnvironmentIds,
        emailSubscriptionsEnabled: statusPages.emailSubscriptionsEnabled,
        emailSubscribersHourlyQuota: statusPages.emailSubscribersHourlyQuota,
        emailVerificationRequired: statusPages.emailVerificationRequired,
        visibility: statusPages.visibility,
      })
      .from(statusPages)
      .where(eq(statusPages.slug, input.slug))
      .limit(1);
    if (
      !page ||
      page.publishedLayout === null ||
      !acceptsEmailSubscribers(page)
    ) {
      return { ok: true };
    }

    // The live scope lookup calls other services: it happens before the lock.
    const requested = await this.clampRequestedScope({
      slug: page.slug,
      publishedLayout: page.publishedLayout,
      publishedEnvironmentIds: effectivePublishedEnvironmentIds(page),
      categories: input.categories,
      systemIds: input.systemIds,
    });

    // One subscription of a page at a time, on every pod: the quota count, the
    // lookup of the address and the write see each other's result.
    const outcome = await this.deps.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`status-page.subscribe:${page.id}`}))`,
      );
      return this.writeSubscription({ tx, page, email, requested });
    });
    if (outcome === "tryLater") return { ok: false, reason: "tryLater" };
    // Queued after the commit, so the worker finds the row.
    if (outcome) await this.enqueueOrUndo(outcome);
    return { ok: true };
  }

  /**
   * The database half of {@link subscribe}. Returns the mail to queue, nothing
   * when there is none, or "tryLater" when the page's quota is used up.
   */
  private async writeSubscription({
    tx,
    page,
    email,
    requested,
  }: {
    tx: Tx;
    page: {
      id: string;
      emailSubscribersHourlyQuota: number | null;
      emailVerificationRequired: boolean;
    };
    email: string;
    requested: Partial<SubscriptionScope>;
  }): Promise<PendingMail | "tryLater" | undefined> {
    // Asked before the address is looked up, so the answer is the same for a
    // new address and one that is already subscribed.
    if (
      await this.isOverHourlyQuota({
        tx,
        statusPageId: page.id,
        quota: page.emailSubscribersHourlyQuota,
      })
    ) {
      return "tryLater";
    }

    const [existing] = await tx
      .select()
      .from(statusPageSubscribers)
      .where(
        and(
          eq(statusPageSubscribers.statusPageId, page.id),
          eq(statusPageSubscribers.email, email),
        ),
      )
      .limit(1);

    const scope = this.mergeScope({ requested, existing });

    if (existing?.verified) {
      return this.requestScopeChange({ tx, existing, scope });
    }

    const unsubscribeToken = existing?.unsubscribeToken ?? newToken("unsub");
    const now = new Date();

    // Decide whether this subscription becomes ACTIVE immediately (no
    // verification email): either the page opted out of verification, or the
    // address is already globally proven.
    const globallyVerified =
      page.emailVerificationRequired &&
      (await this.isEmailGloballyVerified({ tx, email }));
    const activateImmediately =
      !page.emailVerificationRequired || globallyVerified;

    if (activateImmediately) {
      const activated = {
        verified: true,
        verifiedAt: now,
        verificationToken: null,
        ...scope,
      };
      const [row] = await (existing
        ? tx
            .update(statusPageSubscribers)
            .set(activated)
            .where(eq(statusPageSubscribers.id, existing.id))
            .returning({ id: statusPageSubscribers.id })
        : tx
            .insert(statusPageSubscribers)
            .values({ statusPageId: page.id, email, unsubscribeToken, ...activated })
            .returning({ id: statusPageSubscribers.id }));
      // Verification-required page reached here => the address was already
      // globally proven: always tell the owner (courtesy) so a malicious add is
      // caught. An opt-out page sends NOTHING (the operator's trust choice).
      return globallyVerified && row
        ? { mail: { kind: "welcome", subscriberId: row.id }, before: existing }
        : undefined;
    }

    // Verification required and the address is NOT yet proven: pending row +
    // verification email (respecting the resend cooldown).
    const verificationToken = newToken("verify");
    if (existing) {
      const age = Date.now() - existing.createdAt.getTime();
      if (age < VERIFICATION_RESEND_COOLDOWN_MS) return undefined;
    }
    const [pending] = await (existing
      ? tx
          .update(statusPageSubscribers)
          .set({ verificationToken, createdAt: now, ...scope })
          .where(eq(statusPageSubscribers.id, existing.id))
          .returning({ id: statusPageSubscribers.id })
      : tx
          .insert(statusPageSubscribers)
          .values({
            statusPageId: page.id,
            email,
            verificationToken,
            unsubscribeToken,
            verified: false,
            ...scope,
          })
          .returning({ id: statusPageSubscribers.id }));
    return pending
      ? { mail: { kind: "confirm", subscriberId: pending.id }, before: existing }
      : undefined;
  }

  /**
   * Queue the mail about a row that was just written. When that fails the row
   * goes back to what it was (`before`; none = it is new), so trying again is
   * not taken for a repeat and sends the mail.
   */
  private async enqueueOrUndo({ mail, before }: PendingMail): Promise<void> {
    try {
      await this.deps.queue.enqueueMail({ mail });
    } catch (error) {
      const isRow = eq(statusPageSubscribers.id, mail.subscriberId);
      try {
        await (before
          ? this.deps.db.update(statusPageSubscribers).set(before).where(isRow)
          : this.deps.db.delete(statusPageSubscribers).where(isRow));
      } catch (undoError) {
        this.deps.logger.error(
          `Could not take back a subscription whose mail was not queued: ${extractErrorMessage(undoError)}`,
        );
      }
      throw error;
    }
  }

  /**
   * Remember the scope somebody asked for and mail the link that applies it.
   * Asking again within the cooldown changes nothing.
   */
  private async requestScopeChange({
    tx,
    existing,
    scope,
  }: {
    tx: Pick<Db, "update">;
    existing: typeof statusPageSubscribers.$inferSelect;
    scope: SubscriptionScope;
  }): Promise<PendingMail | undefined> {
    if (
      sameIds(existing.categories, scope.categories) &&
      sameIds(existing.systemIds, scope.systemIds)
    ) {
      return;
    }
    const askedAt = existing.scopeChangeRequestedAt?.getTime() ?? 0;
    if (Date.now() - askedAt < VERIFICATION_RESEND_COOLDOWN_MS) return;
    await tx
      .update(statusPageSubscribers)
      .set({
        scopeChangeToken: newToken("change"),
        scopeChangeCategories: scope.categories,
        scopeChangeSystemIds: scope.systemIds,
        scopeChangeRequestedAt: new Date(),
      })
      .where(eq(statusPageSubscribers.id, existing.id));
    return {
      mail: { kind: "change", subscriberId: existing.id },
      before: existing,
    };
  }

  /** What a scope means, for the mail that asks to confirm it. */
  private describeScope({ categories, systemIds }: SubscriptionScope): string {
    const labels = new Map(
      this.deps.registry
        .listSubscriptionCategories()
        .map(({ id, label }) => [id, label] as const),
    );
    const kinds = categories
      ? categories.flatMap((id) => labels.get(id) ?? []).join(", ")
      : "everything";
    const systems =
      systemIds && systemIds.length > 0
        ? countLabel({ count: systemIds.length, singular: "selected system" })
        : "all systems on the page";
    return `- Updates about: ${kinds || "nothing"}\n- Systems: ${systems}`;
  }

  /**
   * Send one mail (a queue job). It is built from what the row says NOW, so a
   * subscriber who left, a page that stopped mailing and a link that was already
   * used get none. Throws when the mail did not go out.
   */
  async sendMail({ mail }: { mail: SubscriberMail }): Promise<void> {
    const [row] = await this.deps.db
      .select({
        subscriber: statusPageSubscribers,
        slug: statusPages.slug,
        title: statusPages.title,
        visibility: statusPages.visibility,
        emailSubscriptionsEnabled: statusPages.emailSubscriptionsEnabled,
      })
      .from(statusPageSubscribers)
      .innerJoin(statusPages, eq(statusPages.id, statusPageSubscribers.statusPageId))
      .where(eq(statusPageSubscribers.id, mail.subscriberId))
      .limit(1);
    if (!row || !acceptsEmailSubscribers(row)) return;
    if (!(await this.deps.isPublicAccessAllowed())) return;
    const { subscriber } = row;
    const urls = (token: string) =>
      subscriberUrls({
        baseUrl: this.deps.baseUrl,
        slug: row.slug,
        verificationToken: token,
        unsubscribeToken: subscriber.unsubscribeToken,
      });
    const send = ({ subject, body }: { subject: string; body: string }) =>
      this.deps.mailer.sendRaw({
        to: subscriber.email,
        subject,
        body,
        unsubscribeUrl: urls("").unsubscribeUrl,
      });

    switch (mail.kind) {
      case "update": {
        if (!subscriber.verified) return;
        const key = { deliveryKey: mail.deliveryKey, subscriberId: subscriber.id };
        const [already] = await this.deps.db
          .select({ sentAt: statusPageSentMails.sentAt })
          .from(statusPageSentMails)
          .where(
            and(
              eq(statusPageSentMails.deliveryKey, key.deliveryKey),
              eq(statusPageSentMails.subscriberId, key.subscriberId),
            ),
          )
          .limit(1);
        if (already) return;
        await send({ subject: mail.title, body: mail.body });
        await this.deps.db.insert(statusPageSentMails).values(key).onConflictDoNothing();
        return;
      }
      case "confirm": {
        if (subscriber.verified || !subscriber.verificationToken) return;
        await send({
          subject: "Confirm your status page subscription",
          body:
            `Confirm your subscription to the status updates of ${row.title} by opening this link:\n\n` +
            `${urls(subscriber.verificationToken).verifyUrl}\n\n` +
            `You will get:\n\n${this.describeScope(subscriber)}`,
        });
        return;
      }
      case "change": {
        if (!subscriber.scopeChangeToken) return;
        const wanted = {
          categories: subscriber.scopeChangeCategories,
          systemIds: subscriber.scopeChangeSystemIds,
        };
        await send({
          subject: "Confirm the change to your status page subscription",
          body:
            `Somebody asked to change which status updates of ${row.title} you get. ` +
            `This would be the new choice:\n\n${this.describeScope(wanted)}\n\n` +
            `Open this link to change it:\n\n${urls(subscriber.scopeChangeToken).verifyUrl}\n\n` +
            "If this wasn't you, ignore this mail. Your subscription stays as it is.",
        });
        return;
      }
      case "welcome": {
        if (!subscriber.verified) return;
        await send({
          subject: `You were subscribed to ${row.title} status updates`,
          body:
            `You were subscribed to ${row.title} status updates because this ` +
            "address has already been verified on our status pages. If this " +
            "wasn't you, unsubscribe using the link below.",
        });
        return;
      }
    }
  }

  /** Forget who got notifications nobody retries anymore. */
  async pruneSentMails(): Promise<void> {
    const before = new Date(Date.now() - SENT_MAILS_KEPT_DAYS * 24 * 60 * 60_000);
    await this.deps.db
      .delete(statusPageSentMails)
      .where(lt(statusPageSentMails.sentAt, before));
  }

  /**
   * Confirm a subscription by the token of its verification mail.
   *
   * Beyond flipping this row to verified, it (1) UPSERTS the address into the
   * platform-global verified-email registry (proving ownership once, for all
   * pages), and (2) activates any OTHER pending rows for the SAME address in one
   * update, so a user who subscribed to several pages before clicking does not
   * have to confirm each - and no extra email goes out (those were self-initiated
   * and already received their own verification mail).
   *
   * Idempotent: the token stays on the row, so opening the link twice (or after
   * a mail scanner opened it) says "confirmed" again. It can do nothing but
   * confirm an address that is still subscribed.
   *
   * A failure of the database is thrown, so the page never claims a success
   * that did not happen.
   */
  async verify(input: { token: string }): Promise<SubscriptionLinkResult> {
    // All four steps are pure db with no email between them, so the token
    // lookup, page check, sibling activation, and global-registry upsert share
    // ONE scoped transaction (single SET LOCAL search_path).
    return withScopedTransaction({
      db: this.deps.db,
      run: async (tx): Promise<SubscriptionLinkResult> => {
        const [sub] = await tx
          .select({
            email: statusPageSubscribers.email,
            verified: statusPageSubscribers.verified,
            visibility: statusPages.visibility,
            emailSubscriptionsEnabled: statusPages.emailSubscriptionsEnabled,
          })
          .from(statusPageSubscribers)
          .innerJoin(
            statusPages,
            eq(statusPages.id, statusPageSubscribers.statusPageId),
          )
          .where(eq(statusPageSubscribers.verificationToken, input.token))
          .limit(1);
        if (!sub) return this.applyScopeChange({ tx, token: input.token });
        if (!acceptsEmailSubscribers(sub)) return { ok: false, reason: "closed" };
        if (sub.verified) return { ok: true };
        const now = new Date();
        // Activate THIS row plus every other still-pending row for the same
        // address (global-once confirmation). A single update covers both.
        await tx
          .update(statusPageSubscribers)
          .set({ verified: true, verifiedAt: now })
          .where(
            and(
              eq(statusPageSubscribers.email, sub.email),
              eq(statusPageSubscribers.verified, false),
            ),
          );
        // Register global ownership of the address. Idempotent: keep the
        // earliest verifiedAt on a repeat confirmation.
        await tx
          .insert(statusPageVerifiedEmails)
          .values({ email: sub.email, verifiedAt: now })
          .onConflictDoNothing({ target: statusPageVerifiedEmails.email });
        return { ok: true };
      },
    });
  }

  /**
   * Apply the scope change its mailed link confirms. The token stays, so a
   * second click says "confirmed" too.
   */
  private async applyScopeChange({
    tx,
    token,
  }: {
    tx: Pick<Db, "select" | "update">;
    token: string;
  }): Promise<SubscriptionLinkResult> {
    const [change] = await tx
      .select({
        id: statusPageSubscribers.id,
        categories: statusPageSubscribers.scopeChangeCategories,
        systemIds: statusPageSubscribers.scopeChangeSystemIds,
        visibility: statusPages.visibility,
        emailSubscriptionsEnabled: statusPages.emailSubscriptionsEnabled,
      })
      .from(statusPageSubscribers)
      .innerJoin(statusPages, eq(statusPages.id, statusPageSubscribers.statusPageId))
      .where(eq(statusPageSubscribers.scopeChangeToken, token))
      .limit(1);
    if (!change) return { ok: false, reason: "unknown" };
    if (!acceptsEmailSubscribers(change)) return { ok: false, reason: "closed" };
    await tx
      .update(statusPageSubscribers)
      .set({ categories: change.categories, systemIds: change.systemIds })
      .where(eq(statusPageSubscribers.id, change.id));
    return { ok: true };
  }

  /**
   * Remove a subscription by its unsubscribe token. Works whatever the page's
   * settings are: leaving must always be possible. A failure of the database is
   * thrown, so nobody is told "unsubscribed" while mails keep coming.
   */
  async unsubscribe(input: { token: string }): Promise<SubscriptionLinkResult> {
    const removed = await this.deps.db
      .delete(statusPageSubscribers)
      .where(eq(statusPageSubscribers.unsubscribeToken, input.token))
      .returning({ id: statusPageSubscribers.id });
    return removed.length > 0 ? { ok: true } : { ok: false, reason: "unknown" };
  }

  /** Admin: list a page's subscribers (tokens never exposed). */
  async list(input: { statusPageId: string }): Promise<StatusPageSubscriber[]> {
    const rows = await this.deps.db
      .select()
      .from(statusPageSubscribers)
      .where(eq(statusPageSubscribers.statusPageId, input.statusPageId));
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      verified: r.verified,
      createdAt: r.createdAt.toISOString(),
      verifiedAt: r.verifiedAt ? r.verifiedAt.toISOString() : null,
      // NULL categories = legacy row that receives every category; expose as-is
      // so the admin can see "All" vs a specific opt-in. A stored id whose
      // owning plugin is no longer installed is kept (it just matches nothing).
      categories: r.categories ?? null,
      systemIds: r.systemIds ?? null,
    }));
  }

  /** Admin: remove one subscriber, scoped to its owning page. */
  async remove(input: {
    statusPageId: string;
    id: string;
  }): Promise<boolean> {
    const deleted = await this.deps.db
      .delete(statusPageSubscribers)
      .where(
        and(
          eq(statusPageSubscribers.id, input.id),
          eq(statusPageSubscribers.statusPageId, input.statusPageId),
        ),
      )
      .returning({ id: statusPageSubscribers.id });
    return deleted.length > 0;
  }

  /**
   * Delete every subscriber of a page (defense-in-depth reconcile on page
   * deletion). The FK is `ON DELETE CASCADE`, so removing the page row already
   * removes these; calling this explicitly in the delete handler makes the intent
   * clear and invalidates all pending verify/unsubscribe tokens by removing the
   * rows that carry them.
   */
  async removeAllForPage(statusPageId: string): Promise<number> {
    const deleted = await this.deps.db
      .delete(statusPageSubscribers)
      .where(eq(statusPageSubscribers.statusPageId, statusPageId))
      .returning({ id: statusPageSubscribers.id });
    return deleted.length;
  }

  /**
   * Reconcile subscriber filters with a deleted catalog system.
   *
   * `system_ids` is a narrowing filter where NULL or EMPTY means "all systems
   * the page surfaces". So stripping the dead id from a filter that named ONLY
   * that system must NOT leave an empty list: that would silently widen the
   * subscription to every system, emailing someone about things they never
   * asked for. The subscription's one subject is gone, so the row is deleted
   * (an unsubscribe: the email address is dropped from that page, no tokens
   * outlive it). A filter that also named other systems just loses the dead id.
   *
   * Idempotent, so a retried once-per-cluster delivery is harmless.
   */
  async removeSystemReferences({
    systemId,
  }: {
    systemId: string;
  }): Promise<{ narrowed: number; removed: number }> {
    return withScopedTransaction({
      db: this.deps.db,
      run: async (tx) => {
        // A requested change that names the system is dropped: applying it later
        // would bring the id back, and without it the request means something else.
        await tx
          .update(statusPageSubscribers)
          .set({
            scopeChangeToken: null,
            scopeChangeCategories: null,
            scopeChangeSystemIds: null,
          })
          .where(sql`${systemId} = ANY(${statusPageSubscribers.scopeChangeSystemIds})`);
        // Delete first: a row whose filter is exactly the deleted system(s).
        const removed = await tx
          .delete(statusPageSubscribers)
          .where(
            and(
              sql`${systemId} = ANY(${statusPageSubscribers.systemIds})`,
              sql`cardinality(array_remove(${statusPageSubscribers.systemIds}, ${systemId})) = 0`,
            ),
          )
          .returning({ id: statusPageSubscribers.id });
        const narrowed = await tx
          .update(statusPageSubscribers)
          .set({
            systemIds: sql`array_remove(${statusPageSubscribers.systemIds}, ${systemId})`,
          })
          .where(sql`${systemId} = ANY(${statusPageSubscribers.systemIds})`)
          .returning({ id: statusPageSubscribers.id });
        return { narrowed: narrowed.length, removed: removed.length };
      },
    });
  }

  /**
   * Fan a notification (incident / maintenance / health) out to the VERIFIED
   * email subscribers of every PUBLISHED, public, email-ENABLED page that
   * CURRENTLY surfaces at least one of the affected systems through a widget OF
   * THE NOTIFICATION'S OWN CATEGORY.
   *
   * SEND-TIME SCOPING IS THE PRIVACY BOUNDARY, and it is SINGLE-SOURCE: for each
   * page we ask every event-feed widget for its CURRENT effective system scope
   * via the widget's own `resolveScopedSystems`, which expands catalog groups
   * from the SAME live source (`listGroups`) the widget renders from. So the
   * fan-out can never over- or under-deliver relative to what the page actually
   * shows: a removed system, disabled page, emptied/removed widget, changed group
   * membership, or deleted page is honored by construction, never off a stale
   * snapshot or a parallel copy of group membership. status-page-backend never
   * imports the catalog - the owning domain plugin supplies the expansion.
   *
   * Two further gates make delivery reflect exactly what the author chose:
   *  - PER-CATEGORY: only widgets whose `subscriptionCategory` matches the
   *    notification contribute to the surfaced set, so a health change reaches a
   *    page only through a HEALTH widget that shows the system - never because an
   *    unrelated incident widget happens to list it. A source WITHOUT a category
   *    (an anomaly, an SLO) reaches no subscriber: no page shows it, and its
   *    text is written for signed-in people.
   *  - PER-ENVIRONMENT ORIGIN: when the notification carries an
   *    `originEnvironmentId` (a per-environment health transition), a page that
   *    publishes a specific environment set is skipped unless it publishes that
   *    environment - so a change in an unpublished environment (e.g.
   *    `development`) never reaches the page's subscribers.
   *
   * It queues one mail per subscriber and returns how many. Running it again for
   * the same `deliveryKey` mails nobody twice, so it throws when a widget could
   * not say which systems it shows: the queue then asks again.
   */
  async notifyForSystems(event: Notice): Promise<number> {
    if (event.systemIds.length === 0) return 0;
    const affected = new Set(event.systemIds);

    // The subscriber-facing category this notification maps to: a scoped
    // subscriber only receives its opted-in categories; a legacy (NULL
    // categories) subscriber receives every category.
    const category = subscriptionCategoryForSource({
      categories: this.deps.registry.listSubscriptionCategories(),
      sourcePluginId: event.sourcePluginId,
    });
    if (category === null) return 0;
    if (!(await this.deps.isPublicAccessAllowed())) return 0;

    const pages = await this.deps.db
      .select({
        id: statusPages.id,
        slug: statusPages.slug,
        publishedLayout: statusPages.publishedLayout,
        publishedEnvironmentIds: statusPages.publishedEnvironmentIds,
        visibility: statusPages.visibility,
        emailSubscriptionsEnabled: statusPages.emailSubscriptionsEnabled,
        customDomain: statusPages.customDomain,
        customDomainVerifiedAt: statusPages.customDomainVerifiedAt,
      })
      .from(statusPages);

    // One memo for the WHOLE fan-out: the widget scope resolvers read the catalog
    // (e.g. listGroups) through this cache, so the fan-out issues a single catalog
    // fetch shared across every page instead of one per page. Per-page env scope
    // is applied via a per-page ctx that shares this cache (env-visible-system
    // lookups are cache-keyed by their env set, so same-env pages still share).
    const memo = new Map<string, Promise<unknown>>();
    const cache = this.makeCache(memo);

    let queued = 0;
    let unresolved = 0;
    for (const page of pages) {
      if (
        page.visibility !== "public" ||
        !page.publishedLayout ||
        !page.emailSubscriptionsEnabled
      ) {
        continue;
      }
      const pubEnvs = effectivePublishedEnvironmentIds(page);
      // Origin-environment gate: a per-environment health change must not reach a
      // page that does not publish that environment. A page publishing ALL
      // environments (pubEnvs undefined) and any env-less source (no
      // originEnvironmentId) skip this gate and behave as before.
      if (
        event.originEnvironmentId &&
        pubEnvs &&
        !pubEnvs.includes(event.originEnvironmentId)
      ) {
        continue;
      }
      const ctx: WidgetResolveContext = {
        rpcClient: this.deps.rpcClient,
        cache,
        locale: "en",
        now: new Date(),
        publishedEnvironmentIds: pubEnvs,
        publicSystemLabels: pagePublicSystemLabels({
          layout: page.publishedLayout,
          registry: this.deps.registry,
        }),
      };
      // The affected systems this page CURRENTLY surfaces through its event-feed
      // widgets (affected ∩ surfaced), resolved from each widget's own live scope
      // (fail CLOSED: a resolver error contributes nothing). This intersection is
      // the privacy boundary used by BOTH the page gate and every per-subscriber
      // system filter, so a subscriber can never be emailed about a system the
      // page no longer surfaces (e.g. one removed from the layout after they
      // scoped to it).
      const surfacedAffected = new Set<string>();
      const publicMessages = new Map<string, PublicMessage>();
      let hasPublicMessage = false;
      for (const block of page.publishedLayout) {
        const widget = this.deps.registry.get(block.type);
        if (!widget?.resolveScopedSystems) continue;
        // Per-category scoping: a categorized notification is surfaced ONLY by
        // widgets of its own category (a health change through a health widget,
        // an incident through an incident widget).
        if (subscriptionCategoryIdOf({ widget }) !== category) continue;
        const { publicMessage } = widget.subscriptionCategory ?? {};
        if (publicMessage) hasPublicMessage = true;
        try {
          const scope = await widget.resolveScopedSystems({
            config: block.config,
            ctx,
          });
          for (const id of affected) {
            if (scope.has(id)) surfacedAffected.add(id);
          }
          if (!publicMessage) continue;
          const named = await widget.resolveScopedSystemsDetailed?.({
            config: block.config,
            ctx,
          });
          for (const { id, name } of named ?? []) {
            const status = PublicMessageStatusSchema.safeParse(
              event.systemStatuses?.[id],
            );
            if (!affected.has(id) || publicMessages.has(id) || !status.success) {
              continue;
            }
            publicMessages.set(
              id,
              publicMessage({ systemName: name, status: status.data }),
            );
          }
        } catch (error) {
          unresolved += 1;
          this.deps.logger.warn("status-page fan-out scope resolve failed", {
            slug: page.slug,
            blockType: block.type,
            error: extractErrorMessage(error),
          });
        }
      }
      // Page gate: nothing affected is currently surfaced -> no email.
      if (surfacedAffected.size === 0) continue;

      const subs = await this.deps.db
        .select()
        .from(statusPageSubscribers)
        .where(
          and(
            eq(statusPageSubscribers.statusPageId, page.id),
            eq(statusPageSubscribers.verified, true),
          ),
        );
      for (const sub of subs) {
        // Per-subscriber CATEGORY scope: a non-null categories list must include
        // this notification's category. NULL categories = legacy "everything".
        if (sub.categories && !sub.categories.includes(category)) continue;
        // Per-subscriber SYSTEM scope: a non-empty systemIds list must intersect
        // the systems this event affects AND the page currently surfaces
        // (`surfacedAffected`), NOT the raw affected set - so a subscriber scoped
        // to a system the page no longer surfaces is never emailed about it.
        // NULL/empty = all systems the page surfaces.
        const systemIds = [...surfacedAffected].filter(
          (id) => !sub.systemIds?.length || sub.systemIds.includes(id),
        );
        if (systemIds.length === 0) continue;
        // With a public wording the operators' text and link stay inside, also
        // when no message could be built for a system. Each system is a mail of
        // its own, so it needs a key of its own.
        const messages = hasPublicMessage
          ? systemIds.flatMap((id) => {
              const message = publicMessages.get(id);
              return message
                ? [{ ...message, deliveryKey: `${event.deliveryKey}:${id}` }]
                : [];
            })
          : [{ title: event.title, body: event.body, deliveryKey: event.deliveryKey }];
        // The link of the notification itself leads into the signed-in app.
        const link = publicPageUrl({ baseUrl: this.deps.baseUrl, page });
        for (const { title, body, deliveryKey } of messages) {
          await this.deps.queue.enqueueMail({
            mail: {
              kind: "update",
              subscriberId: sub.id,
              deliveryKey,
              title,
              body: `${body}\n\n[View the status page](${link})`,
            },
          });
          queued += 1;
        }
      }
    }
    if (unresolved > 0) {
      throw new Error(
        `${countLabel({ count: unresolved, singular: "block" })} could not say which systems they show, so some subscribers may not know yet`,
      );
    }
    return queued;
  }
}

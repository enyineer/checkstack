import { Versioned } from "@checkstack/common";
/**
 * Integration tests for status-page subscriber flows against a REAL Postgres:
 * reconcile-on-deletion, the per-page hourly quota, and the email-verification
 * model (per-page opt-out + the platform-global verified-email registry).
 *
 * Gated on CHECKSTACK_IT so it runs in CI (shared compose Postgres) and is
 * skipped in the default `bun test` run, matching the other *.it.test.ts here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { z } from "zod";
import type { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA } from "@checkstack/status-page-common";
import * as schema from "./schema";
import { SubscriberService } from "./subscriber-service";
import type { SubscriberMailer } from "./subscriber-mailer";
import type {
  RegisteredWidgetType,
  WidgetTypeRegistry,
} from "./widget-registry";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const feedLayout = [{ id: "b1", type: "test.feed", config: {} }];

/** Whether anonymous visitors may read public pages. */
let publicAccess = true;

const noopLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

interface SentEmail {
  to: string;
  subject: string;
  body: string;
  unsubscribeUrl: string;
}
// Capturing mailer so tests can assert which emails (verification vs courtesy vs
// none) were sent. Reset in beforeEach.
const sentEmails: SentEmail[] = [];
const failingFor = new Set<string>();
let queueIsDown = false;
const capturingMailer: SubscriberMailer = {
  sendRaw: async (m) => {
    if (failingFor.has(m.to)) throw new Error("mailbox is busy");
    sentEmails.push(m);
  },
};

let testDb: TestDb<typeof schema>;
let pool: Pool;
let db: SafeDatabase<typeof schema>;
let service: SubscriberService;

const ALL_CATEGORIES = [
    { id: "incident.incident", label: "Incidents", defaultEnabled: true, ownerPluginId: "incident" },
    { id: "maintenance.maintenance", label: "Maintenance", defaultEnabled: true, ownerPluginId: "maintenance" },
    { id: "healthcheck.health", label: "Health", defaultEnabled: false, ownerPluginId: "healthcheck" },
  ];

const inertRegistry: WidgetTypeRegistry = {
  register: () => {},
  listSubscriptionCategories: () => ALL_CATEGORIES,
  get: () => undefined,
  list: () => [],
};

/** A widget whose live scope is a fixed set, standing in for the event feeds. */
function scopeRegistry(scope: string[]): WidgetTypeRegistry {
  const widget: RegisteredWidgetType = {
    id: "feed",
    qualifiedId: "test.feed",
    ownerPluginId: "incident",
    label: "Feed",
    description: "",
    category: "Events",
    // Stands in for an incident event feed: the fan-out per-category gate only
    // surfaces a widget whose subscriptionCategory matches the notification's
    // source category, and the sole notifyForSystems test fans out an incident.
    subscriptionCategory: { id: "incident", label: "Incidents" },
    binding: "systems",
    dtoVersion: 1,
    config: new Versioned({ version: 1, schema: z.unknown() }),
    dtoSchema: z.object({}),
    boundResources: () => [],
    resolvePublic: async () => ({}),
    resolveScopedSystems: async () => new Set(scope),
  };
  const map = new Map([[widget.qualifiedId, widget]]);
  return {
    register: () => {},
    get: (id) => map.get(id),
    list: () => [...map.values()],
    listSubscriptionCategories: () => ALL_CATEGORIES,
  };
}

function makeService(registry: WidgetTypeRegistry): SubscriberService {
  const service: SubscriberService = new SubscriberService({
    isPublicAccessAllowed: async () => publicAccess,
    db,
    logger: noopLogger,
    mailer: capturingMailer,
    // Stands in for the queue worker: every mail is tried once, at once.
    queue: {
      enqueueNotice: async () => {},
      enqueueMail: async ({ mail }) => {
        if (queueIsDown) throw new Error("queue is down");
        await service.sendMail({ mail }).catch(() => {});
      },
    },
    baseUrl: "https://example.com",
    registry,
    rpcClient: { forPlugin: () => ({}) as never },
  });
  return service;
}

async function insertPage(
  id: string,
  opts: {
    enabled?: boolean;
    quota?: number | null;
    verificationRequired?: boolean;
    publishedLayout?: unknown[];
  } = {},
): Promise<void> {
  await pool.query(
    `INSERT INTO status_pages
       (id, slug, title, email_subscriptions_enabled, email_subscribers_hourly_quota,
        email_verification_required, published_layout)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      id,
      `slug-${id}`,
      `Page ${id}`,
      opts.enabled ?? false,
      opts.quota ?? null,
      opts.verificationRequired ?? true,
      JSON.stringify(opts.publishedLayout ?? []),
    ],
  );
}

async function insertSubscriber(row: {
  id: string;
  pageId: string;
  email: string;
  verified?: boolean;
}): Promise<void> {
  await pool.query(
    `INSERT INTO status_page_subscribers
       (id, status_page_id, email, unsubscribe_token, verified)
     VALUES ($1, $2, $3, $4, $5)`,
    [row.id, row.pageId, row.email, `unsub-${row.id}`, row.verified ?? true],
  );
}

async function seedGlobalVerified(email: string): Promise<void> {
  await pool.query(
    `INSERT INTO status_page_verified_emails (id, email) VALUES ($1, $2)`,
    [`gv-${email}`, email],
  );
}

async function getSubscriber(
  pageId: string,
  email: string,
): Promise<
  | {
      verified: boolean;
      verificationToken: string | null;
      categories: string[] | null;
      systemIds: string[] | null;
    }
  | undefined
> {
  const res = await pool.query(
    `SELECT verified, verification_token, categories, system_ids
       FROM status_page_subscribers
       WHERE status_page_id = $1 AND email = $2`,
    [pageId, email],
  );
  const row = res.rows[0];
  if (!row) return undefined;
  return {
    verified: row.verified,
    verificationToken: row.verification_token,
    categories: row.categories,
    systemIds: row.system_ids,
  };
}

async function subscriberCount(pageId: string): Promise<number> {
  const res = await pool.query(
    `SELECT count(*)::int AS n FROM status_page_subscribers WHERE status_page_id = $1`,
    [pageId],
  );
  return res.rows[0]?.n ?? 0;
}

async function globalVerifiedCount(email: string): Promise<number> {
  const res = await pool.query(
    `SELECT count(*)::int AS n FROM status_page_verified_emails WHERE email = $1`,
    [email],
  );
  return res.rows[0]?.n ?? 0;
}

describe.skipIf(!isIntegrationEnabled())(
  "status-page subscriber service (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      db = testDb.db;
      service = makeService(inertRegistry);
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      sentEmails.length = 0;
      failingFor.clear();
      queueIsDown = false;
      await pool.query(
        `TRUNCATE status_page_subscribers,
                  status_page_verified_emails,
                  status_pages CASCADE`,
      );
    });

    // ----- reconcile-on-deletion -----

    it("removeAllForPage deletes exactly that page's subscribers", async () => {
      await insertPage("p1");
      await insertPage("p2");
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      await insertSubscriber({ id: "s2", pageId: "p1", email: "b@x.com" });
      await insertSubscriber({ id: "s3", pageId: "p2", email: "c@x.com" });

      expect(await service.removeAllForPage("p1")).toBe(2);
      expect(await subscriberCount("p1")).toBe(0);
      expect(await subscriberCount("p2")).toBe(1);
    });

    it("deleting a page cascades to remove its subscribers (no orphans)", async () => {
      await insertPage("p1");
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      await insertSubscriber({ id: "s2", pageId: "p1", email: "b@x.com" });
      expect(await subscriberCount("p1")).toBe(2);

      await pool.query(`DELETE FROM status_pages WHERE id = $1`, [
        "p1",
      ]);

      const res = await pool.query(
        `SELECT count(*)::int AS n FROM status_page_subscribers`,
      );
      expect(res.rows[0]?.n).toBe(0);
    });

    // ----- a deleted catalog system -----

    async function setSystemIds(id: string, systemIds: string[] | null) {
      await pool.query(`UPDATE status_page_subscribers SET system_ids = $2 WHERE id = $1`, [id, systemIds]);
    }

    it("removeSystemReferences drops the id from a multi-system filter and keeps the rest", async () => {
      await insertPage("p1");
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      await setSystemIds("s1", ["gone", "kept"]);

      const result = await service.removeSystemReferences({ systemId: "gone" });

      expect(result).toEqual({ narrowed: 1, removed: 0 });
      expect((await getSubscriber("p1", "a@x.com"))?.systemIds).toEqual(["kept"]);
    });

    it("removeSystemReferences deletes a subscriber whose filter only named the deleted system (never widens to all systems)", async () => {
      await insertPage("p1");
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      await setSystemIds("s1", ["gone"]);

      const result = await service.removeSystemReferences({ systemId: "gone" });

      expect(result).toEqual({ narrowed: 0, removed: 1 });
      expect(await getSubscriber("p1", "a@x.com")).toBeUndefined();
    });

    it("removeSystemReferences leaves unfiltered subscribers and other systems' filters alone", async () => {
      await insertPage("p1");
      await insertSubscriber({ id: "s1", pageId: "p1", email: "all@x.com" });
      await insertSubscriber({ id: "s2", pageId: "p1", email: "other@x.com" });
      await setSystemIds("s2", ["other"]);

      const result = await service.removeSystemReferences({ systemId: "gone" });

      expect(result).toEqual({ narrowed: 0, removed: 0 });
      expect((await getSubscriber("p1", "all@x.com"))?.systemIds).toBeNull();
      expect((await getSubscriber("p1", "other@x.com"))?.systemIds).toEqual(["other"]);
    });

    // ----- per-page hourly quota -----

    it("enforces the page's CONFIGURED hourly quota (quota=2 refuses the 3rd)", async () => {
      await insertPage("p1", { enabled: true, quota: 2 });
      for (const email of ["a@x.com", "b@x.com"]) {
        expect(await service.subscribe({ slug: "slug-p1", email })).toEqual({
          ok: true,
        });
      }
      // The answer is the same for a new address and a known one, so it never
      // tells who is subscribed.
      const refused = { ok: false, reason: "tryLater" } as const;
      expect(await service.subscribe({ slug: "slug-p1", email: "c@x.com" })).toEqual(refused);
      expect(await service.subscribe({ slug: "slug-p1", email: "a@x.com" })).toEqual(refused);
      expect(await subscriberCount("p1")).toBe(2);
    });

    it("takes no address for an unpublished page or one for signed-in people, and does not say so", async () => {
      await insertPage("p1", { enabled: true });
      await insertPage("p2", { enabled: true });
      await pool.query(`UPDATE status_pages SET published_layout = NULL WHERE id = 'p1'`);
      await pool.query(`UPDATE status_pages SET visibility = 'authenticated' WHERE id = 'p2'`);
      for (const id of ["p1", "p2"]) {
        expect(await service.subscribe({ slug: `slug-${id}`, email: "a@x.com" })).toEqual({
          ok: true,
        });
        expect(await subscriberCount(id)).toBe(0);
      }
      expect(sentEmails).toHaveLength(0);
    });

    // ----- links from a mail -----

    it("a confirmation link works again, a replaced or made-up one does not", async () => {
      await insertPage("p1", { enabled: true });
      await service.subscribe({ slug: "slug-p1", email: "a@x.com" });
      const token = (await getSubscriber("p1", "a@x.com"))!.verificationToken!;
      expect(await service.verify({ token })).toEqual({ ok: true });
      // A second click (or a mail scanner that was first) is not an error.
      expect(await service.verify({ token })).toEqual({ ok: true });
      expect(await service.verify({ token: "made-up" })).toEqual({
        ok: false,
        reason: "unknown",
      });
      await pool.query(`DELETE FROM status_page_subscribers`);
      expect(await service.verify({ token })).toEqual({ ok: false, reason: "unknown" });
    });

    it("a confirmation link of a page that no longer sends mails says so and confirms nothing", async () => {
      await insertPage("p1", { enabled: true });
      await service.subscribe({ slug: "slug-p1", email: "a@x.com" });
      const token = (await getSubscriber("p1", "a@x.com"))!.verificationToken!;
      await pool.query(`UPDATE status_pages SET email_subscriptions_enabled = false`);
      expect(await service.verify({ token })).toEqual({ ok: false, reason: "closed" });
      expect((await getSubscriber("p1", "a@x.com"))?.verified).toBe(false);
    });

    it("uses the platform default when the quota is unset (null)", async () => {
      expect(DEFAULT_EMAIL_SUBSCRIBERS_HOURLY_QUOTA).toBe(50);
      await insertPage("p1", { enabled: true, quota: null });
      for (const email of ["a@x.com", "b@x.com", "c@x.com"]) {
        await service.subscribe({ slug: "slug-p1", email });
      }
      expect(await subscriberCount("p1")).toBe(3);
    });

    // ----- email verification + global registry -----

    it("required + brand-new email -> pending, verification email; verify -> active + global registry row", async () => {
      await insertPage("p1", { enabled: true });
      await service.subscribe({ slug: "slug-p1", email: "a@x.com" });

      const pending = await getSubscriber("p1", "a@x.com");
      expect(pending?.verified).toBe(false);
      expect(pending?.verificationToken).toBeTruthy();
      // A verification email (not a courtesy email) went out.
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0]?.subject).toContain("Confirm");
      // Not yet globally verified.
      expect(await globalVerifiedCount("a@x.com")).toBe(0);

      await service.verify({ token: pending!.verificationToken! });
      expect((await getSubscriber("p1", "a@x.com"))?.verified).toBe(true);
      expect(await globalVerifiedCount("a@x.com")).toBe(1);
    });

    it("required + already-globally-verified email -> active immediately, courtesy email, NO verification email", async () => {
      await seedGlobalVerified("a@x.com");
      await insertPage("p1", { enabled: true });

      await service.subscribe({ slug: "slug-p1", email: "a@x.com" });
      const sub = await getSubscriber("p1", "a@x.com");
      expect(sub?.verified).toBe(true);
      expect(sub?.verificationToken).toBeNull();
      // Exactly one email, and it is the courtesy (not the verification) email.
      expect(sentEmails).toHaveLength(1);
      expect(sentEmails[0]?.subject).toContain("subscribed");
      expect(sentEmails.some((e) => e.subject.includes("Confirm"))).toBe(false);
    });

    it("verify on page A then subscribe same email to page B -> B active immediately (global once)", async () => {
      await insertPage("pA", { enabled: true });
      await insertPage("pB", { enabled: true });

      await service.subscribe({ slug: "slug-pA", email: "a@x.com" });
      const subA = await getSubscriber("pA", "a@x.com");
      await service.verify({ token: subA!.verificationToken! });

      await service.subscribe({ slug: "slug-pB", email: "a@x.com" });
      expect((await getSubscriber("pB", "a@x.com"))?.verified).toBe(true);
    });

    it("multiple pending rows for one email, then verify one -> the siblings also activate", async () => {
      await insertPage("pA", { enabled: true });
      await insertPage("pB", { enabled: true });
      // Both created pending (registry empty at subscribe time).
      await service.subscribe({ slug: "slug-pA", email: "a@x.com" });
      await service.subscribe({ slug: "slug-pB", email: "a@x.com" });
      expect((await getSubscriber("pB", "a@x.com"))?.verified).toBe(false);

      const subA = await getSubscriber("pA", "a@x.com");
      await service.verify({ token: subA!.verificationToken! });

      expect((await getSubscriber("pA", "a@x.com"))?.verified).toBe(true);
      expect((await getSubscriber("pB", "a@x.com"))?.verified).toBe(true);
    });

    it("verification OFF -> subscribe active immediately, no email, NO global registry write; not treated as globally verified elsewhere", async () => {
      await insertPage("pOff", { enabled: true, verificationRequired: false });
      await service.subscribe({ slug: "slug-pOff", email: "a@x.com" });

      const off = await getSubscriber("pOff", "a@x.com");
      expect(off?.verified).toBe(true);
      expect(off?.verificationToken).toBeNull();
      expect(sentEmails).toHaveLength(0); // no verification, no courtesy
      expect(await globalVerifiedCount("a@x.com")).toBe(0); // never registered

      // The same address on a verification-REQUIRED page is still pending.
      await insertPage("pReq", { enabled: true });
      await service.subscribe({ slug: "slug-pReq", email: "a@x.com" });
      expect((await getSubscriber("pReq", "a@x.com"))?.verified).toBe(false);
    });

    // ----- fan-out gate -----

    it("fan-out emails only active/verified rows", async () => {
      await insertPage("p1", {
        enabled: true,
        publishedLayout: [{ id: "b1", type: "test.feed", config: {} }],
      });
      await insertSubscriber({
        id: "sv",
        pageId: "p1",
        email: "verified@x.com",
        verified: true,
      });
      await insertSubscriber({
        id: "sp",
        pageId: "p1",
        email: "pending@x.com",
        verified: false,
      });

      const svc = makeService(scopeRegistry(["sys-1"]));
      const n = await svc.notifyForSystems({
        title: "Incident",
        body: "down",
        systemIds: ["sys-1"],
        sourcePluginId: "incident",
        deliveryKey: "n1",
      });
      expect(n).toBe(1);
      expect(sentEmails.map((e) => e.to)).toEqual(["verified@x.com"]);
    });

    it("a notice that runs again mails only who has not got it yet", async () => {
      await insertPage("p1", { enabled: true, publishedLayout: feedLayout });
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      await insertSubscriber({ id: "s2", pageId: "p1", email: "b@x.com" });
      const svc = makeService(scopeRegistry(["sys-1"]));
      const notice = {
        title: "Incident",
        body: "down",
        systemIds: ["sys-1"],
        sourcePluginId: "incident",
        deliveryKey: "n1",
      };
      failingFor.add("b@x.com");
      await svc.notifyForSystems(notice);
      expect(sentEmails.map((e) => e.to)).toEqual(["a@x.com"]);
      failingFor.clear();
      await svc.notifyForSystems(notice);
      expect(sentEmails.map((e) => e.to)).toEqual(["a@x.com", "b@x.com"]);
      // Another notification is another mail.
      await svc.notifyForSystems({ ...notice, deliveryKey: "n2" });
      expect(sentEmails).toHaveLength(4);
    });

    it("a queued mail is not sent to somebody who left or for a page that stopped mailing", async () => {
      await insertPage("p1", { enabled: true });
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      const mail = {
        kind: "update",
        subscriberId: "s1",
        deliveryKey: "n1",
        title: "t",
        body: "b",
      } as const;
      await pool.query(`UPDATE status_pages SET visibility = 'authenticated'`);
      await service.sendMail({ mail });
      await pool.query(`UPDATE status_pages SET visibility = 'public'`);
      await service.unsubscribe({ token: "unsub-s1" });
      await service.sendMail({ mail });
      expect(sentEmails).toEqual([]);
    });

    it("forgets old sent mails and keeps recent ones", async () => {
      await insertPage("p1", { enabled: true });
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      await pool.query(
        `INSERT INTO status_page_sent_mails (delivery_key, subscriber_id, sent_at)
         VALUES ('old', 's1', now() - interval '8 days'), ('new', 's1', now())`,
      );
      await service.pruneSentMails();
      const { rows } = await pool.query(`SELECT delivery_key FROM status_page_sent_mails`);
      expect(rows).toEqual([{ delivery_key: "new" }]);
    });

    // ----- granular scope (categories + systems) round-trip -----

    it("new subscription defaults to incident+maintenance categories and all systems", async () => {
      await insertPage("p1", {
        enabled: true,
        verificationRequired: false,
        publishedLayout: feedLayout,
      });
      const svc = makeService(scopeRegistry(["sys-A", "sys-B"]));
      await svc.subscribe({ slug: "slug-p1", email: "a@x.com" });

      const sub = await getSubscriber("p1", "a@x.com");
      expect(sub?.verified).toBe(true);
      expect(sub?.categories).toEqual(["incident.incident", "maintenance.maintenance"]);
      expect(sub?.systemIds).toBeNull(); // null = all systems
    });

    it("clamps systemIds to the page's surfaced systems (hidden ids dropped)", async () => {
      await insertPage("p1", {
        enabled: true,
        verificationRequired: false,
        publishedLayout: feedLayout,
      });
      const svc = makeService(scopeRegistry(["sys-A", "sys-B"]));
      await svc.subscribe({
        slug: "slug-p1",
        email: "a@x.com",
        categories: ["incident.incident"],
        systemIds: ["sys-A", "sys-HIDDEN"],
      });

      const sub = await getSubscriber("p1", "a@x.com");
      expect(sub?.categories).toEqual(["incident.incident"]);
      expect(sub?.systemIds).toEqual(["sys-A"]); // sys-HIDDEN dropped, no leak
    });

    it("falls back to all systems when every requested id is not surfaced", async () => {
      await insertPage("p1", {
        enabled: true,
        verificationRequired: false,
        publishedLayout: feedLayout,
      });
      const svc = makeService(scopeRegistry(["sys-A"]));
      await svc.subscribe({
        slug: "slug-p1",
        email: "a@x.com",
        systemIds: ["not-a-real-system"],
      });

      const sub = await getSubscriber("p1", "a@x.com");
      expect(sub?.systemIds).toBeNull();
    });

    const changeToken = async (email: string): Promise<string | null> => {
      const { rows } = await pool.query(
        `SELECT scope_change_token FROM status_page_subscribers WHERE email = $1`,
        [email],
      );
      return rows[0]?.scope_change_token ?? null;
    };

    it.each([true, false])(
      "changing an active subscription waits for the mailed link (confirmation required: %p)",
      async (verificationRequired) => {
        await insertPage("p1", {
          enabled: true,
          verificationRequired,
          publishedLayout: feedLayout,
        });
        await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
        const svc = makeService(scopeRegistry(["sys-A", "sys-B"]));
        await svc.subscribe({
          slug: "slug-p1",
          email: "a@x.com",
          categories: ["maintenance.maintenance"],
          systemIds: ["sys-B"],
        });

        // Nothing changed, and the owner of the address is told.
        const before = await getSubscriber("p1", "a@x.com");
        expect(before?.categories).toBeNull();
        expect(before?.systemIds).toBeNull();
        const token = (await changeToken("a@x.com"))!;
        expect(sentEmails).toHaveLength(1);
        expect(sentEmails[0]?.body).toContain(token);
        expect(sentEmails[0]?.body).toContain("Maintenance");
        expect(sentEmails[0]?.body).toContain("1 selected system");

        // Asking again right away replaces neither the link nor the mail.
        await svc.subscribe({
          slug: "slug-p1",
          email: "a@x.com",
          categories: ["incident.incident"],
        });
        expect(sentEmails).toHaveLength(1);

        expect(await svc.verify({ token })).toEqual({ ok: true });
        expect(await svc.verify({ token })).toEqual({ ok: true });
        const after = await getSubscriber("p1", "a@x.com");
        expect(after?.categories).toEqual(["maintenance.maintenance"]);
        expect(after?.systemIds).toEqual(["sys-B"]);
        expect(await subscriberCount("p1")).toBe(1);
      },
    );

    /** Every column of the subscribers, to compare before and after. */
    const allRows = async () =>
      (await pool.query(`SELECT * FROM status_page_subscribers`)).rows;

    it.each(["new", "pending", "active", "verified elsewhere"])(
      "a mail that could not be queued is sent when somebody tries again (%s address)",
      async (state) => {
        await insertPage("p1", { enabled: true, publishedLayout: feedLayout });
        if (state === "pending" || state === "active") {
          await insertSubscriber({
            id: "s1",
            pageId: "p1",
            email: "a@x.com",
            verified: state === "active",
          });
          await pool.query(
            `UPDATE status_page_subscribers SET created_at = now() - interval '1 day'`,
          );
        }
        if (state === "verified elsewhere") await seedGlobalVerified("a@x.com");
        const ask = () =>
          service.subscribe({
            slug: "slug-p1",
            email: "a@x.com",
            categories: ["maintenance.maintenance"],
          });
        const before = await allRows();

        queueIsDown = true;
        await expect(ask()).rejects.toThrow("queue is down");
        expect(await allRows()).toEqual(before);

        queueIsDown = false;
        expect(await ask()).toEqual({ ok: true });
        expect(sentEmails).toHaveLength(1);
      },
    );

    it("asking for the scope an address already has mails nobody", async () => {
      await insertPage("p1", { enabled: true, publishedLayout: feedLayout });
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      await makeService(scopeRegistry(["sys-A"])).subscribe({
        slug: "slug-p1",
        email: "a@x.com",
        systemIds: [],
      });
      expect(sentEmails).toEqual([]);
      expect(await changeToken("a@x.com")).toBeNull();
    });

    it("a requested change that names a deleted system is dropped", async () => {
      await insertPage("p1", { enabled: true, publishedLayout: feedLayout });
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      const svc = makeService(scopeRegistry(["gone"]));
      await svc.subscribe({ slug: "slug-p1", email: "a@x.com", systemIds: ["gone"] });
      const token = (await changeToken("a@x.com"))!;
      await svc.removeSystemReferences({ systemId: "gone" });
      expect(await svc.verify({ token })).toEqual({ ok: false, reason: "unknown" });
      expect((await getSubscriber("p1", "a@x.com"))?.systemIds).toBeNull();
    });

    it("a legacy row (NULL scope) reads back as all categories / all systems", async () => {
      await insertPage("p1", { enabled: true });
      await insertSubscriber({ id: "s1", pageId: "p1", email: "a@x.com" });
      const sub = await getSubscriber("p1", "a@x.com");
      expect(sub?.categories).toBeNull();
      expect(sub?.systemIds).toBeNull();
    });

    it("re-subscribing WITHOUT categories preserves the existing scope (legacy NULL stays 'everything')", async () => {
      await insertPage("p1", {
        enabled: true,
        verificationRequired: false,
        publishedLayout: feedLayout,
      });
      // A legacy verified subscriber: NULL categories = every category, NULL
      // systemIds = all systems.
      await insertSubscriber({
        id: "s1",
        pageId: "p1",
        email: "a@x.com",
        verified: true,
      });
      const svc = makeService(scopeRegistry(["sys-A", "sys-B"]));
      // Re-subscribe with NOTHING specified: must NOT narrow to the defaults.
      await svc.subscribe({ slug: "slug-p1", email: "a@x.com" });

      const sub = await getSubscriber("p1", "a@x.com");
      expect(sub?.categories).toBeNull();
      expect(sub?.systemIds).toBeNull();
    });

    it("re-subscribing updates only the explicitly-provided field, preserving the other", async () => {
      await insertPage("p1", {
        enabled: true,
        verificationRequired: false,
        publishedLayout: feedLayout,
      });
      const svc = makeService(scopeRegistry(["sys-A", "sys-B"]));
      await svc.subscribe({
        slug: "slug-p1",
        email: "a@x.com",
        categories: ["incident.incident"],
        systemIds: ["sys-A"],
      });
      // Only systemIds provided this time -> categories preserved as [incident].
      await svc.subscribe({
        slug: "slug-p1",
        email: "a@x.com",
        systemIds: ["sys-B"],
      });

      await svc.verify({ token: (await changeToken("a@x.com"))! });
      const sub = await getSubscriber("p1", "a@x.com");
      expect(sub?.categories).toEqual(["incident.incident"]);
      expect(sub?.systemIds).toEqual(["sys-B"]);
    });

    // ----- unsubscribe (wrapped in one scoped transaction) -----

    it("unsubscribe on an email-enabled page deletes the subscriber row", async () => {
      await insertPage("pu", { enabled: true });
      await insertSubscriber({ id: "u1", pageId: "pu", email: "a@x.com" });
      const res = await service.unsubscribe({ token: "unsub-u1" });
      expect(res).toEqual({ ok: true });
      expect(await subscriberCount("pu")).toBe(0);
    });

    it("unsubscribe works although the page has turned mails off", async () => {
      await insertPage("pd", { enabled: false });
      await insertSubscriber({ id: "u2", pageId: "pd", email: "b@x.com" });
      const res = await service.unsubscribe({ token: "unsub-u2" });
      expect(res).toEqual({ ok: true });
      expect(await subscriberCount("pd")).toBe(0);
    });

    it("unsubscribe with an unknown token removes nobody and says so", async () => {
      await insertPage("pu2", { enabled: true });
      await insertSubscriber({ id: "u3", pageId: "pu2", email: "c@x.com" });
      const res = await service.unsubscribe({ token: "does-not-exist" });
      expect(res).toEqual({ ok: false, reason: "unknown" });
      expect(await subscriberCount("pu2")).toBe(1);
    });

    // ----- concurrent subscriptions -----

    it("takes a double click as one subscription", async () => {
      await insertPage("pc", { enabled: true, verificationRequired: false });
      const answers = await Promise.all(
        Array.from({ length: 5 }, () =>
          service.subscribe({ slug: "slug-pc", email: "a@x.com" }),
        ),
      );
      expect(answers).toEqual(Array.from({ length: 5 }, () => ({ ok: true })));
      expect(await subscriberCount("pc")).toBe(1);
    });

    it("keeps the hourly quota when many subscribe at once", async () => {
      await insertPage("pq", { enabled: true, quota: 2 });
      await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          service.subscribe({ slug: "slug-pq", email: `u${i}@x.com` }),
        ),
      );
      expect(await subscriberCount("pq")).toBe(2);
    });

    // ----- public pages switched off -----

    it("mails nothing while public pages are off, and still lets people leave", async () => {
      await insertPage("po", { enabled: true, publishedLayout: feedLayout });
      await insertSubscriber({ id: "o1", pageId: "po", email: "a@x.com" });
      publicAccess = false;
      try {
        const scoped = makeService(scopeRegistry(["sys-1"]));
        const queued = await scoped.notifyForSystems({
          deliveryKey: "d1",
          systemIds: ["sys-1"],
          sourcePluginId: "incident",
          title: "Outage",
          body: "Body",
        });
        expect(queued).toBe(0);
        await scoped.sendMail({
          mail: {
            kind: "update",
            subscriberId: "o1",
            deliveryKey: "d1",
            title: "Outage",
            body: "Body",
          },
        });
        expect(sentEmails).toEqual([]);
        expect(await scoped.unsubscribe({ token: "unsub-o1" })).toEqual({
          ok: true,
        });
      } finally {
        publicAccess = true;
      }
    });
  },
);

import { Versioned } from "@checkstack/common";
import { describe, test, expect } from "bun:test";
import { z } from "zod";
import type { RpcClient, SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { WidgetResolveContext } from "@checkstack/status-page-backend-api";

/** The local category ids the test widgets declare. */
type SubscriptionCategory = "incident" | "maintenance" | "health";
/** The plugin that owns each category (the notification's source plugin). */
const CATEGORY_OWNER: Record<SubscriptionCategory, string> = {
  incident: "incident",
  maintenance: "maintenance",
  health: "healthcheck",
};
/** The qualified id a subscriber stores for a category. */
const categoryId = (c: SubscriptionCategory) => `${CATEGORY_OWNER[c]}.${c}`;
import { SubscriberService } from "./subscriber-service";
import { publicPageUrl } from "./subscriber-mailer";
import type { SubscriberQueue } from "./subscriber-jobs";
import type {
  RegisteredWidgetType,
  WidgetTypeRegistry,
} from "./widget-registry";
import * as schema from "./schema";
import { statusPages, statusPageSubscribers } from "./schema";

/**
 * SEND-TIME SCOPING regression: `notifyForSystems` must email a page's
 * subscribers ONLY when one of the page's widgets OF THE NOTIFICATION'S OWN
 * CATEGORY currently surfaces an affected system, resolved through the widget's
 * own `resolveScopedSystems` (single source, the same expansion the widget
 * renders from). A system outside that live scope - or surfaced only by a widget
 * of a DIFFERENT category, or a change in an unpublished environment - must never
 * reach the page's subscribers.
 */

interface PageRow {
  id: string;
  slug: string;
  publishedLayout: Array<{ id: string; type: string; config: unknown }> | null;
  visibility: string;
  emailSubscriptionsEnabled: boolean;
  /** Published environment scope; null/absent = all environments. */
  publishedEnvironmentIds?: string[] | null;
}
interface SubRow {
  email: string;
  unsubscribeToken: string;
  /** null/undefined = legacy "every category"; a list restricts to those. */
  categories?: string[] | null;
  /** null/undefined/empty = all systems; a list restricts to those. */
  systemIds?: string[] | null;
}

/** Fake db that answers the two selects notifyForSystems issues, by table. */
function fakeDb({
  pages,
  subsByPage,
}: {
  pages: PageRow[];
  subsByPage: Map<string, SubRow[]>;
}): SafeDatabase<typeof schema> {
  return {
    select: () => ({
      from: (table: unknown) => {
        if (table === statusPages) {
          // pages query is awaited straight off `.from()`.
          return Promise.resolve(pages);
        }
        if (table === statusPageSubscribers) {
          // subscribers: `.from().where(...)` — capture the page id from the
          // last equality by returning a where() that inspects nothing and
          // yields ALL rows; the test uses a single page per scenario so the
          // map has one entry.
          return {
            where: () =>
              Promise.resolve(
                [...subsByPage.values()].flat().map((sub) => ({ id: sub.email, ...sub })),
              ),
          };
        }
        throw new Error("unexpected table");
      },
    }),
  } as unknown as SafeDatabase<typeof schema>;
}

/** Whether anonymous visitors may read public pages. */
let publicAccess = true;

const noopLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as unknown as Logger;

const noRpc: RpcClient = { forPlugin: () => ({}) as never };

/** The widget type id a category's widget registers under (drives the layout). */
function widgetTypeFor(category: SubscriptionCategory): string {
  return `statuspage.${category}`;
}

/**
 * A widget whose live scope is a fixed set, standing in for a category's widget
 * (incidents / maintenance / health). It declares its `subscriptionCategory`, so
 * the send-time fan-out only lets it surface a notification of that same
 * category.
 */
function scopedWidget(
  scope: string[],
  category: SubscriptionCategory = "incident",
): RegisteredWidgetType {
  return {
    id: category,
    qualifiedId: widgetTypeFor(category),
    ownerPluginId: CATEGORY_OWNER[category],
    label: category,
    description: "",
    category: "Status",
    binding: "systems",
    dtoVersion: 1,
    subscriptionCategory: { id: category, label: category },
    config: new Versioned({ version: 1, schema: z.unknown() }),
    dtoSchema: z.object({}),
    boundResources: () => [],
    resolvePublic: async () => ({}),
    resolveScopedSystems: async () => new Set(scope),
  };
}

function registryOf(widgets: RegisteredWidgetType[]): WidgetTypeRegistry {
  const map = new Map(widgets.map((w) => [w.qualifiedId, w]));
  return {
    register: () => {},
    get: (id) => map.get(id),
    list: () => [...map.values()],
    // Every installed plugin contributes its category, whether or not the page
    // under test has a widget of it.
    listSubscriptionCategories: () =>
      (["incident", "maintenance", "health"] as const).map((c) => ({
        id: categoryId(c),
        label: c,
        defaultEnabled: c !== "health",
        ownerPluginId: CATEGORY_OWNER[c],
      })),
  };
}

/** Records who a mail is queued for; the fake db uses the address as the row id. */
function recordingQueue(): {
  queue: SubscriberQueue;
  sent: string[];
  mails: Array<{ subject: string; body: string; deliveryKey: string }>;
} {
  const sent: string[] = [];
  const mails: Array<{ subject: string; body: string; deliveryKey: string }> = [];
  return {
    sent,
    mails,
    queue: {
      enqueueNotice: async () => {},
      enqueueMail: async ({ mail }) => {
        sent.push(mail.subscriberId);
        if (mail.kind === "update") {
          mails.push({ subject: mail.title, body: mail.body, deliveryKey: mail.deliveryKey });
        }
      },
    },
  };
}

function makeService({
  pages,
  subsByPage,
  widgets,
  queue,
}: {
  pages: PageRow[];
  subsByPage: Map<string, SubRow[]>;
  widgets: RegisteredWidgetType[];
  queue: SubscriberQueue;
}): SubscriberService {
  return new SubscriberService({
    isPublicAccessAllowed: async () => publicAccess,
    db: fakeDb({ pages, subsByPage }),
    logger: noopLogger,
    queue,
    mailer: { sendRaw: async () => {} },
    baseUrl: "https://status.example.com",
    registry: registryOf(widgets),
    rpcClient: noRpc,
  });
}

/**
 * A published, public, email-enabled page whose layout surfaces exactly the
 * given widgets (one block per widget, referencing its registered type). Defaults
 * to a single incidents widget block.
 */
const publishedPage = (
  widgets: RegisteredWidgetType[] = [scopedWidget([])],
  over: Partial<PageRow> = {},
): PageRow => ({
  id: "p1",
  slug: "acme",
  publishedLayout: widgets.map((w, i) => ({
    id: `b${i}`,
    type: w.qualifiedId,
    config: {},
  })),
  visibility: "public",
  emailSubscriptionsEnabled: true,
  ...over,
});

/**
 * The three answers a visitor waits for. The page may only say "confirmed" or
 * "unsubscribed" when that is true, so a server that cannot reach its database
 * must fail the call instead of answering ok (it once did, and the page thanked
 * people for a subscription that was never stored).
 */
describe("SubscriberService - a failure is never a success", () => {
  const down = () => {
    throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
  };
  const service = new SubscriberService({
    isPublicAccessAllowed: async () => publicAccess,
    db: {
      select: down,
      delete: down,
      transaction: async () => down(),
    } as unknown as SafeDatabase<typeof schema>,
    logger: noopLogger,
    queue: recordingQueue().queue,
    mailer: { sendRaw: async () => {} },
    baseUrl: "https://example.com",
    registry: registryOf([]),
    rpcClient: noRpc,
  });

  test("subscribe", async () => {
    await expect(service.subscribe({ slug: "acme", email: "a@x.com" })).rejects.toThrow();
  });

  test("the link of a confirmation mail", async () => {
    await expect(service.verify({ token: "t" })).rejects.toThrow();
  });

  test("the unsubscribe link", async () => {
    await expect(service.unsubscribe({ token: "t" })).rejects.toThrow();
  });
});

describe("the link in a subscriber mail", () => {
  test("opens the public page, never the signed-in app", async () => {
    const { queue, mails } = recordingQueue();
    const widgets = [scopedWidget(["sys"])];
    const service = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    await service.notifyForSystems({
      systemIds: ["sys"],
      title: "API down",
      body: "We are on it.",
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(mails.map((mail) => mail.body)).toEqual([
      "We are on it.\n\n[View the status page](https://status.example.com/statuspage/view/acme)",
    ]);
  });

  test("uses the page's own domain once it is verified and public", () => {
    const page = {
      slug: "acme",
      visibility: "public",
      customDomain: "status.acme.com",
      customDomainVerifiedAt: new Date(0),
    };
    const urlOf = (over: { visibility?: string; customDomainVerifiedAt?: null }) =>
      publicPageUrl({ baseUrl: "https://cs.example.com/", page: { ...page, ...over } });
    const own = "https://cs.example.com/statuspage/view/acme";
    expect(urlOf({})).toBe("https://status.acme.com");
    expect(urlOf({ customDomainVerifiedAt: null })).toBe(own);
    expect(urlOf({ visibility: "authenticated" })).toBe(own);
  });
});

describe("SubscriberService.notifyForSystems (send-time scoping)", () => {
  test("does NOT email when the affected system is outside the page's live scope", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["in-scope-sys"])]; // surfaces only this system
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["OTHER-sys"], // not in the widget's scope
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("emails verified subscribers when an affected system IS in the live scope", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-1"])];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["sys-1"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("never emails a page that disabled email subscriptions, even if in scope", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-1"])];
    const svc = makeService({
      pages: [publishedPage(widgets, { emailSubscriptionsEnabled: false })],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "t",
      body: "b",
      systemIds: ["sys-1"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("never emails a non-public page", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-1"])];
    const svc = makeService({
      pages: [publishedPage(widgets, { visibility: "authenticated" })],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "t",
      body: "b",
      systemIds: ["sys-1"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });
});

describe("SubscriberService.notifyForSystems (a widget that cannot answer)", () => {
  test("queues what is known and then fails, so the notice is tried again", async () => {
    const { queue, sent } = recordingQueue();
    const broken: RegisteredWidgetType = {
      ...scopedWidget([], "maintenance"),
      subscriptionCategory: { id: "incident", label: "incident" },
      ownerPluginId: "incident",
      resolveScopedSystems: async () => {
        throw new Error("catalog unreachable");
      },
    };
    const widgets = [scopedWidget(["sys-1"]), broken];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    await expect(
      svc.notifyForSystems({
        title: "Incident",
        body: "down",
        systemIds: ["sys-1"],
        sourcePluginId: "incident",
        deliveryKey: "n1",
      }),
    ).rejects.toThrow("1 block could not say");
    expect(sent).toEqual(["a@x.com"]);
  });
});

describe("SubscriberService.notifyForSystems (per-category widget scoping)", () => {
  test("a HEALTH change is NOT surfaced by a page that only has an INCIDENT widget", async () => {
    const { queue, sent } = recordingQueue();
    // The page shows incidents for sys-1 but never its health. A health change
    // must not email even an all-category subscriber - the author did not choose
    // to display sys-1's health on this page.
    const widgets = [scopedWidget(["sys-1"], "incident")];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Status change",
      body: "degraded",
      systemIds: ["sys-1"],
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a HEALTH change IS surfaced by a page with a HEALTH widget showing the system", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-1"], "health")];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("health")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Status change",
      body: "degraded",
      systemIds: ["sys-1"],
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("each category is surfaced only by its OWN widget on a mixed page", async () => {
    const { queue, sent } = recordingQueue();
    // The page shows incidents for sys-A and health for sys-B (distinct systems).
    const widgets = [
      scopedWidget(["sys-A"], "incident"),
      scopedWidget(["sys-B"], "health"),
    ];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    // An incident on sys-B (only the HEALTH widget shows sys-B) is not surfaced.
    expect(
      await svc.notifyForSystems({
        title: "Incident",
        body: "down",
        systemIds: ["sys-B"],
        sourcePluginId: "incident",
        deliveryKey: "n1",
      }),
    ).toBe(0);
    // A health change on sys-B (its health IS shown) is surfaced.
    expect(
      await svc.notifyForSystems({
        title: "Status change",
        body: "degraded",
        systemIds: ["sys-B"],
        sourcePluginId: "healthcheck",
        deliveryKey: "n1",
      }),
    ).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });
});

describe("SubscriberService.notifyForSystems (category + system scope)", () => {
  test("a category-scoped subscriber does NOT get an out-of-category event", async () => {
    const { queue, sent } = recordingQueue();
    // The page surfaces sys-1 via BOTH incident and maintenance widgets, so the
    // maintenance event passes the page gate and the SUBSCRIBER category filter
    // is what excludes the incident-only subscriber.
    const widgets = [
      scopedWidget(["sys-1"], "incident"),
      scopedWidget(["sys-1"], "maintenance"),
    ];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("incident")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Maintenance",
      body: "window",
      systemIds: ["sys-1"],
      sourcePluginId: "maintenance",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a category-scoped subscriber gets NOTHING for an uncategorized source", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-1"])];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("incident")] }]],
      ]),
      widgets,
      queue,
    });
    // No widget shows anomalies, so no page has subscribers for them.
    const n = await svc.notifyForSystems({
      title: "Anomaly",
      body: "spike",
      systemIds: ["sys-1"],
      sourcePluginId: "anomaly",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a system-scoped subscriber is NOT emailed about a system the page no longer surfaces", async () => {
    const { queue, sent } = recordingQueue();
    // The subscriber scoped to sys-B, but the page's widget now surfaces only
    // sys-A (sys-B was removed from the layout).
    const widgets = [scopedWidget(["sys-A"])];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", systemIds: ["sys-B"] }]],
      ]),
      widgets,
      queue,
    });
    // The event affects both A and B; the page gate passes on A (surfaced), but
    // the subscriber's [B] must be matched against affected ∩ surfaced = {A}, so
    // they are NOT emailed about their now-hidden system.
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["sys-A", "sys-B"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a category-scoped subscriber DOES get an in-category event", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-1"])];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("incident")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["sys-1"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("healthcheck source maps to the 'health' category", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-1"], "health")];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("health")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Status change",
      body: "degraded",
      systemIds: ["sys-1"],
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("a system-scoped subscriber does NOT get an event for a different system", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-A", "sys-B"])];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", systemIds: ["sys-A"] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["sys-B"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a system-scoped subscriber DOES get an event intersecting its systems", async () => {
    const { queue, sent } = recordingQueue();
    const widgets = [scopedWidget(["sys-A", "sys-B"])];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", systemIds: ["sys-A"] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["sys-A", "sys-B"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("combined category + system filter: both must match", async () => {
    const { queue, sent } = recordingQueue();
    // Both an incident and a maintenance widget surface sys-A/sys-B, so each
    // event category passes the page gate and the SUBSCRIBER filters decide.
    const widgets = [
      scopedWidget(["sys-A", "sys-B"], "incident"),
      scopedWidget(["sys-A", "sys-B"], "maintenance"),
    ];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        [
          "p1",
          [
            {
              email: "a@x.com",
              unsubscribeToken: "u1",
              categories: [categoryId("incident")],
              systemIds: ["sys-A"],
            },
          ],
        ],
      ]),
      widgets,
      queue,
    });
    // Right category, wrong system -> no email.
    expect(
      await svc.notifyForSystems({
        title: "Incident",
        body: "down",
        systemIds: ["sys-B"],
        sourcePluginId: "incident",
        deliveryKey: "n1",
      }),
    ).toBe(0);
    // Right system, wrong category -> no email.
    expect(
      await svc.notifyForSystems({
        title: "Maintenance",
        body: "window",
        systemIds: ["sys-A"],
        sourcePluginId: "maintenance",
        deliveryKey: "n1",
      }),
    ).toBe(0);
    // Both match -> email.
    expect(
      await svc.notifyForSystems({
        title: "Incident",
        body: "down",
        systemIds: ["sys-A"],
        sourcePluginId: "incident",
        deliveryKey: "n1",
      }),
    ).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("a legacy subscriber (NULL categories AND NULL systemIds) gets every category, and nothing without one", async () => {
    const { queue, sent } = recordingQueue();
    // The page surfaces sys-A for every category, so a legacy "everything"
    // subscriber receives each source a widget has a category for.
    const widgets = [
      scopedWidget(["sys-A"], "incident"),
      scopedWidget(["sys-A"], "maintenance"),
      scopedWidget(["sys-A"], "health"),
    ];
    const svc = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        [
          "p1",
          [
            {
              email: "legacy@x.com",
              unsubscribeToken: "u1",
              categories: null,
              systemIds: null,
            },
          ],
        ],
      ]),
      widgets,
      queue,
    });
    for (const sourcePluginId of ["incident", "maintenance", "healthcheck", "anomaly"]) {
      expect(
        await svc.notifyForSystems({
          title: "t",
          body: "b",
          systemIds: ["sys-A"],
          sourcePluginId,
          deliveryKey: "n1",
        }),
      ).toBe(sourcePluginId === "anomaly" ? 0 : 1);
    }
    expect(sent).toEqual([
      "legacy@x.com",
      "legacy@x.com",
      "legacy@x.com",
    ]);
  });
});

/**
 * A widget whose live scope is env-aware: it intersects its bound systems with
 * the systems visible under the page's `ctx.publishedEnvironmentIds`, exactly as
 * the real incident/maintenance/health widgets do. Proves the fan-out threads
 * each page's env scope into the scope resolver, so a page publishing prod never
 * emails about a staging-only system.
 */
function envAwareWidget(args: {
  bound: string[];
  envSystems: Record<string, string[]>;
  category?: SubscriptionCategory;
}): RegisteredWidgetType {
  return {
    ...scopedWidget([], args.category ?? "incident"),
    resolveScopedSystems: async ({ ctx }: { ctx: WidgetResolveContext }) => {
      const envIds = ctx.publishedEnvironmentIds;
      if (!envIds || envIds.length === 0) return new Set(args.bound);
      const visible = new Set<string>();
      for (const e of envIds) for (const s of args.envSystems[e] ?? []) visible.add(s);
      return new Set(args.bound.filter((id) => visible.has(id)));
    },
  };
}

describe("SubscriberService.notifyForSystems (environment scope)", () => {
  const envSystems = { prod: ["prod-sys"], stage: ["stage-sys"] };
  const widgets = [envAwareWidget({ bound: ["prod-sys", "stage-sys"], envSystems })];

  test("a prod-only page does NOT email about a staging-only system", async () => {
    const { queue, sent } = recordingQueue();
    const svc = makeService({
      pages: [publishedPage(widgets, { publishedEnvironmentIds: ["prod"] })],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["stage-sys"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a prod-only page DOES email about a prod system", async () => {
    const { queue, sent } = recordingQueue();
    const svc = makeService({
      pages: [publishedPage(widgets, { publishedEnvironmentIds: ["prod"] })],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["prod-sys"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("an all-environments page (null scope) emails about any surfaced system", async () => {
    const { queue, sent } = recordingQueue();
    const svc = makeService({
      pages: [publishedPage(widgets, { publishedEnvironmentIds: null })],
      subsByPage: new Map([["p1", [{ email: "a@x.com", unsubscribeToken: "u1" }]]]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Incident",
      body: "down",
      systemIds: ["stage-sys"],
      sourcePluginId: "incident",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });
});

/**
 * ORIGIN-ENVIRONMENT gate: a per-environment health transition carries the
 * environment it happened in (`originEnvironmentId`). A page that publishes a
 * SPECIFIC environment set must be skipped for a change in an environment it does
 * not publish - even when the affected system is otherwise surfaced (it belongs
 * to a published environment too). This is the "a development failure must not
 * page prod-only subscribers" boundary.
 */
describe("SubscriberService.notifyForSystems (origin-environment gate)", () => {
  // The system is visible under BOTH prod and dev, and shown via a HEALTH widget,
  // so surfacing is never the reason a change is dropped - only the origin gate.
  const envSystems = { prod: ["sys"], dev: ["sys"] };
  const widgets = [
    envAwareWidget({ bound: ["sys"], envSystems, category: "health" }),
  ];

  test("a prod-only page does NOT email about a change that happened in dev", async () => {
    const { queue, sent } = recordingQueue();
    const svc = makeService({
      pages: [publishedPage(widgets, { publishedEnvironmentIds: ["prod"] })],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("health")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Status change",
      body: "degraded",
      systemIds: ["sys"],
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
      originEnvironmentId: "dev",
    });
    expect(n).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a prod-only page DOES email about a change that happened in prod", async () => {
    const { queue, sent } = recordingQueue();
    const svc = makeService({
      pages: [publishedPage(widgets, { publishedEnvironmentIds: ["prod"] })],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("health")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Status change",
      body: "degraded",
      systemIds: ["sys"],
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
      originEnvironmentId: "prod",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("an all-environments page emails about a change in any environment", async () => {
    const { queue, sent } = recordingQueue();
    const svc = makeService({
      pages: [publishedPage(widgets, { publishedEnvironmentIds: null })],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("health")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Status change",
      body: "degraded",
      systemIds: ["sys"],
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
      originEnvironmentId: "dev",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });

  test("an env-less health notification (system rollup) reaches a prod-only page", async () => {
    const { queue, sent } = recordingQueue();
    // No originEnvironmentId (the catastrophic/system-rollup path): the origin
    // gate does not apply, so it delivers as long as the system is surfaced.
    const svc = makeService({
      pages: [publishedPage(widgets, { publishedEnvironmentIds: ["prod"] })],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", categories: [categoryId("health")] }]],
      ]),
      widgets,
      queue,
    });
    const n = await svc.notifyForSystems({
      title: "Status change",
      body: "degraded",
      systemIds: ["sys"],
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
    });
    expect(n).toBe(1);
    expect(sent).toEqual(["a@x.com"]);
  });
});

describe("SubscriberService.notifyForSystems (public wording)", () => {
  const send = async ({
    systemStatuses,
    subscriber = {},
    systemIds = ["sys-1"],
  }: {
    systemStatuses?: Record<string, string>;
    subscriber?: Partial<SubRow>;
    systemIds?: string[];
  }) => {
    const { queue, mails } = recordingQueue();
    const base = scopedWidget(["sys-1", "sys-2"], "health");
    const widgets: RegisteredWidgetType[] = [
      {
        ...base,
        subscriptionCategory: {
          id: "health",
          label: "Status changes",
          publicMessage: ({ systemName, status }) => ({
            title: `${systemName}: ${status}`,
            body: `Changed: ${systemName}`,
          }),
        },
        publicSystemLabels: () => ({ "sys-1": "Payments", "sys-2": "Search" }),
        // The names a widget resolves use the page's labels.
        resolveScopedSystemsDetailed: async ({ ctx }) =>
          ["sys-1", "sys-2"].map((id) => ({
            id,
            name: ctx.publicSystemLabels?.[id] ?? "pay-svc.internal",
          })),
      },
    ];
    const service = makeService({
      pages: [publishedPage(widgets)],
      subsByPage: new Map([
        ["p1", [{ email: "a@x.com", unsubscribeToken: "u1", ...subscriber }]],
      ]),
      widgets,
      queue,
    });
    const sent = await service.notifyForSystems({
      title: "orders-db-probe is down on pay-svc.internal",
      body: "GET https://10.0.0.4 refused",
      systemIds,
      systemStatuses,
      sourcePluginId: "healthcheck",
      deliveryKey: "n1",
    });
    expect(sent).toBe(mails.length);
    return mails;
  };

  test("the mail is built from the public name and status, and links to the page", async () => {
    expect(await send({ systemStatuses: { "sys-1": "unhealthy" } })).toEqual([
      {
        subject: "Payments: unhealthy",
        body: "Changed: Payments\n\n[View the status page](https://status.example.com/statuspage/view/acme)",
        deliveryKey: "n1:sys-1",
      },
    ]);
  });

  test("without a status there is nothing to tell, never the operators' text", async () => {
    expect(await send({})).toEqual([]);
    expect(await send({ systemStatuses: { "sys-1": "unknown" } })).toEqual([]);
  });

  test("a subscriber of one system hears only about that one", async () => {
    const mails = await send({
      systemIds: ["sys-1", "sys-2"],
      systemStatuses: { "sys-1": "healthy", "sys-2": "degraded" },
      subscriber: { systemIds: ["sys-2"] },
    });
    expect(mails.map((mail) => mail.subject)).toEqual(["Search: degraded"]);
  });

  test("two systems are two mails, neither taken for a repeat of the other", async () => {
    const mails = await send({
      systemIds: ["sys-1", "sys-2"],
      systemStatuses: { "sys-1": "healthy", "sys-2": "degraded" },
    });
    expect(mails.map((mail) => mail.deliveryKey)).toEqual(["n1:sys-1", "n1:sys-2"]);
  });
});

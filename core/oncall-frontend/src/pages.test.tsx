import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  waitFor,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { catalogAccess } from "@checkstack/catalog-common";
import {
  oncallAccess,
  oncallRoutes,
  type OnCallResult,
  type Page,
  type PageDetail,
  type PageTimelineEvent,
} from "@checkstack/oncall-common";
import { OncallApi } from "./api";
import { PageOnCallButton } from "./components/PageOnCallButton";
import { PageTimeline } from "./components/PageTimeline";
import oncallPlugin from "./index";
import { PagesPage } from "./pages/PagesPage";

afterEach(() => cleanup());

const session = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false, data: undefined }),
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const viewer = () =>
  userPersona({
    rules: [
      oncallAccess.page.read.qualifiedId,
      catalogAccess.system.read.qualifiedId,
    ],
  });
const responder = () =>
  userPersona({
    rules: [
      oncallAccess.page.read.qualifiedId,
      oncallAccess.page.operate.qualifiedId,
      catalogAccess.system.read.qualifiedId,
      oncallAccess.schedule.read.qualifiedId,
    ],
  });

const basePage: Page = {
  id: "p1",
  systemId: "s1",
  systemName: "Checkout",
  problemId: null,
  incidentId: null,
  title: "Checkout is failing",
  severity: "critical",
  status: "open",
  source: "problem",
  policyId: "pol",
  policyName: "Default",
  notifiedMe: false,
  currentLevel: 1,
  cycle: 0,
  nextEscalationAt: new Date(Date.now() + 5 * 60_000),
  openedAt: new Date(Date.now() - 60_000),
  openedBy: null,
  acknowledgedAt: null,
  acknowledgedBy: null,
  acknowledgedVia: null,
  resolvedAt: null,
  expiredAt: null,
};

const down = () => {
  throw new Error("backend down");
};

const wrap = (ui: React.ReactElement) => ui;

describe("pages list", () => {
  it("shows an open page with where it is and when it escalates", async () => {
    const view = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: viewer(),
      apis: [mockApi(OncallApi, { listPages: async () => [basePage] })],
      overrides: [session],
    });
    expect(
      (await view.findAllByText("Checkout is failing")).length,
    ).toBeGreaterThan(0);
    expect(view.container.textContent).toContain("Needs acknowledgement");
    expect(view.container.textContent).toContain("Level 2");
    expect(view.container.textContent).toContain("Escalates in");
  });

  it("shows a failed read as an error, never as 'No active pages'", async () => {
    const view = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: viewer(),
      apis: [mockApi(OncallApi, { listPages: async () => down() })],
      overrides: [session],
    });
    expect(await view.findByText("Could not load pages")).toBeTruthy();
    expect(view.queryByText("No active pages")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: viewer(),
      apis: [mockApi(OncallApi, { listPages: async () => [] })],
      overrides: [session],
    });
    expect(await view.findByText("No active pages")).toBeTruthy();
  });

  it("offers Acknowledge only to a caller who may operate", async () => {
    const apis = [mockApi(OncallApi, { listPages: async () => [basePage] })];
    const as = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: viewer(),
      apis,
      overrides: [session],
    });
    await as.findAllByText("Checkout is failing");
    await settle();
    expect(as.queryAllByRole("button", { name: /Acknowledge/ })).toHaveLength(
      0,
    );
    cleanup();
    const operator = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: responder(),
      apis,
      overrides: [session],
    });
    expect(
      (await operator.findAllByRole("button", { name: /Acknowledge/ })).length,
    ).toBeGreaterThan(0);
  });

  it("does not offer Acknowledge for a page that is already acknowledged", async () => {
    const view = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: responder(),
      apis: [
        mockApi(OncallApi, {
          listPages: async () => [
            { ...basePage, status: "acknowledged" as const },
          ],
        }),
      ],
      overrides: [session],
    });
    await view.findAllByText("Checkout is failing");
    await settle();
    expect(view.queryAllByRole("button", { name: /Acknowledge/ })).toHaveLength(
      0,
    );
    expect(
      view.queryAllByRole("button", { name: /Resolve/ }).length,
    ).toBeGreaterThan(0);
  });
});

const ev = (
  id: string,
  type: PageTimelineEvent["type"],
  patch: Partial<PageTimelineEvent> = {},
): PageTimelineEvent => ({
  id,
  at: new Date(Date.UTC(2026, 0, 1, 10, Number(id))),
  type,
  level: null,
  cycle: null,
  user: null,
  channel: null,
  detail: null,
  ...patch,
});
const alice = { userId: "u1", name: "Alice" };

describe("page timeline", () => {
  it("renders every event type", async () => {
    const events = [
      ev("1", "opened"),
      ev("2", "notified", { level: 0, cycle: 0, user: alice }),
      ev("3", "delivered", {
        level: 0,
        cycle: 0,
        user: alice,
        channel: "Slack",
      }),
      ev("4", "delivery_failed", {
        level: 0,
        cycle: 0,
        user: alice,
        channel: "Phone call",
        detail: "no number saved",
      }),
      ev("5", "escalated", { level: 1, cycle: 0 }),
      ev("6", "skipped_level", { level: 2, cycle: 0 }),
      ev("7", "responder_assigned", { user: alice }),
      ev("8", "acknowledged", { user: alice, detail: "on a phone call" }),
      ev("9", "resolved"),
      ev("10", "expired"),
    ];
    const view = await renderPlugin({
      ui: <PageTimeline events={events} />,
      as: viewer(),
    });
    const text = view.container.textContent ?? "";
    for (const expected of [
      "Page opened",
      "Notified level 1",
      "Slack delivered",
      "Phone call failed: no number saved",
      "Escalated to level 2",
      "Level 3 skipped",
      "Alice became the responder",
      "Alice acknowledged on a phone call",
      "Page resolved",
      "expired",
    ]) {
      expect(text).toContain(expected);
    }
  });
});

describe("page detail", () => {
  it("shows the facts and the timeline", async () => {
    const detail: PageDetail = {
      page: { ...basePage, problemId: "pr1" },
      events: [ev("1", "opened")],
      syncLinks: [],
    };
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pageDetail,
      routeParams: { pageId: "p1" },
      as: viewer(),
      apis: [mockApi(OncallApi, { getPage: async () => detail })],
      overrides: [session],
    });
    expect(await view.findByText("Timeline")).toBeTruthy();
    expect(view.container.textContent).toContain("Open the problem");
  });

  it("shows where the page is mirrored and how that is going", async () => {
    const detail: PageDetail = {
      page: { ...basePage, problemId: null },
      events: [ev("1", "opened")],
      syncLinks: [
        {
          targetId: "t1",
          targetName: "Prod pager",
          providerLabel: "PagerDuty",
          state: "synced",
          externalId: "PD-7",
          url: "https://pd.test/incidents/PD-7",
          lastError: null,
        },
        {
          targetId: "t2",
          targetName: "Backup",
          providerLabel: "Opsgenie",
          state: "failed",
          externalId: null,
          url: null,
          lastError: "503 from Opsgenie",
        },
      ],
    };
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pageDetail,
      routeParams: { pageId: "p1" },
      as: viewer(),
      apis: [mockApi(OncallApi, { getPage: async () => detail })],
      overrides: [session],
    });
    expect(await view.findByText("Mirrored to")).toBeTruthy();
    expect(view.container.textContent).toContain("PagerDuty (Prod pager)");
    expect(view.container.textContent).toContain("In sync (PD-7)");
    expect(view.container.textContent).toContain("Gave up: 503 from Opsgenie");
    expect(
      view.container.querySelector('a[href="https://pd.test/incidents/PD-7"]'),
    ).toBeTruthy();
  });

  it("a failed read is an error, a null answer is 'not found'", async () => {
    const failed = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pageDetail,
      routeParams: { pageId: "p1" },
      as: viewer(),
      apis: [mockApi(OncallApi, { getPage: async () => down() })],
      overrides: [session],
    });
    expect(await failed.findByText("Could not load page")).toBeTruthy();
    cleanup();
    const missing = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pageDetail,
      routeParams: { pageId: "p1" },
      as: viewer(),
      apis: [mockApi(OncallApi, { getPage: async () => null })],
      overrides: [session],
    });
    expect(await missing.findByText("Page not found")).toBeTruthy();
  });
});

describe("Page on-call button", () => {
  const attached = {
    attached: true,
    source: null,
    schedule: { id: "sch", name: "Rotation" },
    policy: null,
    at: new Date(),
    current: [],
    next: [],
    escalation: [],
    repeatCount: 0,
    unknownReason: null,
  } satisfies OnCallResult;

  it("is hidden for a caller who may not page", async () => {
    const view = await renderPlugin({
      ui: wrap(<PageOnCallButton systemId="s1" />),
      as: viewer(),
      apis: [
        mockApi(OncallApi, { whoIsOnCallForSystem: async () => attached }),
      ],
    });
    await settle();
    expect(view.queryByRole("button", { name: /Page on-call/ })).toBeNull();
  });

  it("is enabled for a responder when on-call is attached", async () => {
    const view = await renderPlugin({
      ui: wrap(<PageOnCallButton systemId="s1" />),
      as: responder(),
      apis: [
        mockApi(OncallApi, { whoIsOnCallForSystem: async () => attached }),
      ],
    });
    await waitFor(() => {
      const button = view.getByRole("button", { name: /Page on-call/ });
      expect((button as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it("is disabled when nobody is attached to the system", async () => {
    const view = await renderPlugin({
      ui: wrap(<PageOnCallButton systemId="s1" />),
      as: responder(),
      apis: [
        mockApi(OncallApi, {
          whoIsOnCallForSystem: async () => ({
            ...attached,
            attached: false,
            schedule: null,
          }),
        }),
      ],
    });
    await view.findByRole("button", { name: /Page on-call/ });
    await settle();
    expect(
      (view.getByRole("button", { name: /Page on-call/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

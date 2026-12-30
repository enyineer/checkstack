import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  fireEvent,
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
  type EscalationPolicy,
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
import { PoliciesPage } from "./pages/PoliciesPage";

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

const threeSteps: EscalationPolicy = {
  id: "pol",
  name: "Default",
  description: null,
  repeatCount: 0,
  minSeverity: "info" as const,
  problemKindIds: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  levels: [0, 1, 2].map((position) => ({
    id: `l${position}`,
    position,
    timeoutMinutes: 5,
    callFlowId: null,
    targets: [{ kind: "schedule" as const, id: "sch" }],
  })),
};

const down = () => {
  throw new Error("backend down");
};

const wrap = (ui: React.ReactElement) => ui;

describe("on-call alerts list", () => {
  it("shows an open page with where it is and when it escalates", async () => {
    const view = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: userPersona({
        rules: [
          oncallAccess.page.read.qualifiedId,
          oncallAccess.policy.read.qualifiedId,
          catalogAccess.system.read.qualifiedId,
        ],
      }),
      apis: [
        mockApi(OncallApi, {
          listPages: async () => [basePage],
          listPolicies: async () => [threeSteps],
        }),
      ],
      overrides: [session],
    });
    expect(
      (await view.findAllByText("Checkout is failing")).length,
    ).toBeGreaterThan(0);
    await waitFor(() =>
      expect(view.container.textContent).toContain("Step 2 of 3. Next step in"),
    );
    // Who is handling it is on the row, and on a phone on the card (GH-64).
    expect(view.container.textContent).toContain("Nobody");
  });

  it("shows a failed read as an error, never as an empty list", async () => {
    const view = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: viewer(),
      apis: [mockApi(OncallApi, { listPages: async () => down() })],
      overrides: [session],
    });
    expect(await view.findByText("Could not load the on-call alerts.")).toBeTruthy();
    expect(view.queryByText("No open on-call alerts")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: wrap(<PagesPage />),
      as: viewer(),
      apis: [mockApi(OncallApi, { listPages: async () => [] })],
      overrides: [session],
    });
    expect(await view.findByText("No open on-call alerts")).toBeTruthy();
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

describe("on-call alert timeline", () => {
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
      ev("8", "acknowledged", { user: alice, detail: "voice" }),
      ev("9", "resolved"),
      ev("10", "expired"),
    ];
    const view = await renderPlugin({
      ui: <PageTimeline events={events} />,
      as: viewer(),
    });
    const text = view.container.textContent ?? "";
    for (const expected of [
      "On-call alert opened",
      "Alerted step 1",
      "Slack delivered",
      "Phone call failed: no number saved",
      "Escalated to step 2",
      "Step 3 skipped",
      "Alice became the responder",
      "Alice acknowledged on a phone call",
      "Resolved",
      "Nobody answered after the last step",
    ]) {
      expect(text).toContain(expected);
    }
  });
});

describe("on-call alert detail", () => {
  const detailView = ({
    page = {},
    as = viewer(),
    apis = [],
  }: {
    page?: Partial<Page>;
    as?: ReturnType<typeof viewer>;
    apis?: ReturnType<typeof mockApi>[];
  }) =>
    renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pageDetail,
      routeParams: { pageId: "p1" },
      as,
      apis: [
        mockApi(OncallApi, {
          getPage: async (): Promise<PageDetail> => ({
            page: { ...basePage, ...page },
            events: [ev("1", "opened")],
            syncLinks: [],
          }),
          getPolicy: async () => ({ ...threeSteps, people: [] }),
        }),
        ...apis,
      ],
      overrides: [session],
    });

  it("says which step it is on, and links the problem and the policy by name (GH-66)", async () => {
    const view = await detailView({
      page: { problemId: "pr1" },
      as: userPersona({
        rules: [
          oncallAccess.page.read.qualifiedId,
          oncallAccess.policy.read.qualifiedId,
          catalogAccess.system.read.qualifiedId,
        ],
      }),
    });
    expect(await view.findByText("Timeline")).toBeTruthy();
    await waitFor(() =>
      expect(view.container.textContent).toContain("Step 2 of 3"),
    );
    expect(view.getByText("Current step")).toBeTruthy();
    expect(view.container.textContent).not.toContain("Open the problem");
    expect(
      view.getByRole("link", { name: "Default" }).getAttribute("href"),
    ).toContain("/pol");
  });

  it("says who is handling it right under the title", async () => {
    const view = await detailView({
      page: {
        status: "acknowledged",
        acknowledgedBy: alice,
        acknowledgedAt: new Date(),
        acknowledgedVia: "voice",
      },
    });
    expect(await view.findByText("Alice is handling it")).toBeTruthy();
    expect(view.container.textContent).toContain("Being handled");
  });

  it("offers Acknowledge to somebody who was alerted but may not answer for others", async () => {
    const mine = await detailView({ page: { notifiedMe: true } });
    expect(
      await mine.findByRole("button", { name: /Acknowledge/ }),
    ).toBeTruthy();
    expect(mine.queryByRole("button", { name: /Resolve/ })).toBeNull();
    cleanup();
    const others = await detailView({ page: { notifiedMe: false } });
    await others.findByText("Timeline");
    await settle();
    expect(others.queryByRole("button", { name: /Acknowledge/ })).toBeNull();
  });

  it("shows which other tools it was sent to and how that is going", async () => {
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
    expect(await view.findByText("Sent to other tools")).toBeTruthy();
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
    expect(await failed.findByText("Could not load the on-call alert.")).toBeTruthy();
    cleanup();
    const missing = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.pageDetail,
      routeParams: { pageId: "p1" },
      as: viewer(),
      apis: [mockApi(OncallApi, { getPage: async () => null })],
      overrides: [session],
    });
    expect(await missing.findByText("On-call alert not found")).toBeTruthy();
  });
});

describe("Alert the people on call", () => {
  const step = (timeoutMinutes: number, name: string) => ({
    position: 0,
    timeoutMinutes,
    callFlowId: null,
    users: [{ userId: name, name }],
  });
  const attached = {
    attached: true,
    source: null,
    schedule: { id: "sch", name: "Rotation" },
    policy: null,
    at: new Date(),
    current: [],
    next: [],
    escalation: [step(5, "Ada Okafor"), step(10, "Bo")],
    repeatCount: 0,
    unknownReason: null,
  } satisfies OnCallResult;
  const button = async ({
    as = responder(),
    result = {},
    failing = false,
  }: {
    as?: ReturnType<typeof viewer>;
    result?: Partial<OnCallResult>;
    failing?: boolean;
  }) =>
    renderPlugin({
      ui: wrap(<PageOnCallButton systemId="s1" systemName="checkout-api" />),
      as,
      apis: [
        mockApi(OncallApi, {
          whoIsOnCallForSystem: async () =>
            failing ? down() : { ...attached, ...result },
        }),
      ],
    });
  const name = /Alert the people on call/;

  it("is hidden for a caller who may not alert", async () => {
    const view = await button({ as: viewer() });
    await settle();
    expect(view.queryByRole("button", { name })).toBeNull();
  });

  it("asks with the person, the system and who is next (BC-5)", async () => {
    const view = await button({});
    await waitFor(() =>
      expect(
        (view.getByRole("button", { name }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(view.getByRole("button", { name }));
    const dialog = await view.findByRole("dialog");
    expect(dialog.textContent).toContain("Alert Ada Okafor for checkout-api?");
    expect(dialog.textContent).toContain(
      "If nobody answers in 5 minutes, Bo is next.",
    );
    // Nothing is sent before the answer.
    expect(view.calls.filter((c) => c.procedure === "pageSystem")).toEqual([]);
  });

  it("writes the reason under the button when it cannot be used", async () => {
    const cases = [
      { result: { escalation: [] }, text: "nobody is on call right now" },
      {
        result: { unknownReason: "GoAlert did not answer" },
        text: "GoAlert did not answer",
      },
      { failing: true, text: "Could not load who is on call." },
    ];
    for (const { text, ...options } of cases) {
      const view = await button(options);
      await waitFor(() => expect(view.container.textContent).toContain(text));
      expect(
        (view.getByRole("button", { name }) as HTMLButtonElement).disabled,
      ).toBe(true);
      cleanup();
    }
  });

  it("is left out when nobody is set up to be on call", async () => {
    const view = await button({ result: { attached: false, schedule: null } });
    await settle();
    expect(view.queryByRole("button", { name })).toBeNull();
  });
});

describe("the policy list", () => {
  it("sums up a filter and says when every problem alerts", async () => {
    const view = await renderPlugin({
      ui: wrap(<PoliciesPage />),
      as: userPersona({
        rules: [oncallAccess.policy.read.qualifiedId],
      }),
      apis: [
        mockApi(OncallApi, {
          listPolicies: async () => [
            threeSteps,
            {
              ...threeSteps,
              id: "pol-2",
              name: "Nights",
              minSeverity: "error" as const,
            },
          ],
        }),
      ],
      overrides: [session],
    });
    expect(
      (await view.findAllByText("Critical problems only")).length,
    ).toBeGreaterThan(0);
    expect(view.getAllByText("Every problem").length).toBeGreaterThan(0);
  });
});

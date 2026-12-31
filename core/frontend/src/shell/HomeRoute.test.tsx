import {
  testPluginMetadata,
  NO_TEAM_GRANTS,
} from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import React, { useEffect } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { GatePrincipal } from "@checkstack/common";
import {
  ApiProvider,
  ApiRegistryBuilder,
  ExtensionSlot,
  HomeSectionSlot,
  HomeTopSlot,
  accessApiRef,
  createFrontendPlugin,
  createSlotExtension,
  useReportHomeAttention,
  useReportHomeLayout,
  useReportHomeTopSettled,
  type AccessApi,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { KioskContext, hostPluginRegistry } from "@checkstack/frontend-api/host";
import { PageLayout, SectionCard } from "@checkstack/ui";
import { disclosureContract } from "@checkstack/test-utils-frontend";
import { HomeRoute } from "./HomeRoute";

/**
 * Smoke-test regression: a signed-out Home showed the "Sign in to see your
 * systems" card ABOVE the page's h1. The page title must be the first thing on
 * Home for every caller kind, rendered once.
 */

beforeEach(() => hostPluginRegistry.reset());
afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
});

function accessApi({ principal }: { principal: GatePrincipal }): AccessApi {
  const allowed = () => ({ loading: false, allowed: true });
  return {
    useAccess: allowed,
    useCanAccessType: allowed,
    useSurfaceAccess: allowed,
    useUsableAccess: allowed,
    useGateAccess: allowed,
    useGatePrincipal: () => ({ loading: false, principal }),
    useResourceAccess: () => ({
      loading: false,
      hasGlobal: true,
      canAccess: () => true,
    }),
    useIsAuthenticated: () => ({
      loading: false,
      isAuthenticated: principal.isAuthenticated,
    }),
    useProcedureAccess: allowed,
  };
}

const guest: GatePrincipal = {
  isAuthenticated: false,
  accessRules: [],
  isInAnyTeam: false,
  managesAnyTeam: false,
  teamGrants: NO_TEAM_GRANTS,
};

/** Stands in for HomeTopSlot's guest sign-in card (dashboard-frontend). */
const GuestCard = () => <p>Sign in to see your systems</p>;

/** A section that owns the title, as triage's sections do. */
const TitleSection = () => (
  <PageLayout title="Needs attention" maxWidth="5xl">
    <ExtensionSlot slot={HomeTopSlot} />
    <p>queue</p>
  </PageLayout>
);

const PinnedSection = () => (
  <section>
    <h2>Your dashboards</h2>
  </section>
);

function registerHome({ withTitleSection }: { withTitleSection: boolean }) {
  hostPluginRegistry.register(
    createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "home-test" }),
      extensions: [
        createSlotExtension(HomeTopSlot, { id: "home-test.top", component: GuestCard }),
        ...(withTitleSection
          ? [
              createSlotExtension(HomeSectionSlot, {
                id: "home-test.title",
                metadata: { id: "title", title: "Test title", order: 0, pageTitle: true },
                component: TitleSection,
              }),
            ]
          : []),
        createSlotExtension(HomeSectionSlot, {
          id: "home-test.pinned",
          metadata: { id: "pinned", title: "Test title", order: 100 },
          component: PinnedSection,
        }),
      ],
    }),
  );
}

function renderHome() {
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, accessApi({ principal: guest }))
    .build();
  return render(
    <ApiProvider registry={registry}>
      <MemoryRouter>
        <HomeRoute pluginsInitializing={false} />
      </MemoryRouter>
    </ApiProvider>,
  );
}

/** The page's h1s, and whether the first one precedes the top card. */
function titleFirst({ view }: { view: ReturnType<typeof render> }) {
  const h1s = view.getAllByRole("heading", { level: 1 });
  const card = view.getByText("Sign in to see your systems");
  const firstHeading = view.getAllByRole("heading")[0];
  return {
    titles: h1s.map((h1) => h1.textContent),
    firstHeadingIsTitle: firstHeading === h1s[0],
    cardAfterTitle: Boolean(
      h1s[0].compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
    ),
  };
}

describe("Home's title comes first", () => {
  it("lets the title section render the title, then the top cards (one h1)", async () => {
    registerHome({ withTitleSection: true });
    const view = renderHome();
    await view.findByText("queue");
    expect(titleFirst({ view })).toEqual({
      titles: ["Needs attention"],
      firstHeadingIsTitle: true,
      cardAfterTitle: true,
    });
  });

  it("renders a shell 'Home' title above the cards when no section owns it", async () => {
    registerHome({ withTitleSection: false });
    const view = renderHome();
    await view.findByText("Your dashboards");
    expect(titleFirst({ view })).toEqual({
      titles: ["Home"],
      firstHeadingIsTitle: true,
      cardAfterTitle: true,
    });
  });

  it("renders the 'Home' title above the cards with no section at all", async () => {
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "home-test" }),
        extensions: [
          createSlotExtension(HomeTopSlot, { id: "home-test.top", component: GuestCard }),
        ],
      }),
    );
    const view = renderHome();
    await view.findByText("Sign in to see your systems");
    expect(titleFirst({ view })).toEqual({
      titles: ["Home"],
      firstHeadingIsTitle: true,
      cardAfterTitle: true,
    });
  });
});

// ─── Bands: collapse while red, hidden sections, Customize home ─────────────

/** A lower-band section that shows its one-line row when collapsed. */
const ReliabilitySection = ({ collapsed, setCollapsed }: HomeSectionContext) => (
  <SectionCard
    title="Reliability"
    collapsible
    collapsed={collapsed}
    onCollapsedChange={setCollapsed}
    summary="1 SLO at risk"
  >
    <p>Reliability open</p>
  </SectionCard>
);

const AnnouncementsSection = ({ collapsed }: HomeSectionContext) => (
  <p>{collapsed ? "Announcements collapsed" : "Announcements open"}</p>
);

/** Bumped by a test to re-report new attention data (a refetch). */
const AttentionRevision = React.createContext(1);

/** Stands in for triage: owns the title and reports the attention state. */
let reportedRed = false;
const TriageStandIn = () => {
  const report = useReportHomeAttention();
  const revision = React.useContext(AttentionRevision);
  useEffect(() => {
    report({ red: reportedRed, loaded: true });
  }, [report, revision]);
  useReportHomeTopSettled(true);
  return (
    <PageLayout title="Home" maxWidth="5xl">
      <p>verdict</p>
    </PageLayout>
  );
};

let savedHidden: string[] = [];
const saves: string[][] = [];
const LayoutReporter = () => {
  const report = useReportHomeLayout();
  useEffect(() => {
    report({
      loaded: true,
      hiddenSections: savedHidden,
      setHiddenSections: (ids) => {
        saves.push([...ids]);
      },
    });
  }, [report]);
  return <></>;
};

function registerBands() {
  hostPluginRegistry.register(
    createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "home-bands" }),
      extensions: [
        createSlotExtension(HomeSectionSlot, {
          id: "home-bands.triage",
          metadata: { id: "triage", title: "Test title", order: 0, pageTitle: true },
          component: TriageStandIn,
        }),
        createSlotExtension(HomeSectionSlot, {
          id: "home-bands.reliability",
          metadata: { id: "reliability", order: 220, band: "lower", title: "Reliability" },
          component: ReliabilitySection,
        }),
        createSlotExtension(HomeSectionSlot, {
          id: "home-bands.announcements",
          metadata: { id: "announcements", order: 500, band: "lower", title: "Announcements" },
          component: AnnouncementsSection,
        }),
      ],
    }),
  );
}

const bandsElement = ({ revision = 1 }: { revision?: number } = {}) => {
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, accessApi({ principal: guest }))
    .build();
  return (
    <ApiProvider registry={registry}>
      <MemoryRouter>
        <AttentionRevision.Provider value={revision}>
          <LayoutReporter />
          <HomeRoute pluginsInitializing={false} />
        </AttentionRevision.Provider>
      </MemoryRouter>
    </ApiProvider>
  );
};

function renderBands() {
  return render(bandsElement());
}

describe("Home bands", () => {
  beforeEach(() => {
    reportedRed = false;
    savedHidden = [];
    saves.length = 0;
  });

  it("renders the lower band expanded when nothing is red", async () => {
    registerBands();
    const view = renderBands();
    await view.findByText("verdict");
    expect(view.getByText("Reliability open")).toBeTruthy();
    expect(view.getByText("Announcements open")).toBeTruthy();
  });

  it("collapses every lower section while red, and expands one on click for this visit", async () => {
    reportedRed = true;
    registerBands();
    const view = renderBands();
    await view.findByText("verdict");
    expect(await view.findByText("Announcements collapsed")).toBeTruthy();
    const toggle = view.getByRole("button", { name: "Reliability" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(await view.findByText("Reliability open")).toBeTruthy();
    // The other section stays collapsed.
    expect(view.getByText("Announcements collapsed")).toBeTruthy();
    // The header toggle folds it again (a real collapse path), keeping focus.
    toggle.focus();
    fireEvent.click(toggle);
    expect(view.queryByText("Reliability open")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("keeps the user's fold choice when new attention data arrives", async () => {
    reportedRed = false;
    registerBands();
    const view = renderBands();
    await view.findByText("verdict");
    // Not red: open. The user folds it; Home then turns green->red->green.
    fireEvent.click(view.getByRole("button", { name: "Reliability" }));
    expect(view.queryByText("Reliability open")).toBeNull();
    reportedRed = false;
    view.rerender(bandsElement({ revision: 2 }));
    expect(view.queryByText("Reliability open")).toBeNull();
    // Unfold under red, then a new answer arrives: still unfolded.
    reportedRed = true;
    fireEvent.click(view.getByRole("button", { name: "Reliability" }));
    view.rerender(bandsElement({ revision: 3 }));
    await view.findByText("verdict");
    expect(view.getByText("Reliability open")).toBeTruthy();
  });

  it("does not render a section the user hid, and lists it in Customize home", async () => {
    savedHidden = ["reliability"];
    registerBands();
    const view = renderBands();
    await view.findByText("verdict");
    expect(view.queryByText("Reliability open")).toBeNull();
    expect(view.getByText("Announcements open")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /Customize home/ }));
    const items = await view.findAllByRole("checkbox");
    // Both hideable sections are listed; the top band never is.
    expect(items.length).toBe(2);
    expect(view.queryByLabelText("Home")).toBeNull();
  });

  it("saves the toggled sections", async () => {
    registerBands();
    const view = renderBands();
    await view.findByText("verdict");
    fireEvent.click(view.getByRole("button", { name: /Customize home/ }));
    await act(async () => {
      fireEvent.click(await view.findByLabelText("Announcements"));
    });
    expect(saves).toEqual([["announcements"]]);
  });
});

// ─── No jump while the title section's chunk loads ──────────────────────────

/**
 * Regression (throttled recording): "Get started" (an eager lower section)
 * rendered FIRST, then the code-split triage section arrived and pushed it
 * down, with the page heading appearing above it. Home must show its header
 * frame in the title section's place while the chunk loads, and keep the lower
 * band back until it is in.
 */
describe("Home does not shift while the title section's chunk loads", () => {
  function registerLazyTitle({
    load,
    fallback,
  }: {
    load: () => Promise<{ default: React.ComponentType<HomeSectionContext> }>;
    fallback?: React.ComponentType;
  }) {
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "home-lazy" }),
        extensions: [
          createSlotExtension(HomeSectionSlot, {
            id: "home-lazy.title",
            metadata: { id: "title", title: "Test title", order: 0, pageTitle: true, fallback },
            load,
          }),
          createSlotExtension(HomeSectionSlot, {
            id: "home-lazy.get-started",
            metadata: { id: "get-started", order: 10, band: "lower", title: "Get started" },
            component: () => <p>Get started</p>,
          }),
        ],
      }),
    );
  }

  function renderLazy() {
    const registry = new ApiRegistryBuilder()
      .register(accessApiRef, accessApi({ principal: guest }))
      .build();
    return render(
      <ApiProvider registry={registry}>
        <MemoryRouter>
          <HomeRoute pluginsInitializing={false} />
        </MemoryRouter>
      </ApiProvider>,
    );
  }

  it("shows the section's own header frame, and no lower section, until the chunk arrives", async () => {
    // One promise, like a dynamic import (every call returns the same module).
    let release: (module: { default: React.ComponentType<HomeSectionContext> }) => void = () => {};
    const chunk = new Promise<{ default: React.ComponentType<HomeSectionContext> }>((resolve) => {
      release = resolve;
    });
    registerLazyTitle({
      load: () => chunk,
      fallback: () => (
        <PageLayout title="Home" maxWidth="5xl">
          <p>header frame</p>
        </PageLayout>
      ),
    });
    const view = renderLazy();
    // The heading and its frame are there from the first render ...
    expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Home");
    expect(view.getByText("header frame")).toBeTruthy();
    // ... and the eager lower section did not render ahead of them.
    expect(view.queryByText("Get started")).toBeNull();

    await act(async () => {
      release({
        default: () => {
          useReportHomeTopSettled(true);
          return (
            <PageLayout title="Home" maxWidth="5xl">
              <p>queue</p>
            </PageLayout>
          );
        },
      });
    });
    await view.findByText("queue");
    expect(view.queryByText("header frame")).toBeNull();
    expect(view.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // The lower band follows below, once the top band is in.
    const queue = view.getByText("queue");
    const started = await view.findByText("Get started");
    expect(
      queue.compareDocumentPosition(started) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("falls back to a plain Home header frame when the section supplies none", () => {
    registerLazyTitle({ load: () => new Promise(() => {}) });
    const view = renderLazy();
    expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Home");
    expect(view.queryByText("Get started")).toBeNull();
  });
});

// ─── The lower band waits for the top band's data ───────────────────────────

/**
 * Regression (CLS 0.016 after the loader): the queue's skeleton frame is
 * taller than its real, empty-database answer, so a lower band mounted while
 * the queue loaded moved up when the answer landed. The lower band is held back
 * until the top band reports it settled, and never forever (timeout).
 */
describe("Home's lower band waits for the top band's data", () => {
  let settle: (value: boolean) => void = () => {};
  const SettlingTitle = () => {
    const [settled, setSettled] = React.useState(false);
    settle = setSettled;
    useReportHomeTopSettled(settled);
    return (
      <PageLayout title="Home" maxWidth="5xl">
        <p>{settled ? "queue answered" : "queue loading"}</p>
      </PageLayout>
    );
  };
  function registerSettling() {
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "home-settle" }),
        extensions: [
          createSlotExtension(HomeSectionSlot, {
            id: "home-settle.title",
            metadata: { id: "title", title: "Test title", order: 0, pageTitle: true },
            // Code-split like the real section, so the shell tracks its chunk.
            load: () => Promise.resolve({ default: SettlingTitle }),
          }),
          createSlotExtension(HomeSectionSlot, {
            id: "home-settle.lower",
            metadata: { id: "lower", order: 10, band: "lower", title: "Lower" },
            component: () => <p>lower section</p>,
          }),
        ],
      }),
    );
  }
  function renderSettling({ settleTimeoutMs }: { settleTimeoutMs?: number }) {
    const registry = new ApiRegistryBuilder()
      .register(accessApiRef, accessApi({ principal: guest }))
      .build();
    return render(
      <ApiProvider registry={registry}>
        <MemoryRouter>
          <HomeRoute pluginsInitializing={false} settleTimeoutMs={settleTimeoutMs} />
        </MemoryRouter>
      </ApiProvider>,
    );
  }

  it("keeps the lower band out until the top band settles, then shows it", async () => {
    registerSettling();
    const view = renderSettling({ settleTimeoutMs: 60_000 });
    await view.findByText("queue loading");
    // Give the chunk-settled state a chance to land: still held back.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(view.queryByText("lower section")).toBeNull();
    await act(async () => {
      settle(true);
    });
    expect(await view.findByText("lower section")).toBeTruthy();
  });

  it("keeps the lower band mounted when the top band loads again (LATE-8)", async () => {
    registerSettling();
    const view = renderSettling({ settleTimeoutMs: 60_000 });
    await view.findByText("queue loading");
    await act(async () => settle(true));
    const lower = await view.findByText("lower section");
    await act(async () => settle(false));
    // The same element: it was never unmounted, so none of its reads run again.
    expect(view.getByText("lower section")).toBe(lower);
  });

  it("shows the lower band after the timeout when the top band never reports", async () => {
    registerSettling();
    const view = renderSettling({ settleTimeoutMs: 40 });
    await view.findByText("queue loading");
    expect(await view.findByText("lower section")).toBeTruthy();
  });
});

describe("Home on a wall screen (?kiosk)", () => {
  const renderKiosk = () =>
    render(
      <KioskContext.Provider value={{ active: true, exit: () => {} }}>
        {bandsElement()}
      </KioskContext.Provider>,
    );

  it("uses the whole width and offers no 'Customize home' (AI-21)", async () => {
    reportedRed = false;
    savedHidden = [];
    registerBands();
    const view = renderKiosk();
    await view.findByText("Reliability open");
    expect(view.queryByRole("button", { name: "Customize home" })).toBeNull();
    const band = view.container.querySelector("[data-home-lower-band]");
    expect(band?.className).not.toContain("max-w");
  });

  it("never pulls a section over the one above it (AI-8)", async () => {
    registerBands();
    const view = renderKiosk();
    await view.findByText("Reliability open");
    const classes = [...view.container.querySelectorAll("*")].flatMap((element) => [
      ...element.classList,
    ]);
    expect(classes.filter((name) => /^(?:\w+:)?-m[bty]-/.test(name))).toEqual([]);
  });
});

describe("Home section fold toggle", () => {
  beforeEach(() => {
    reportedRed = true;
    registerBands();
  });
  disclosureContract({
    name: "Home lower-band section",
    render: ({ revision }) => bandsElement({ revision }),
    trigger: ({ container }) =>
      container.querySelector<HTMLElement>(
        "[data-home-section='reliability'] [aria-expanded]",
      ) as HTMLElement,
  });
});

import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { useEffect } from "react";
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
  pluginRegistry,
  useReportHomeAttention,
  useReportHomeLayout,
  type AccessApi,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { PageLayout } from "@checkstack/ui";
import { HomeRoute } from "./HomeRoute";

/**
 * Smoke-test regression: a signed-out Home showed the "Sign in to see your
 * systems" card ABOVE the page's h1. The page title must be the first thing on
 * Home for every caller kind, rendered once.
 */

beforeEach(() => pluginRegistry.reset());
afterEach(() => {
  cleanup();
  pluginRegistry.reset();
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
  manageableTypes: new Set<string>(),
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
  pluginRegistry.register(
    createFrontendPlugin({
      metadata: { pluginId: "home-test" },
      extensions: [
        createSlotExtension(HomeTopSlot, { id: "home-test.top", component: GuestCard }),
        ...(withTitleSection
          ? [
              createSlotExtension(HomeSectionSlot, {
                id: "home-test.title",
                metadata: { id: "title", order: 0, pageTitle: true },
                component: TitleSection,
              }),
            ]
          : []),
        createSlotExtension(HomeSectionSlot, {
          id: "home-test.pinned",
          metadata: { id: "pinned", order: 100 },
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
    pluginRegistry.register(
      createFrontendPlugin({
        metadata: { pluginId: "home-test" },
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
const ReliabilitySection = ({ collapsed, expand }: HomeSectionContext) =>
  collapsed ? (
    <button type="button" onClick={expand}>
      Reliability collapsed
    </button>
  ) : (
    <p>Reliability open</p>
  );

const AnnouncementsSection = ({ collapsed }: HomeSectionContext) => (
  <p>{collapsed ? "Announcements collapsed" : "Announcements open"}</p>
);

/** Stands in for triage: owns the title and reports the attention state. */
let reportedRed = false;
const TriageStandIn = () => {
  const report = useReportHomeAttention();
  useEffect(() => {
    report({ red: reportedRed, loaded: true });
  }, [report]);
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
  pluginRegistry.register(
    createFrontendPlugin({
      metadata: { pluginId: "home-bands" },
      extensions: [
        createSlotExtension(HomeSectionSlot, {
          id: "home-bands.triage",
          metadata: { id: "triage", order: 0, pageTitle: true },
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

function renderBands() {
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, accessApi({ principal: guest }))
    .build();
  return render(
    <ApiProvider registry={registry}>
      <MemoryRouter>
        <LayoutReporter />
        <HomeRoute pluginsInitializing={false} />
      </MemoryRouter>
    </ApiProvider>,
  );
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
    fireEvent.click(view.getByRole("button", { name: "Reliability collapsed" }));
    expect(await view.findByText("Reliability open")).toBeTruthy();
    // The other section stays collapsed.
    expect(view.getByText("Announcements collapsed")).toBeTruthy();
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

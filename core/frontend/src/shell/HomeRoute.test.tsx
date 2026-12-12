import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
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
  type AccessApi,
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

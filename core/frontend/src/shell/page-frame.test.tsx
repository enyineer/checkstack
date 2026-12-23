import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { GlobalScopeContext, type GlobalScopeController } from "@checkstack/frontend-api";
import {
  PageContextContext,
  SHELL_QUERY_META,
  type PageContextController,
} from "@checkstack/frontend-api/host";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { SignalProvider } from "@checkstack/signal-frontend";
import { ShellBreadcrumbs } from "./ShellBreadcrumbs";
import { FreshnessMarker } from "./FreshnessMarker";
import { BreadcrumbsContext } from "./page-context/PageContextProvider";
import type { ShellCrumb } from "./page-context/breadcrumbs.logic";

afterEach(() => cleanup());

const noop = () => {};
const controller = ({ hasContent }: { hasContent: boolean }): PageContextController => ({
  value: {
    routeId: "x.page",
    path: "/x",
    params: {},
    trail: [],
    subjects: [],
    hasContent,
  },
  setRouteLabel: noop,
  setInsertedCrumbs: noop,
  setSubjects: noop,
  setWithoutContent: noop,
});

const scope: GlobalScopeController = {
  scope: {
    environmentId: undefined,
    defaultEnvironmentId: undefined,
    resolved: { start: new Date(0), end: new Date() },
    timeRange: { from: "now-24h", to: "now" },
    refreshSeconds: 60,
    now: new Date(),
    paused: undefined,
    explicit: { environment: false, timeRange: false, refresh: false },
    setEnvironment: noop,
    setTimeRange: noop,
    setRefresh: noop,
    pause: noop,
    resume: noop,
    refresh: noop,
  },
  setPageDefaults: noop,
  reportDefaultEnvironment: noop,
};

function renderTrail({
  crumbs,
  hasContent = true,
  origin,
}: {
  crumbs: ShellCrumb[];
  hasContent?: boolean;
  origin?: { href: string; label: string };
}) {
  return render(
    <MemoryRouter
      initialEntries={[
        { pathname: "/x", state: origin ? { origin } : undefined },
      ]}
    >
      <PageContextContext.Provider value={controller({ hasContent })}>
        <BreadcrumbsContext.Provider value={crumbs}>
          <ShellBreadcrumbs />
        </BreadcrumbsContext.Provider>
      </PageContextContext.Provider>
    </MemoryRouter>,
  );
}

describe("the row above the title", () => {
  const trail: ShellCrumb[] = [{ label: "Systems", to: "/systems" }, { label: "checkout-api" }];

  it("is not there for a page at the top (AI-14, BC-74)", () => {
    expect(renderTrail({ crumbs: [{ label: "Systems" }] }).container.innerHTML).toBe("");
    expect(renderTrail({ crumbs: [] }).container.innerHTML).toBe("");
  });

  it("shows a trail with somewhere to go", () => {
    const view = renderTrail({ crumbs: trail });
    expect(view.getAllByRole("link", { name: "Systems" }).length).toBeGreaterThan(0);
  });

  it("offers only the way back to where the reader came from, on a phone", () => {
    const view = renderTrail({ crumbs: trail, origin: { label: "Home", href: "/" } });
    expect(view.getByRole("link", { name: "Back to Home" }).getAttribute("href")).toBe("/");
    expect(view.getByRole("navigation").className).toContain("max-md:hidden");
  });

  it("is not there above a missing or closed page, which has its own way back", () => {
    expect(renderTrail({ crumbs: trail, hasContent: false }).container.innerHTML).toBe("");
  });
});

function PageRead({ queryKey, fail, shell }: { queryKey: string; fail: () => boolean; shell?: boolean }) {
  useQuery({
    queryKey: [[queryKey]],
    retry: false,
    ...(shell ? { meta: SHELL_QUERY_META } : {}),
    queryFn: async () => {
      if (fail()) throw new Error("backend down");
      return 1;
    },
  });
  return null;
}

async function renderMarker({
  hasContent = true,
  children,
}: {
  hasContent?: boolean;
  children?: React.ReactNode;
}) {
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <SignalProvider backendUrl="http://localhost:1">
        <PageContextContext.Provider value={controller({ hasContent })}>
          <GlobalScopeContext.Provider value={scope}>
            <FreshnessMarker />
          </GlobalScopeContext.Provider>
          {children}
        </PageContextContext.Provider>
      </SignalProvider>
    </QueryClientProvider>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return view;
}

describe("the freshness marker", () => {
  it("is not there on a page without content", async () => {
    const view = await renderMarker({ hasContent: false });
    expect(view.container.innerHTML).toBe("");
  });

  it("says that a read of this page failed, and tries it again", async () => {
    let calls = 0;
    const view = await renderMarker({
      children: <PageRead queryKey="a" fail={() => (calls++, true)} />,
    });
    expect(view.getByRole("status").textContent).toContain("Some data could not be loaded");
    const before = calls;
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Try again" }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(calls).toBe(before + 1);
  });

  it("does not blame the page for a failed read of the shell", async () => {
    const view = await renderMarker({
      children: <PageRead queryKey="b" shell fail={() => true} />,
    });
    expect(view.queryByText("Some data could not be loaded")).toBeNull();
  });
});

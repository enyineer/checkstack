import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import {
  automationAccess,
  automationResourceTypes,
} from "@checkstack/automation-common";

/**
 * Guard: every page of ONE automation (its runs, a run, its artifacts) is
 * routed with a contract-derived gate that admits a team grant on the
 * automation. The page body must use the same verdict. Runs and Run detail
 * gated their body on the GLOBAL read rule (`useAccess`), so a team-scoped
 * reader passed the route and then saw "Access denied". Each page here is
 * rendered for a caller with ONLY a team grant and must not deny them.
 */

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { RunsPage } = await import("./RunsPage");
const { RunDetailPage } = await import("./RunDetailPage");
const { ArtifactsPage } = await import("./ArtifactsPage");

const READ = `${automationAccess.read.pluginId}.${automationAccess.read.id}`;

const PAGES: ReadonlyArray<{
  name: string;
  path: string;
  url: string;
  element: React.ReactElement;
}> = [
  {
    name: "Runs",
    path: "/automations/:automationId/runs",
    url: "/automations/a1/runs",
    element: <RunsPage />,
  },
  {
    name: "Run detail",
    path: "/automations/:automationId/runs/:runId",
    url: "/automations/a1/runs/r1",
    element: <RunDetailPage />,
  },
  {
    name: "Artifacts",
    path: "/automations/:automationId/artifacts",
    url: "/automations/a1/artifacts",
    element: <ArtifactsPage />,
  },
];

function renderPage({ path, url, element }: { path: string; url: string; element: React.ReactElement }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ConfirmProvider>
          <MemoryRouter initialEntries={[url]}>
            <Routes>
              <Route path={path} element={element} />
            </Routes>
          </MemoryRouter>
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("per-automation pages admit a team grant on the automation", () => {
  beforeEach(() => {
    harness.reset();
    harness.setApi("auth.api", { useSession: () => ({ data: null }) });
    harness.setApi("core.rpc", { forPlugin: () => ({}) });
  });

  for (const page of PAGES) {
    it(`${page.name}: a team-scoped reader is not denied`, () => {
      harness.hold([]);
      harness.holdTeam({ types: [automationResourceTypes.automation] });
      const { queryByText } = renderPage(page);
      expect(queryByText("Access denied")).toBeNull();
    });

    it(`${page.name}: a global reader is not denied`, () => {
      harness.hold([READ]);
      const { queryByText } = renderPage(page);
      expect(queryByText("Access denied")).toBeNull();
    });

    it(`${page.name}: a caller with neither sees what a wrong address shows`, () => {
      // "Access denied" for one automation would tell them that it exists.
      harness.hold([]);
      const { queryByText, queryByRole } = renderPage(page);
      expect(queryByText("Access denied")).toBeNull();
      expect(queryByRole("heading", { level: 1, name: / not found$/ })).not.toBeNull();
    });
  }
});

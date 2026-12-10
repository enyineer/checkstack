import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { statusPageAccess } from "@checkstack/status-page-common";

// Snapshot the real module before mocking so it can be restored.
const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
  useSlotExtensions: () => [],
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { StatusPageBuilderPage } = await import("./StatusPageBuilderPage");

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const MANAGE_PAGE = ruleId(statusPageAccess.page.manage);
const PUBLICATION = ruleId(statusPageAccess.publication);

const page = {
  id: "p1",
  title: "Acme status",
  slug: "acme",
  visibility: "public",
  theme: {},
  draftLayout: [],
  published: false,
  customDomain: null,
  publishedEnvironmentIds: [],
  emailSubscriptionsEnabled: false,
  emailSubscribersHourlyQuota: 60,
  emailVerificationRequired: true,
};

function renderPage() {
  // Sections below the builder fetch through react-query directly.
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
    <ToastProvider>
<ConfirmProvider>
      <MemoryRouter initialEntries={["/status-pages/p1"]}>
        <Routes>
          <Route path="/status-pages/:id" element={<StatusPageBuilderPage />} />
        </Routes>
      </MemoryRouter>
    </ConfirmProvider>
</ToastProvider>
    </QueryClientProvider>,
  );
}

describe("StatusPageBuilderPage: publish controls need the publication rule", () => {
  beforeEach(() => {
    harness.reset();
    harness.setQueryData({
      "statuspage.getStatusPage": page,
      "statuspage.listWidgetTypes": { widgetTypes: [] },
    });
  });

  it("lets a page editor save a draft but not publish", () => {
    harness.hold([MANAGE_PAGE]);
    const { queryAllByRole } = renderPage();
    expect(queryAllByRole("button", { name: /save draft/i }).length).toBeGreaterThan(0);
    expect(queryAllByRole("button", { name: /^publish/i })).toHaveLength(0);
  });

  it("shows Publish to the holder of the publication rule", () => {
    harness.hold([MANAGE_PAGE, PUBLICATION]);
    const { queryAllByRole } = renderPage();
    expect(queryAllByRole("button", { name: /^publish/i }).length).toBeGreaterThan(0);
  });
});

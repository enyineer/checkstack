import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { catalogAccess } from "@checkstack/catalog-common";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));
mock.module("@checkstack/auth-frontend", () => ({
  useAccessRules: () => ({
    isAuthenticated: true,
    accessRules: [],
    loading: false,
  }),
}));
mock.module("@checkstack/queue-frontend", () => ({
  QueueLagAlert: () => null,
}));
// The dismissal store is not under test: nothing is dismissed.
mock.module("../../../tips-frontend/src/hooks/useTipState", () => ({
  useTipState: () => ({
    tipId: "dashboard.welcome",
    isDismissed: false,
    isLoading: false,
    dismiss: () => {},
    reset: () => {},
  }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { DashboardWelcomeSection, HomeTopNotices } = await import(
  "./DashboardWelcomeSection"
);

const MANAGE = `${catalogAccess.system.manage.pluginId}.${catalogAccess.system.manage.id}`;

function renderSection() {
  return render(
    <MemoryRouter>
      <DashboardWelcomeSection />
    </MemoryRouter>,
  );
}

describe("Home welcome banner only pushes 'add a system' to people who can", () => {
  beforeEach(() => harness.reset());

  it("a global-rule holder sees the setup push and the action", () => {
    harness.hold([MANAGE]);
    const { queryByText } = renderSection();
    expect(queryByText("Open systems")).not.toBeNull();
    expect(queryByText(/add a system in the/i)).not.toBeNull();
  });

  it("a team creator with no global rule sees it too", () => {
    harness.holdTeam({ canCreate: true });
    const { queryByText } = renderSection();
    expect(queryByText("Open systems")).not.toBeNull();
  });

  it("someone with neither gets the read-only wording and no action", () => {
    const { queryByText } = renderSection();
    expect(queryByText("Open systems")).toBeNull();
    expect(queryByText(/add a system in the/i)).toBeNull();
    expect(queryByText(/lists only the systems that need/i)).not.toBeNull();
  });
});

describe("the top of Home", () => {
  beforeEach(() => harness.reset());

  it("never shows the welcome tip (the tour card greets new users there)", () => {
    harness.hold([MANAGE]);
    const { queryByText } = render(
      <MemoryRouter>
        <HomeTopNotices />
      </MemoryRouter>,
    );
    expect(queryByText("Welcome to Checkstack")).toBeNull();
    expect(queryByText("Open systems")).toBeNull();
  });
});

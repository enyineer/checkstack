import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ToastProvider } from "@checkstack/ui";
import { gitopsAccess } from "@checkstack/gitops-common";

// Snapshot the real module before mocking so it can be restored.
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

const { ProviderList } = await import("./ProviderList");

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const OPERATE = ruleId(gitopsAccess.provider.operate);
const MANAGE = ruleId(gitopsAccess.provider.manage);

const provider = {
  id: "p1",
  type: "github",
  target: "acme/platform",
  pathPattern: "checkstack/**/*.yaml",
  baseUrl: null,
  syncInterval: 300,
  deletionPolicy: "orphan",
  lastSyncAt: null,
  lastSyncError: null,
};

function renderList() {
  return render(
    <ToastProvider>
      <ProviderList />
    </ToastProvider>,
  );
}

describe("ProviderList: sync (operate) vs edit and delete (manage)", () => {
  beforeEach(() => {
    harness.reset();
    // The "Add provider" tip reads the session.
    harness.setApi("auth.api", { useSession: () => ({ data: null }) });
    harness.setQueryData({ "gitops.listProviders": [provider] });
  });

  it("shows no row actions to a reader", () => {
    harness.hold(["gitops.provider.read"]);
    const { queryAllByLabelText } = renderList();
    expect(queryAllByLabelText("Trigger sync")).toHaveLength(0);
    expect(queryAllByLabelText("Edit provider")).toHaveLength(0);
    expect(queryAllByLabelText("Delete provider")).toHaveLength(0);
  });

  it("lets an operator sync a provider but not edit or delete it", () => {
    harness.hold([OPERATE]);
    const { queryAllByLabelText } = renderList();
    expect(queryAllByLabelText("Trigger sync").length).toBeGreaterThan(0);
    expect(queryAllByLabelText("Edit provider")).toHaveLength(0);
    expect(queryAllByLabelText("Delete provider")).toHaveLength(0);
  });

  it("lets a manager sync, edit and delete", () => {
    harness.hold([MANAGE]);
    const { queryAllByLabelText } = renderList();
    expect(queryAllByLabelText("Trigger sync").length).toBeGreaterThan(0);
    expect(queryAllByLabelText("Edit provider").length).toBeGreaterThan(0);
    expect(queryAllByLabelText("Delete provider").length).toBeGreaterThan(0);
  });
});

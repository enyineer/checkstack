import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import * as realSignalFrontend from "@checkstack/signal-frontend";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { scriptPackagesAccess } from "@checkstack/script-packages-common";

// Snapshot the real modules before mocking so they can be restored.
const realFrontendApiModule = { ...realFrontendApi };
const realSignalFrontendModule = { ...realSignalFrontend };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));
mock.module("@checkstack/signal-frontend", () => ({
  ...realSignalFrontendModule,
  useSignal: () => {},
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
  mock.module("@checkstack/signal-frontend", () => realSignalFrontendModule);
});

const { ScriptPackagesSettingsPage } = await import(
  "./ScriptPackagesSettingsPage"
);

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const READ = ruleId(scriptPackagesAccess.read);
const MANAGE = ruleId(scriptPackagesAccess.manage);

function renderPage() {
  return render(
    <ToastProvider>
<ConfirmProvider>
      <MemoryRouter>
        <ScriptPackagesSettingsPage />
      </MemoryRouter>
    </ConfirmProvider>
</ToastProvider>,
  );
}

describe("ScriptPackagesSettingsPage: read-only for the read rule", () => {
  beforeEach(() => {
    harness.reset();
    harness.setQueryData({
      "script-packages.listPackages": {
        items: [{ name: "left-pad", version: "1.3.0", enabled: true }],
      },
    });
  });

  it("shows the allowlist but no control that changes anything to a reader", () => {
    harness.hold([READ]);
    const { queryByText, queryByLabelText } = renderPage();
    expect(queryByText("left-pad@1.3.0")).not.toBeNull();
    expect(queryByText("Install now")).toBeNull();
    expect(queryByText("Audit now")).toBeNull();
    expect(queryByLabelText("Remove left-pad")).toBeNull();
  });

  it("shows install, audit and remove to a manager", () => {
    harness.hold([MANAGE]);
    const { queryByText, queryByLabelText } = renderPage();
    expect(queryByText("Install now")).not.toBeNull();
    expect(queryByText("Audit now")).not.toBeNull();
    expect(queryByLabelText("Remove left-pad")).not.toBeNull();
  });
});

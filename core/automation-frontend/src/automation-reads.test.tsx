import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { AutomationApi, automationResourceTypes } from "@checkstack/automation-common";
import { AuthApi } from "@checkstack/auth-common";
import { AutomationsListPanel } from "./pages/AutomationsListPanel";
import { RunAsServiceAccountPicker } from "./components/RunAsServiceAccountPicker";

/**
 * No false all-clear: a failed automation read is shown as an error, never as
 * "No automations yet" / "No service accounts available"; a team-scoped
 * reader's empty list says "you can see"; a caller who may not read
 * automations gets no list and no call.
 */

afterEach(() => cleanup());

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

/** The registry lists the run-name lookup reads (labels only). */
const registry = {
  listTriggers: async () => ({ items: [] }),
  listActions: async () => ({ items: [] }),
};

const automationCalls = ({
  calls,
  procedure,
}: {
  calls: { pluginId: string; procedure: string }[];
  procedure: string;
}) =>
  calls.filter(
    (call) => call.pluginId === AutomationApi.pluginId && call.procedure === procedure,
  ).length;

describe("Automations list", () => {
  it("shows a failed list as an error, not 'No automations yet'", async () => {
    const view = await renderPlugin({
      ui: <AutomationsListPanel />,
      apis: [mockApi(AutomationApi, { ...registry, listAutomations: backendDown })],
    });
    expect(await view.findByText("Could not load the automations.")).toBeTruthy();
    expect(view.queryByText("No automations yet")).toBeNull();
    expect(view.queryByText("Automate your first response")).toBeNull();
  });

  it("words a team-scoped reader's empty list as 'you can see'", async () => {
    const view = await renderPlugin({
      ui: <AutomationsListPanel />,
      as: teamPersona({
        manageableTypes: [automationResourceTypes.automation],
      }),
      apis: [
        mockApi(AutomationApi, {
          ...registry,
          listAutomations: async () => ({ items: [], total: 0, limit: 100, offset: 0 }),
        }),
      ],
    });
    expect(await view.findByText("No automations you can see")).toBeTruthy();
    expect(view.queryByText("No automations yet")).toBeNull();
  });

  it("never calls the list for a caller who may not read automations", async () => {
    const view = await renderPlugin({
      ui: <AutomationsListPanel />,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(AutomationApi, {
          ...registry,
          listAutomations: async () => ({ items: [], total: 0, limit: 100, offset: 0 }),
        }),
      ],
    });
    await settle();
    expect(automationCalls({ calls: view.calls, procedure: "listAutomations" })).toBe(0);
    expect(view.queryByText("No automations yet")).toBeNull();
  });
});

describe("Run as (service account) picker", () => {
  const picker = (
    <RunAsServiceAccountPicker value={null} onValueChange={() => {}} />
  );

  it("shows a failed read as an error, not 'No service accounts available'", async () => {
    const view = await renderPlugin({
      ui: picker,
      apis: [mockApi(AuthApi, { getBindableApplications: backendDown })],
    });
    expect(await view.findByText("Could not load the service accounts.")).toBeTruthy();
    expect(view.queryByText("No service accounts available")).toBeNull();
  });

  it("says none are available for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: picker,
      apis: [mockApi(AuthApi, { getBindableApplications: async () => [] })],
    });
    expect(await view.findByText("No service accounts available")).toBeTruthy();
  });
});

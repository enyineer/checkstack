import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { Navigate, Route, Routes } from "react-router";
import {
  act,
  cleanup,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  SecretsApi,
  type BackendConfigDto,
  type SecretListItem,
  type SecretUsage,
} from "@checkstack/secrets-common";
import { BackendSetupPage } from "./BackendSetupPage";
import { SecretDetailPage } from "./SecretDetailPage";

afterEach(() => cleanup());

const at = new Date("2026-01-01T00:00:00Z");
const secret: SecretListItem = {
  id: "s1",
  name: "jira_token",
  description: null,
  hasValue: true,
  backend: "local",
  createdBy: null,
  createdAt: at,
  updatedAt: at,
  rotateEveryDays: null,
  rotatedAt: null,
  rotationStatus: "none",
  nextRotationAt: null,
};
const config: BackendConfigDto = {
  activeBackend: "local",
  writable: true,
  backends: [
    { id: "local", label: "Local encrypted store", writable: true, configured: true },
    {
      id: "external",
      label: "External store",
      writable: false,
      configured: true,
      configSchema: { type: "object", properties: { address: { type: "string", title: "Address" } } },
    },
  ],
};
const noUsage: SecretUsage = { references: [], hiddenCounts: {}, inaccessibleSources: [] };
const usedByCheck: SecretUsage = {
  ...noUsage,
  references: [
    {
      secretName: "jira_token",
      sourceId: "healthcheck",
      kindLabel: "Health check",
      objectType: "healthcheck.healthcheck",
      objectId: "c1",
      objectName: "API probe",
    },
  ],
};

describe("one secret", () => {
  const deletes: { name: string; force?: boolean }[] = [];
  const render = ({
    usage = noUsage,
    refuseFirst = false,
    listSecrets = async () => [secret],
  }: {
    usage?: SecretUsage;
    refuseFirst?: boolean;
    listSecrets?: () => Promise<SecretListItem[]>;
  } = {}) => {
    deletes.length = 0;
    return renderPlugin({
      ui: (
        <Routes>
          <Route path="/" element={<Navigate to="/s/jira_token" replace />} />
          <Route path="/s/:name" element={<SecretDetailPage />} />
          <Route path="*" element={<p>left the page</p>} />
        </Routes>
      ),
      apis: [
        mockApi(SecretsApi, {
          listSecrets,
          getSecretUsage: async () => usage,
          getBackendConfig: async () => config,
          deleteSecret: async (input) => {
            deletes.push(input);
            if (refuseFirst && input.force !== true) {
              throw Object.assign(new Error("It is used by Automation Nightly."), { code: "CONFLICT" });
            }
            return { success: true };
          },
        }),
      ],
    });
  };
  type View = Awaited<ReturnType<typeof render>>;
  const askToDelete = async (view: View) => {
    const more = await view.findByRole("button", { name: /More actions/ });
    act(() => more.click());
    act(() => view.getByRole("menuitem", { name: "Delete" }).click());
    expect(await view.findByText("Delete jira_token?")).toBeTruthy();
  };
  const confirm = (view: View) =>
    act(() => view.getByRole("button", { name: "Delete secret" }).click());

  it("has one main action, and no fact without a value", async () => {
    const view = await render();
    expect(await view.findByRole("button", { name: "Replace value" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "Delete" })).toBeNull();
    for (const [label, value] of [
      ["Kept in", "Local encrypted store"],
      ["Last replaced", "Never"],
      ["Replacement schedule", "No schedule"],
    ] as const) {
      expect(view.getByText(label).closest("div")?.textContent).toContain(value);
    }
  });

  it("keeps the facts and says so when they could not be refreshed", async () => {
    let backendDown = false;
    const view = await render({
      listSecrets: async () => {
        if (backendDown) throw new Error("backend down");
        return [secret];
      },
    });
    await view.findByText("Kept in");
    backendDown = true;
    await act(async () => {
      await view.refetchAll();
    });
    expect(await view.findByText("Could not refresh this secret.")).toBeTruthy();
    expect(view.getByText("Kept in")).toBeTruthy();
  });

  it("deletes an unused secret after one question, then leaves the page", async () => {
    const view = await render();
    await view.findByText("Nothing uses this secret.");
    await askToDelete(view);
    expect(view.getByText(/Nothing uses it\. This cannot be undone\./)).toBeTruthy();
    confirm(view);
    expect(await view.findByText("left the page")).toBeTruthy();
    expect(deletes).toEqual([{ name: "jira_token", force: false }]);
  });

  it("names what still uses it in the question", async () => {
    const view = await render({ usage: usedByCheck });
    await view.findByText("API probe");
    await askToDelete(view);
    const dialog = view.getByRole("dialog");
    expect(dialog.textContent).toContain("It is still in use");
    expect(dialog.textContent).toContain("API probe");
    confirm(view);
    await waitFor(() => expect(deletes).toEqual([{ name: "jira_token", force: true }]));
  });

  it("does not claim it is unused when the usage could not be read fully", async () => {
    const view = await render({ usage: { ...noUsage, inaccessibleSources: ["telemetry"] } });
    await view.findByText(/may still be in use/);
    await askToDelete(view);
    expect(view.getByRole("dialog").textContent).toContain("something may stop working");
    expect(view.getByRole("dialog").textContent).not.toContain("Nothing uses it");
  });

  it("asks again with the reason when something started to use it meanwhile", async () => {
    const view = await render({ refuseFirst: true });
    await view.findByText("Nothing uses this secret.");
    await askToDelete(view);
    confirm(view);
    expect(await view.findByText("It is used by Automation Nightly.")).toBeTruthy();
    expect(view.queryByText("left the page")).toBeNull();
    confirm(view);
    expect(await view.findByText("left the page")).toBeTruthy();
    expect(deletes.map(({ force }) => force)).toEqual([false, true]);
  });
});

describe("Where secrets are kept", () => {
  const render = () =>
    renderPlugin({
      ui: <BackendSetupPage />,
      apis: [
        mockApi(SecretsApi, {
          listSecrets: async () => [secret],
          getBackendConfig: async () => config,
        }),
      ],
    });

  it("offers no test for the local store, which has no connection (GH-76)", async () => {
    const view = await render();
    expect(await view.findByRole("heading", { name: "Where to keep secrets" })).toBeTruthy();
    expect(view.queryByRole("heading", { name: "Test" })).toBeNull();
    expect(view.queryByText(/Not tested yet/)).toBeNull();
    expect(view.queryByText(/Saves the settings of/)).toBeNull();
  });

  it("offers one for a store with a connection", async () => {
    const view = await render();
    const option = await view.findByRole("radio", { name: /External store/ });
    act(() => option.click());
    expect(await view.findByRole("heading", { name: "Test" })).toBeTruthy();
    expect(view.getAllByText(/Not tested yet/).length).toBeGreaterThan(0);
  });
});

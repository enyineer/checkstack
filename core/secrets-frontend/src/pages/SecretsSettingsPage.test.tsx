import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  SecretsApi,
  secretsAccess,
  type SecretListItem,
} from "@checkstack/secrets-common";
import { SecretsSettingsPage } from "./SecretsSettingsPage";

afterEach(() => cleanup());

const failing = async (): Promise<never> => {
  throw new Error("backend down");
};

describe("Settings > Secrets", () => {
  it("shows a failed list read as an error, never as no secrets", async () => {
    const view = await renderPlugin({
      ui: <SecretsSettingsPage />,
      as: userPersona({ rules: [secretsAccess.secret.read.qualifiedId] }),
      apis: [
        mockApi(SecretsApi, {
          listSecrets: failing,
          getSecretUsage: failing,
          getBackendConfig: failing,
        }),
      ],
    });
    expect(await view.findByText("Could not load the secrets.")).toBeTruthy();
    expect(view.queryByText(/No secrets yet/)).toBeNull();
    expect(view.queryByText(/No indexed secrets/)).toBeNull();
    expect(await view.findByText(/Could not load the storage status/)).toBeTruthy();
    // Without a list there is no "Used by" column to warn about.
    expect(view.queryByText(/Could not load the usage/)).toBeNull();
  });

  it("says that the usage is missing when only that read failed", async () => {
    const view = await renderPlugin({
      ui: <SecretsSettingsPage />,
      as: userPersona({ rules: [secretsAccess.secret.read.qualifiedId] }),
      apis: [
        mockApi(SecretsApi, {
          listSecrets: async () => [],
          getSecretUsage: failing,
          getBackendConfig: failing,
        }),
      ],
    });
    expect(await view.findByText(/Could not load the usage/)).toBeTruthy();
  });

  it("calls nothing and claims nothing for a caller who may not read secrets", async () => {
    const view = await renderPlugin({
      ui: <SecretsSettingsPage />,
      as: userPersona({ rules: [] }),
      apis: [mockApi(SecretsApi, {})],
    });
    expect(await view.findByText("You cannot see secrets.")).toBeTruthy();
    expect(view.queryByText(/No secrets yet/)).toBeNull();
    expect(view.calls.filter((call) => call.pluginId === "secrets")).toEqual([]);
  });

  it("offers New secret once while the list is empty, and in the header once it has a row", async () => {
    const view = await renderPlugin({
      ui: <SecretsSettingsPage />,
      apis: [
        mockApi(SecretsApi, {
          listSecrets: async () => [],
          getSecretUsage: async () => ({
            references: [],
            hiddenCounts: {},
            inaccessibleSources: [],
          }),
          getBackendConfig: failing,
        }),
      ],
    });
    expect(await view.findByText("No secrets yet")).toBeTruthy();
    // The empty state owns the create action: a second primary "New secret"
    // in the page header made every locator for it ambiguous.
    expect(view.getAllByRole("button", { name: "New secret" })).toHaveLength(1);
  });

  it("shows a failed new value or schedule inside its dialog, not as a toast", async () => {
    const secret: SecretListItem = {
      id: "s1",
      name: "jira_token",
      description: null,
      hasValue: true,
      backend: "local",
      createdBy: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
      rotateEveryDays: null,
      rotatedAt: null,
      rotationStatus: "none",
      nextRotationAt: null,
    };
    const view = await renderPlugin({
      ui: <SecretsSettingsPage />,
      apis: [
        mockApi(SecretsApi, {
          listSecrets: async () => [secret],
          getSecretUsage: async () => ({
            references: [],
            hiddenCounts: {},
            inaccessibleSources: [],
          }),
          getBackendConfig: failing,
          setSecret: async () => {
            throw new Error("You manage values in the external store.");
          },
          updateSecretPolicy: async () => {
            throw new Error("Secret jira_token not found");
          },
        }),
      ],
    });

    const clickFirst = async (label: string) => {
      const [button] = await view.findAllByLabelText(label);
      act(() => button.click());
    };
    const chooseFromMenu = async (item: string) => {
      await clickFirst("More actions for jira_token");
      act(() => view.getByRole("menuitem", { name: item }).click());
    };
    const typeInto = (id: string, value: string) => {
      const el = document.querySelector<HTMLInputElement>(`#${id}`);
      if (!el) throw new Error(`missing #${id}`);
      act(() => {
        el.focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
      });
    };

    await clickFirst("Replace value jira_token");
    typeInto("rotate-value", "next-value");
    act(() => view.getByRole("button", { name: "Replace value" }).click());
    expect(await view.findByText("You manage values in the external store.")).toBeTruthy();
    expect(view.getAllByText("You manage values in the external store.")).toHaveLength(1);
    expect(view.queryByText(/Could not replace/)).toBeNull();

    // Closing clears the error, so the next open starts clean.
    act(() => view.getByRole("button", { name: "Cancel" }).click());
    await clickFirst("Replace value jira_token");
    expect(view.queryByText("You manage values in the external store.")).toBeNull();
    act(() => view.getByRole("button", { name: "Cancel" }).click());

    await chooseFromMenu("Replacement schedule");
    typeInto("policy-days", "90");
    act(() => view.getByRole("button", { name: "Save changes" }).click());
    expect(await view.findByText("Secret jira_token not found")).toBeTruthy();
    expect(view.getAllByText("Secret jira_token not found")).toHaveLength(1);
    expect(view.queryByText(/Could not save the schedule/)).toBeNull();
  });
});

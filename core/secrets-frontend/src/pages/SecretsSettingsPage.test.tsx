import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { SecretsApi, secretsAccess } from "@checkstack/secrets-common";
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
    expect(await view.findByText("Could not load secrets")).toBeTruthy();
    expect(view.queryByText(/No secrets yet/)).toBeNull();
    expect(view.queryByText(/No indexed secrets/)).toBeNull();
    expect(await view.findByText(/storage status could not be loaded/)).toBeTruthy();
    expect(view.getByText(/Usage could not be loaded/)).toBeTruthy();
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
});

import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { AuthApi } from "@checkstack/auth-common";
import { SecretsApi } from "@checkstack/secrets-common";
import { SecretPicker, matchSecretNames } from "./SecretPicker";

afterEach(cleanup);

describe("matchSecretNames", () => {
  it("matches any part of the name, ignoring case and surrounding space", () => {
    expect(matchSecretNames({ names: ["login_password", "api_key"], query: " PASS " })).toEqual(["login_password"]);
    expect(matchSecretNames({ names: ["a", "b"], query: "" })).toEqual(["a", "b"]);
  });
});

describe("SecretPicker", () => {
  it("hands back the picked secret and shows the current choice in the field variant", async () => {
    const picked: string[] = [];
    const view = await renderPlugin({
      as: adminPersona(),
      apis: [
        mockApi(SecretsApi, {}),
        mockApi(AuthApi, { getMyTeams: async () => ({ teams: [], managedTeams: [] }) }),
      ],
      ui: (
        <SecretPicker
          variant="field"
          label="Secret"
          value="api_key"
          secretNames={["login_password", "api_key"]}
          onPick={(name) => picked.push(name)}
        />
      ),
    });
    const trigger = view.getByRole("button", { name: "Secret: api_key" });
    expect(trigger.textContent).toContain("api_key");
    await act(async () => fireEvent.click(trigger));
    await act(async () => fireEvent.click(await view.findByRole("option", { name: "login_password" })));
    expect(picked).toEqual(["login_password"]);
  });
});

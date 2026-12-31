import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  typeInto,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  ScriptPackagesApi,
  scriptPackagesAccess,
} from "@checkstack/script-packages-common";
import { RegistrySettings } from "./RegistrySettings";

afterEach(() => cleanup());

const config = {
  registryUrl: "https://npm.acme.test/npm/",
  scopedRegistries: [],
  hasAuthToken: true,
  ignoreScripts: true,
};

const setup = async () => {
  const view = await renderPlugin({
    ui: <RegistrySettings config={config} />,
    as: userPersona({ rules: [scriptPackagesAccess.manage.qualifiedId] }),
    apis: [
      mockApi(ScriptPackagesApi, { setRegistryConfig: async () => config }),
    ],
  });
  const address = await view.findByLabelText("Address");
  const token = await view.findByLabelText(/Access token/);
  const saveIsOff = () =>
    view.getByRole("button", { name: /Save/ }).hasAttribute("disabled");
  return { address, token, saveIsOff };
};

describe("RegistrySettings", () => {
  it("asks for the token again when the address changes", async () => {
    const { address, token, saveIsOff } = await setup();
    typeInto({ element: address, value: "https://npm.acme.test/other/" });
    expect(saveIsOff()).toBe(true);
    typeInto({ element: address, value: "https://other.test/" });
    expect(token.getAttribute("placeholder")).toBe(
      "Enter it again for the new address",
    );
    expect(saveIsOff()).toBe(true);
    typeInto({ element: token, value: "new-token" });
    expect(saveIsOff()).toBe(false);
  });

  it("keeps the token for the same address written differently", async () => {
    const { address, saveIsOff } = await setup();
    typeInto({ element: address, value: "https://npm.acme.test/npm" });
    expect(saveIsOff()).toBe(false);
  });
});

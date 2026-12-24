import { expect, it } from "bun:test";
import { pluginHttpPath } from "./plugin-http-handlers";

it("puts a plugin's handler below the plugin, with or without the slash", () => {
  const at = (path: string) => pluginHttpPath({ pluginId: "auth-saml", path });
  expect(at("/saml/login")).toBe("/api/auth-saml/saml/login");
  expect(at("saml/login")).toBe("/api/auth-saml/saml/login");
  expect(at("/")).toBe("/api/auth-saml");
});

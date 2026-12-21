import { describe, expect, test } from "bun:test";
import { directoryKeyLabel, entityDisplayName } from "./entity-display";

describe("entityDisplayName", () => {
  test("shows only the entity name", () => {
    expect(entityDisplayName({ entityRef: "component:default/checkout-api" })).toBe(
      "checkout-api",
    );
  });
  test("keeps a ref without a namespace as is", () => {
    expect(entityDisplayName({ entityRef: "checkout-api" })).toBe("checkout-api");
  });
});

describe("directoryKeyLabel", () => {
  test("names known keys and keeps the key", () => {
    expect(directoryKeyLabel({ key: "backstage.io/ldap-dn" })).toBe(
      "LDAP distinguished name (backstage.io/ldap-dn)",
    );
  });
  test("passes unknown keys through", () => {
    expect(directoryKeyLabel({ key: "custom/key" })).toBe("custom/key");
  });
});

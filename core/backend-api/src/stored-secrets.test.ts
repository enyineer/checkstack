import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { configString, secret, storedSecretFieldsOf } from "./index";

const schema = z.object({
  host: configString({}),
  password: secret({}),
  token: secret({}).optional(),
});

describe("storedSecretFieldsOf", () => {
  it("lists only the secret fields that hold a value", () => {
    expect(
      storedSecretFieldsOf({ schema, data: { host: "h", password: "x", token: "" } }),
    ).toEqual(["password"]);
  });

  it("sees a secret wrapped in optional", () => {
    expect(
      storedSecretFieldsOf({ schema, data: { token: "t" } }),
    ).toEqual(["token"]);
  });

  it("is empty when nothing is stored or the config does not exist", () => {
    expect(storedSecretFieldsOf({ schema, data: { host: "h" } })).toEqual([]);
    expect(storedSecretFieldsOf({ schema, data: undefined })).toEqual([]);
  });
});

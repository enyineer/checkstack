import { describe, expect, it } from "bun:test";
import { PASSWORD_ACCOUNT_PROVIDER_ID } from "@checkstack/auth-common";
import { credentialStrategy } from "./index";

describe("credential strategy declaration", () => {
  it("declares what the platform used to decide by id", () => {
    expect(credentialStrategy.kind).toBe("local-credential");
    expect(credentialStrategy.defaultEnabled).toBe(true);
    expect(credentialStrategy.requiresManualRegistration).toBe(true);
    // better-auth's password account provider id: the registry requires it.
    expect(credentialStrategy.id).toBe(PASSWORD_ACCOUNT_PROVIDER_ID);
    expect(credentialStrategy.clientFlow).toBeUndefined();
  });

  it("has an empty, versioned config", () => {
    expect(credentialStrategy.config.version).toBe(1);
    expect(credentialStrategy.config.schema.safeParse({}).success).toBe(true);
  });
});

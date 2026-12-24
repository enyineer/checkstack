import { describe, expect, it } from "bun:test";
import { REGISTRATION_CLOSED_CODE } from "@checkstack/auth-common";
import { selfServiceUserCreationRefusal } from "./user-create-guard";

describe("selfServiceUserCreationRefusal", () => {
  it("refuses sign-up before onboarding created the first admin", () => {
    expect(
      selfServiceUserCreationRefusal({
        anyUserExists: false,
        registrationAllowed: true,
      }),
    ).toMatchObject({
      code: "setup_not_done",
      message: expect.stringContaining("create the first administrator account"),
    });
  });

  it("refuses sign-up when registration is disabled", () => {
    expect(
      selfServiceUserCreationRefusal({
        anyUserExists: true,
        registrationAllowed: false,
      }),
    ).toMatchObject({
      code: REGISTRATION_CLOSED_CODE,
      message: expect.stringContaining("disabled"),
    });
  });

  it("allows sign-up after onboarding with registration enabled", () => {
    expect(
      selfServiceUserCreationRefusal({
        anyUserExists: true,
        registrationAllowed: true,
      }),
    ).toBeUndefined();
  });
});

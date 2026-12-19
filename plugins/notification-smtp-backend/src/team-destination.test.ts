import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { smtpStrategy } from "./index";

// A team channel's address must validate, describe itself without secrets and
// map onto what send() reads, or team alerts go nowhere.
const team = smtpStrategy.team!;
const address = { email: "payments@acme.example" };

describe("smtp team destination", () => {
  it("accepts a valid address and rejects a malformed one", () => {
    expect(team.address.safeValidate(address).success).toBe(true);
    expect(team.address.safeValidate({ email: "not-an-email" }).success).toBe(false);
  });

  it("describes the address", () => {
    expect(team.describe({ address })).toBe("payments@acme.example");
  });

  it("hands send() the address as contact and user config", () => {
    const recipient = team.toRecipient({ address });
    expect(recipient.contact).toBe("payments@acme.example");
    expect(recipient.userConfig).toBeUndefined();
  });

  it("explains where to find the address", () => {
    expect(resolveNotificationInstructions({ instructions: team.instructions, publicBaseUrl: undefined })?.length ?? 0).toBeGreaterThan(20);
  });
});

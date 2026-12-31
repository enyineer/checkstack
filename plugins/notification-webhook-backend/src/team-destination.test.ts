import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { webhookStrategy } from "./index";

// A team channel's address must validate, describe itself without secrets and
// map onto what send() reads, or team alerts go nowhere.
const team = webhookStrategy.team!;
const address = { url: "https://hooks.example.com/t/SECRET-TOKEN" };

describe("webhook team destination", () => {
  it("accepts a valid address and rejects a malformed one", () => {
    expect(team.address.safeValidate(address).success).toBe(true);
    expect(team.address.safeValidate({ url: "not a url" }).success).toBe(false);
  });

  it("describes the address", () => {
    expect(team.describe({ address })).toBe("hooks.example.com");
  });

  it("never shows the token in the description", () => {
    expect(team.describe({ address })).not.toContain("SECRET-TOKEN");
  });

  it("hands send() the address as contact and user config", () => {
    const recipient = team.toRecipient({ address });
    expect(recipient.contact).toBe("https://hooks.example.com/t/SECRET-TOKEN");
    expect(recipient.userConfig).toEqual(address);
  });

  it("explains where to find the address", () => {
    expect(
      resolveNotificationInstructions({
        instructions: team.instructions,
        publicBaseUrl: undefined,
      })?.length ?? 0,
    ).toBeGreaterThan(20);
  });
});

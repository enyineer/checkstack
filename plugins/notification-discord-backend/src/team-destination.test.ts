import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { discordStrategy } from "./index";

// A team channel's address must validate, describe itself without secrets and
// map onto what send() reads, or team alerts go nowhere.
const team = discordStrategy.team!;
const address = { webhookUrl: "https://discord.com/api/webhooks/1/SECRET" };

describe("discord team destination", () => {
  it("accepts a valid address and rejects a malformed one", () => {
    expect(team.address.safeValidate(address).success).toBe(true);
    expect(team.address.safeValidate({ webhookUrl: "nope" }).success).toBe(false);
  });

  it("describes the address", () => {
    expect(team.describe({ address })).toBe("Discord channel webhook");
  });

  it("never shows the token in the description", () => {
    expect(team.describe({ address })).not.toContain("SECRET");
  });

  it("hands send() the address as contact and user config", () => {
    const recipient = team.toRecipient({ address });
    expect(recipient.contact).toBe("https://discord.com/api/webhooks/1/SECRET");
    expect(recipient.userConfig).toEqual(address);
  });

  it("explains where to find the address", () => {
    expect(resolveNotificationInstructions({ instructions: team.instructions, publicBaseUrl: undefined })?.length ?? 0).toBeGreaterThan(20);
  });
});

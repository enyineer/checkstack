import { resolveNotificationInstructions } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { telegramStrategy } from "./index";

// A team channel's address must validate, describe itself without secrets and
// map onto what send() reads, or team alerts go nowhere.
const team = telegramStrategy.team!;
const address = { chatId: "-1001234" };

describe("telegram team destination", () => {
  it("accepts a valid address and rejects a malformed one", () => {
    expect(team.address.safeValidate(address).success).toBe(true);
    expect(team.address.safeValidate({ chatId: "" }).success).toBe(false);
  });

  it("describes the address", () => {
    expect(team.describe({ address })).toBe("Telegram chat -1001234");
  });

  it("hands send() the address as contact and user config", () => {
    const recipient = team.toRecipient({ address });
    expect(recipient.contact).toBe("-1001234");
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

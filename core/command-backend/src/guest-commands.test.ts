import { describe, expect, test } from "bun:test";
import { filterGuestCommands } from "./guest-commands";

const notificationSettings = { type: "command", id: "notification.settings" };
const manageSlos = {
  type: "command",
  id: "slo.manage-slos",
  requiredAccessRules: ["slo.slo.read"],
};
const systemResult = { type: "entity", id: "catalog.system.1" };

describe("filterGuestCommands", () => {
  test("hides a command without rules from guests", () => {
    expect(
      filterGuestCommands({ items: [notificationSettings], anonymousRules: [] }),
    ).toEqual([]);
  });

  test("hides a command whose rule the Anonymous role lacks (the 1.0 default)", () => {
    expect(
      filterGuestCommands({
        items: [manageSlos],
        anonymousRules: ["statuspage.published.read", "triage.wall.read"],
      }),
    ).toEqual([]);
  });

  test("shows it once an admin grants the rule to the Anonymous role", () => {
    expect(
      filterGuestCommands({ items: [manageSlos], anonymousRules: ["slo.slo.read"] }),
    ).toEqual([manageSlos]);
  });

  test("leaves entity results to their provider's own filtering", () => {
    expect(
      filterGuestCommands({ items: [systemResult], anonymousRules: [] }),
    ).toEqual([systemResult]);
  });
});

describe("filterGuestCommands - level implication", () => {
  test("a manage grant on the Anonymous role satisfies a read-gated command", () => {
    expect(
      filterGuestCommands({
        items: [manageSlos],
        anonymousRules: ["slo.slo.manage"],
      }),
    ).toEqual([manageSlos]);
  });
});

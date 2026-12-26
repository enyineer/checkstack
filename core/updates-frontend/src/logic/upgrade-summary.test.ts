import { describe, expect, it } from "bun:test";
import type { UpgradeSummary } from "@checkstack/updates-common";
import { LocalTipIdSchema } from "@checkstack/tips-common";
import { upgradeBannerText, upgradeNoticeId } from "./upgrade-summary";

const entry = (kind: "changed" | "action", id: string): UpgradeSummary["entries"][number] => ({
  id,
  kind,
  title: "t",
  body: "b",
  link: null,
});
const upgrade = { from: null, to: "1.0.0-rc.19", upgradedAt: null };

describe("the upgrade notice", () => {
  it("puts what needs a person first", () => {
    expect(
      upgradeBannerText({ entries: [entry("action", "a.x"), entry("changed", "a.y"), entry("changed", "a.z")] }),
    ).toBe(
      "Your data was moved over automatically. 1 thing needs your attention, 2 things work differently.",
    );
  });

  it("comes back when a new action appears, not when a change does", () => {
    const before = upgradeNoticeId({ upgrade, entries: [entry("changed", "a.y")] });
    expect(upgradeNoticeId({ upgrade, entries: [entry("changed", "a.y"), entry("changed", "a.z")] })).toBe(before);
    const after = upgradeNoticeId({ upgrade, entries: [entry("changed", "a.y"), entry("action", "saml.transient")] });
    expect(after).not.toBe(before);
    expect(LocalTipIdSchema.safeParse(after).success).toBe(true);
  });
});

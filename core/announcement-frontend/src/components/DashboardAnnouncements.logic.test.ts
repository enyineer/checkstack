import { describe, expect, it } from "bun:test";
import { selectCardAnnouncements } from "./DashboardAnnouncements";

const items = [
  { id: "a", displayMode: "banner" },
  { id: "b", displayMode: "dashboard" },
  { id: "c", displayMode: "both" },
];

describe("selectCardAnnouncements", () => {
  it("shows dashboard and both on a dashboard", () => {
    expect(
      selectCardAnnouncements({ announcements: items, skipShownAsBanner: false }).map(
        (a) => a.id,
      ),
    ).toEqual(["b", "c"]);
  });

  it("leaves banner announcements to the banner on Home (UX critic L9)", () => {
    expect(
      selectCardAnnouncements({ announcements: items, skipShownAsBanner: true }).map(
        (a) => a.id,
      ),
    ).toEqual(["b"]);
  });
});

import { describe, expect, it } from "bun:test";
import { addDashboardHref, wantsNewDashboard } from "./system-hub.logic";

describe("addDashboardHref", () => {
  it("opens the tab of the system and asks for the create dialog", () => {
    const url = new URL(addDashboardHref({ systemId: "s1" }), "http://localhost");
    expect(url.pathname).toBe("/systems/s1/dashboards");
    expect(wantsNewDashboard({ searchParams: url.searchParams })).toBe(true);
  });

  it("does not open the dialog for a plain link", () => {
    expect(wantsNewDashboard({ searchParams: new URLSearchParams() })).toBe(false);
  });
});

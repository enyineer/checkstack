import { describe, expect, it } from "bun:test";
import { showGuestSignInCard } from "./guest-home.logic";

const base = {
  sessionLoading: false,
  accessLoading: false,
  isAuthenticated: false,
};

describe("showGuestSignInCard", () => {
  it("shows the card to a guest holding no rules", () => {
    expect(showGuestSignInCard({ ...base, grantedRules: [] })).toBe(true);
  });

  it("shows the card to a guest holding unrelated rules", () => {
    expect(
      showGuestSignInCard({ ...base, grantedRules: ["catalog.system.read"] }),
    ).toBe(true);
  });

  it("hides the card when the Anonymous role holds View problems", () => {
    expect(
      showGuestSignInCard({ ...base, grantedRules: ["triage.issues.read"] }),
    ).toBe(false);
    expect(showGuestSignInCard({ ...base, grantedRules: ["*"] })).toBe(false);
  });

  it("never shows the card to a signed-in visitor", () => {
    expect(
      showGuestSignInCard({ ...base, isAuthenticated: true, grantedRules: [] }),
    ).toBe(false);
  });

  it("waits for the session and the rules before deciding", () => {
    expect(
      showGuestSignInCard({ ...base, sessionLoading: true, grantedRules: [] }),
    ).toBe(false);
    expect(
      showGuestSignInCard({ ...base, accessLoading: true, grantedRules: [] }),
    ).toBe(false);
  });
});

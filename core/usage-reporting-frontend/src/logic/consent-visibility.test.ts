import { describe, expect, it } from "bun:test";
import { shouldShowConsent } from "./consent-visibility";

const asking = { needsDecision: true, source: "admin" } as const;
const base = {
  signedIn: true,
  kiosk: false,
  status: asking,
};

describe("shouldShowConsent", () => {
  it("shows to a signed-in admin who still has to decide", () => {
    expect(shouldShowConsent(base)).toBe(true);
  });

  it("never shows before the status is known", () => {
    expect(shouldShowConsent({ ...base, status: undefined })).toBe(false);
  });

  it("does not show when no decision is needed (non-admins always get false)", () => {
    expect(
      shouldShowConsent({
        ...base,
        status: { needsDecision: false, source: "admin" },
      }),
    ).toBe(false);
  });

  it("does not show when the environment fixes the level", () => {
    expect(
      shouldShowConsent({
        ...base,
        status: { needsDecision: true, source: "environment" },
      }),
    ).toBe(false);
  });

  it("does not show to a signed-out visitor or in kiosk mode", () => {
    expect(shouldShowConsent({ ...base, signedIn: false })).toBe(false);
    expect(shouldShowConsent({ ...base, kiosk: true })).toBe(false);
  });

  it("has no way to postpone: it shows on every load until a level is chosen", () => {
    // No dismissal input exists; the same inputs always give the same answer.
    expect(shouldShowConsent(base)).toBe(true);
    expect(shouldShowConsent(base)).toBe(true);
    expect(Object.keys(base)).not.toContain("dismissedThisSession");
  });
});

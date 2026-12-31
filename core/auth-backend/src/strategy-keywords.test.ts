import { describe, expect, it } from "bun:test";
import {
  accessSettingsPage,
  profileSettingsPage,
  signInSettingsPage,
} from "@checkstack/auth-common";
import { strategySearchKeywords } from "./strategy-keywords";

describe("strategySearchKeywords", () => {
  it("is empty without strategies", () => {
    expect(strategySearchKeywords({ strategies: [] })).toEqual([]);
  });

  it("contributes every registered strategy's id, label and keywords to the sign-in sections", () => {
    const contributions = strategySearchKeywords({
      strategies: [
        { id: "github", label: "GitHub", keywords: ["social login"] },
        { id: "acme-sso.oidc", label: "Acme SSO" },
      ],
    });
    expect(contributions.map((c) => `${c.pageId}/${c.sectionId}`)).toEqual([
      `${signInSettingsPage.id}/strategies`,
      `${accessSettingsPage.id}/link-requests`,
      `${profileSettingsPage.id}/sign-in-methods`,
    ]);
    for (const contribution of contributions) {
      expect(contribution.keywords).toEqual([
        "github",
        "GitHub",
        "social login",
        "acme-sso.oidc",
        "Acme SSO",
      ]);
    }
  });

  it("static settings definitions name no vendor (they derive from the strategies)", () => {
    const text = JSON.stringify([
      accessSettingsPage,
      profileSettingsPage,
      signInSettingsPage,
    ]).toLowerCase();
    for (const vendor of ["github", "saml", "ldap", "google"]) {
      expect(text).not.toContain(vendor);
    }
  });
});

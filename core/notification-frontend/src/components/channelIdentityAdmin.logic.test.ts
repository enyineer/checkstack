import { describe, expect, it } from "bun:test";
import {
  CUSTOM_FIELD,
  coverageText,
  discoveryFromDraft,
  draftFromDiscovery,
  loginStatusText,
} from "./channelIdentityAdmin.logic";

const admin = {
  directoryFields: [
    { path: "spec.profile.email", label: "Email" },
    { path: "metadata.name", label: "Entity name" },
  ],
  emailField: "spec.profile.email",
  customField: { prefix: "metadata.annotations.", label: "Annotation" },
};

describe("loginStatusText", () => {
  it("says what people can do for every status", () => {
    const base = { redirectUri: "https://x/cb", probe: "unknown" as const };
    expect(loginStatusText({ login: { ...base, status: "available" }, channel: "Backstage" }).tone).toBe("success");
    expect(
      loginStatusText({ login: { ...base, status: "unavailable", reason: "invalid_client" }, channel: "Backstage" }).text,
    ).toBe(
      "Sign in with Backstage is not available on this instance (invalid_client). People confirm with a code from their Backstage inbox instead.",
    );
    expect(loginStatusText({ login: { ...base, status: "not-configured" }, channel: "Backstage" }).text).toContain(
      "no sign-in client",
    );
    expect(
      loginStatusText({ login: { ...base, status: "untested", probe: "no-oauth-server" }, channel: "Backstage" }).text,
    ).toContain("OAuth server looks switched off");
  });
});

describe("coverageText", () => {
  it("lists paused only when there are any", () => {
    expect(coverageText({ coverage: { active: 3, suggested: 2, paused: 0, notFound: 1, conflicts: [] } })).toBe(
      "3 connected, 2 waiting to confirm, 1 not found",
    );
    expect(coverageText({ coverage: { active: 3, suggested: 2, paused: 1, notFound: 1, conflicts: [] } })).toContain(
      "1 paused",
    );
  });
});

describe("discovery draft", () => {
  it("round-trips a known field and an annotation", () => {
    const known = draftFromDiscovery({ discovery: { mode: "email", vouch: false }, admin });
    expect(known.field).toBe("spec.profile.email");
    const annotation = draftFromDiscovery({
      discovery: { mode: "account", directoryField: "metadata.annotations.ldap/uid", providerId: "ldap", vouch: true },
      admin,
    });
    expect(annotation).toEqual({ mode: "account", field: CUSTOM_FIELD, customKey: "ldap/uid", providerId: "ldap", vouch: true });
    expect(discoveryFromDraft({ draft: annotation, admin })).toEqual({
      ok: true,
      discovery: { mode: "account", directoryField: "metadata.annotations.ldap/uid", providerId: "ldap", vouch: true },
    });
  });

  it("never vouches for an email match and needs a provider for account matching", () => {
    expect(
      discoveryFromDraft({
        draft: { mode: "email", field: "spec.profile.email", customKey: "", providerId: "", vouch: true },
        admin,
      }),
    ).toEqual({ ok: true, discovery: { mode: "email", directoryField: "spec.profile.email", vouch: false } });
    expect(
      discoveryFromDraft({
        draft: { mode: "account", field: "metadata.name", customKey: "", providerId: " ", vouch: false },
        admin,
      }).ok,
    ).toBe(false);
    expect(
      discoveryFromDraft({ draft: { mode: "email", field: CUSTOM_FIELD, customKey: "", providerId: "", vouch: false }, admin }).ok,
    ).toBe(false);
    expect(
      discoveryFromDraft({ draft: { mode: "off", field: "x", customKey: "", providerId: "", vouch: true }, admin }),
    ).toEqual({ ok: true, discovery: { mode: "off", vouch: false } });
  });
});

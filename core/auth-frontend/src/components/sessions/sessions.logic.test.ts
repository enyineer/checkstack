import { describe, expect, it } from "bun:test";
import { formatDate } from "@checkstack/ui";
import type { AccountSession } from "@checkstack/auth-common";
import {
  describeScopes,
  describeSessionExpiry,
  groupAccountSessions,
  endSessionQuestion,
  visibleSessions,
} from "./sessions.logic";

const now = new Date("2026-12-05T12:00:00Z");

const base: AccountSession = {
  kind: "browser",
  id: "s1",
  label: "Firefox on Linux",
  userAgent: null,
  ipAddress: null,
  createdAt: now,
  lastActiveAt: now,
  expiresAt: new Date("2026-12-08T12:00:00Z"),
  scopes: [],
  offlineAccess: false,
  current: false,
};
const client: AccountSession = {
  ...base,
  kind: "oauth-client",
  id: "c1",
  label: "opencode",
  expiresAt: new Date("2027-01-04T12:00:00Z"),
  offlineAccess: true,
};

describe("groupAccountSessions", () => {
  it("splits browser sessions from OAuth clients, keeping order", () => {
    const other = { ...base, id: "s2" };
    expect(
      groupAccountSessions({ sessions: [base, client, other] }),
    ).toEqual({ browser: [base, other], oauthClients: [client] });
  });
});

describe("describeSessionExpiry", () => {
  it("describes browser and client expiry", () => {
    expect(describeSessionExpiry({ session: base, now })).toBe(
      "Expires in 3 days",
    );
    expect(describeSessionExpiry({ session: client, now })).toBe(
      `Stays connected until ${formatDate("2027-01-04T12:00:00Z")}`,
    );
    expect(
      describeSessionExpiry({
        session: { ...client, offlineAccess: false },
        now,
      }),
    ).toBe(`Signed in until ${formatDate("2027-01-04T12:00:00Z")}`);
  });

  it("explains a client with consent but no live tokens", () => {
    expect(
      describeSessionExpiry({ session: { ...client, expiresAt: null }, now }),
    ).toBe("Not signed in at the moment");
  });
});

describe("endSessionQuestion", () => {
  it("signs a browser out, this one or another", () => {
    expect(endSessionQuestion({ session: { ...base, current: true } })).toMatchObject({
      action: "signOut",
      name: "of this browser",
    });
    expect(endSessionQuestion({ session: base })).toMatchObject({
      action: "signOut",
      name: base.label,
    });
  });

  it("disconnects an app, which somebody has to approve again", () => {
    const question = endSessionQuestion({ session: client });
    expect(question).toMatchObject({ action: "disconnect", type: "app", name: client.label });
    expect(question.effect).toContain("Somebody has to approve it again");
  });
});

describe("visibleSessions", () => {
  const make = (id: number, over: Partial<AccountSession> = {}): AccountSession =>
    ({
      kind: "browser",
      id: String(id),
      label: "Chrome on macOS",
      current: false,
      lastActiveAt: new Date(2026, 0, 1, 0, id),
      ...over,
    }) as AccountSession;

  it("lists this browser first and cuts a long list until expanded", () => {
    const sessions = Array.from({ length: 70 }, (_unused, i) =>
      make(i, i === 3 ? { current: true } : {}),
    );
    const { shown, hiddenCount } = visibleSessions({ sessions, expanded: false });
    expect(shown).toHaveLength(5);
    expect(shown[0]?.current).toBe(true);
    expect(hiddenCount).toBe(65);
    expect(visibleSessions({ sessions, expanded: true }).shown).toHaveLength(70);
  });
});

describe("describeScopes", () => {
  it.each([
    ["Can only look", ["checkstack:read", "catalog.system.manage"]],
    ["Can only look", ["checkstack:read", "checkstack:write:none"]],
    ["Can create and change things, but not delete them", ["checkstack:write:safe"]],
    ["Can do everything you can do", ["checkstack:write"]],
    // An app that named its rules never reads as one that can do everything.
    ["Can create and change some things, but not delete them", ["checkstack:level:safe", "catalog.system.manage"]],
    ["Can create, change and delete some things", ["checkstack:level:all", "catalog.system.manage"]],
  ])("%s", (text, scopes) => {
    expect(describeScopes({ scopes })).toBe(text);
  });
});

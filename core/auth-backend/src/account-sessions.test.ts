import { describe, expect, it } from "bun:test";
import {
  buildAccountSessionList,
  describeUserAgent,
} from "./account-sessions";

const at = (iso: string) => new Date(iso);

describe("describeUserAgent", () => {
  it.each([
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      "Safari on macOS",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      "Chrome on Windows",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0",
      "Edge on Windows",
    ],
    [
      "Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0",
      "Firefox on Linux",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1",
      "Chrome on iOS",
    ],
    ["curl/8.6.0", "curl"],
  ])("labels %s", (userAgent, label) => {
    expect(describeUserAgent({ userAgent })).toBe(label);
  });

  it("falls back for a missing or unknown user agent", () => {
    expect(describeUserAgent({ userAgent: null })).toBe("Unknown device");
    expect(describeUserAgent({ userAgent: "weird-bot" })).toBe(
      "Unknown device",
    );
  });
});

describe("buildAccountSessionList", () => {
  const sessions = [
    {
      id: "s-old",
      createdAt: at("2026-12-01T10:00:00Z"),
      updatedAt: at("2026-12-01T11:00:00Z"),
      expiresAt: at("2026-12-08T10:00:00Z"),
      ipAddress: "203.0.113.9",
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/127.0",
    },
    {
      id: "s-current",
      createdAt: at("2026-11-30T10:00:00Z"),
      updatedAt: at("2026-11-30T10:00:00Z"),
      expiresAt: at("2026-12-07T10:00:00Z"),
      ipAddress: null,
      userAgent: null,
    },
  ];

  it("lists browser sessions with the current one first", () => {
    const list = buildAccountSessionList({
      sessions,
      consents: [],
      accessTokens: [],
      refreshTokens: [],
      clients: [],
      currentSessionId: "s-current",
    });
    expect(list.map((s) => [s.id, s.current])).toEqual([
      ["s-current", true],
      ["s-old", false],
    ]);
    expect(list[1]).toMatchObject({
      kind: "browser",
      label: "Firefox on Linux",
      ipAddress: "203.0.113.9",
      scopes: [],
    });
  });

  it("aggregates one OAuth client entry from consent and tokens", () => {
    const list = buildAccountSessionList({
      sessions: [],
      consents: [
        {
          clientId: "c1",
          scopes: ["openid", "checkstack:read"],
          createdAt: at("2026-12-01T09:00:00Z"),
          updatedAt: at("2026-12-01T09:00:00Z"),
        },
      ],
      accessTokens: [
        {
          clientId: "c1",
          createdAt: at("2026-12-04T12:00:00Z"),
          expiresAt: at("2026-12-04T13:00:00Z"),
          scopes: ["openid", "checkstack:read"],
        },
      ],
      refreshTokens: [
        {
          clientId: "c1",
          createdAt: at("2026-12-04T12:00:00Z"),
          expiresAt: at("2027-01-03T12:00:00Z"),
          scopes: ["openid", "checkstack:read", "offline_access"],
        },
      ],
      clients: [{ clientId: "c1", name: "opencode" }],
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual({
      kind: "oauth-client",
      id: "c1",
      label: "opencode",
      userAgent: null,
      ipAddress: null,
      createdAt: at("2026-12-01T09:00:00Z"),
      lastActiveAt: at("2026-12-04T12:00:00Z"),
      expiresAt: at("2027-01-03T12:00:00Z"),
      scopes: ["checkstack:read", "offline_access", "openid"],
      offlineAccess: true,
      current: false,
    });
  });

  it("lists a client that only holds tokens (no consent) and never by its id", () => {
    const list = buildAccountSessionList({
      sessions: [],
      consents: [],
      accessTokens: [
        {
          clientId: "anon",
          createdAt: at("2026-12-04T12:00:00Z"),
          expiresAt: at("2026-12-04T13:00:00Z"),
          scopes: ["checkstack:read"],
        },
      ],
      refreshTokens: [],
      clients: [{ clientId: "anon", name: null }],
    });
    expect(list[0]).toMatchObject({
      id: "anon",
      label: "Unknown application",
      offlineAccess: false,
      expiresAt: at("2026-12-04T13:00:00Z"),
    });
  });

  it("orders mixed kinds by last activity", () => {
    const list = buildAccountSessionList({
      sessions,
      consents: [],
      accessTokens: [
        {
          clientId: "c1",
          createdAt: at("2026-12-02T00:00:00Z"),
          expiresAt: at("2026-12-02T01:00:00Z"),
          scopes: [],
        },
      ],
      refreshTokens: [],
      clients: [],
    });
    expect(list.map((s) => s.id)).toEqual(["c1", "s-old", "s-current"]);
  });
});

import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import {
  WALL_LINK_RATE_LIMIT_PER_MINUTE,
  type WallSnapshot,
} from "@checkstack/triage-common";
import type * as schema from "./schema";
import {
  WALL_LINK_RATE_WINDOW_MS,
  authorizeWallLinkScope,
  decideWallLinkRead,
  generateWallLinkToken,
  hashWallLinkSecret,
  parseWallLinkToken,
  rateVerdict,
  rateWindowStart,
  readWallLinkSnapshot,
  toWallLinkDto,
  wallLinkStatus,
} from "./wall-links";

/**
 * Behaviour tests for the handler-enforced wall-link authorization
 * (`.claude/rules/rlac.md`). The contract's accessNotes state exactly these
 * rules; change one and a test here breaks.
 */

const NOW = new Date("2026-12-08T12:00:30Z");

const user = (over: Partial<Extract<AuthUser, { type: "user" }>> = {}): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules: [],
  teamIds: ["team-a"],
  ...over,
});

describe("authorizeWallLinkScope (create gate)", () => {
  const systems = { kind: "systems" as const, systemIds: ["s1", "s2"] };

  it("a global catalog reader (every system readable) may freeze any systems", () => {
    expect(
      authorizeWallLinkScope({
        principal: user({ accessRules: ["*"] }),
        scope: systems,
        readableSystemIds: new Set(["s1", "s2", "s3"]),
      }),
    ).toEqual({ ok: true });
  });

  it("a team-grant holder may freeze only the systems its grants allow", () => {
    const verdict = authorizeWallLinkScope({
      principal: user(),
      scope: systems,
      readableSystemIds: new Set(["s1"]),
    });
    expect(verdict.ok).toBe(false);
    expect(!verdict.ok && verdict.problems.join(" ")).toContain("s2");
    expect(!verdict.ok && verdict.problems.join(" ")).not.toContain("s1,");
  });

  it("a user who can read none of the systems is refused", () => {
    expect(
      authorizeWallLinkScope({
        principal: user(),
        scope: systems,
        readableSystemIds: new Set(),
      }).ok,
    ).toBe(false);
  });

  it("refuses every system when the directory cannot tell what is readable", () => {
    expect(
      authorizeWallLinkScope({
        principal: user({ accessRules: ["*"] }),
        scope: systems,
        readableSystemIds: null,
      }).ok,
    ).toBe(false);
  });

  it("allows only the creator's own teams", () => {
    expect(
      authorizeWallLinkScope({
        principal: user(),
        scope: { kind: "teams", teamIds: ["team-a"] },
        readableSystemIds: null,
      }),
    ).toEqual({ ok: true });
    const verdict = authorizeWallLinkScope({
      principal: user({ accessRules: ["*"] }),
      scope: { kind: "teams", teamIds: ["team-a", "team-b"] },
      readableSystemIds: null,
    });
    expect(verdict.ok).toBe(false);
    expect(!verdict.ok && verdict.problems.join(" ")).toContain("team-b");
  });

  it("refuses services, applications, personal access tokens and OAuth tokens", () => {
    const all = new Set(["s1", "s2"]);
    const principals: AuthUser[] = [
      { type: "service", pluginId: "x" },
      { type: "application", id: "app", name: "app", accessRules: ["*"] },
      user({ accessRules: ["*"], personalAccessTokenId: "pat-1" }),
      user({ accessRules: ["*"], viaOAuthToken: true }),
    ];
    for (const principal of principals) {
      expect(
        authorizeWallLinkScope({ principal, scope: systems, readableSystemIds: all }).ok,
      ).toBe(false);
    }
  });
});

describe("tokens", () => {
  it("round-trips a generated token and stores only a hash", () => {
    const generated = generateWallLinkToken();
    const parsed = parseWallLinkToken({ token: generated.token });
    expect(parsed?.id).toBe(generated.id);
    expect(hashWallLinkSecret({ secret: parsed?.secret ?? "" })).toBe(generated.tokenHash);
    expect(generated.tokenHash).not.toContain(parsed?.secret ?? "?");
    expect(generated.prefix.startsWith("ckwall_")).toBe(true);
  });

  it("rejects malformed tokens", () => {
    for (const token of [
      "",
      "ckwall_",
      "ckpat_00000000-0000-0000-0000-000000000000_x",
      "ckwall_not-a-uuid_secret",
      "ckwall_00000000-0000-0000-0000-000000000000_",
    ]) {
      expect(parseWallLinkToken({ token })).toBeUndefined();
    }
  });
});

describe("decideWallLinkRead (anonymous read gate)", () => {
  const secret = "s3cret";
  const row = {
    tokenHash: hashWallLinkSecret({ secret }),
    expiresAt: null as Date | null,
    revokedAt: null as Date | null,
  };

  it("reads an active link with the right secret", () => {
    expect(decideWallLinkRead({ row, secret, now: NOW })).toEqual({ ok: true });
  });

  it("answers `unavailable` alike for unknown, wrong-secret, revoked and expired links", () => {
    const cases = [
      decideWallLinkRead({ row: undefined, secret, now: NOW }),
      decideWallLinkRead({ row, secret: "wrong", now: NOW }),
      decideWallLinkRead({ row: { ...row, revokedAt: NOW }, secret, now: NOW }),
      decideWallLinkRead({
        row: { ...row, expiresAt: new Date(NOW.getTime() - 1) },
        secret,
        now: NOW,
      }),
    ];
    for (const verdict of cases) {
      expect(verdict).toEqual({ ok: false, reason: "unavailable" });
    }
  });

  it("an expiry in the future still reads; no expiry lasts until revoked", () => {
    expect(
      wallLinkStatus({ expiresAt: new Date(NOW.getTime() + 1000), revokedAt: null, now: NOW }),
    ).toBe("active");
    expect(wallLinkStatus({ expiresAt: null, revokedAt: null, now: NOW })).toBe("active");
    expect(wallLinkStatus({ expiresAt: null, revokedAt: NOW, now: NOW })).toBe("revoked");
  });
});

describe("rate limit", () => {
  it("counts per fixed minute and refuses past the limit with a retry hint", () => {
    const windowStart = rateWindowStart({ now: NOW });
    expect(windowStart.toISOString()).toBe("2026-12-08T12:00:00.000Z");
    expect(
      rateVerdict({ count: WALL_LINK_RATE_LIMIT_PER_MINUTE, windowStart, now: NOW }),
    ).toEqual({ allowed: true });
    expect(
      rateVerdict({ count: WALL_LINK_RATE_LIMIT_PER_MINUTE + 1, windowStart, now: NOW }),
    ).toEqual({ allowed: false, retryAfterSeconds: 30 });
    expect(WALL_LINK_RATE_WINDOW_MS).toBe(60_000);
  });
});

type Row = typeof schema.triageWallLinks.$inferSelect;

describe("readWallLinkSnapshot (handler flow)", () => {
  const generated = generateWallLinkToken();
  const baseRow: Row = {
    id: generated.id,
    name: "Lobby TV",
    prefix: generated.prefix,
    tokenHash: generated.tokenHash,
    view: "home",
    scope: { kind: "systems", systemIds: ["s1"] },
    environmentId: "prod",
    createdByUserId: "u1",
    createdByName: "Ada",
    createdAt: NOW,
    expiresAt: null,
    revokedAt: null,
    lastUsedAt: null,
    rateWindowStart: null,
    rateWindowCount: 0,
  };
  const snapshot: WallSnapshot = {
    title: "Lobby TV",
    generatedAt: NOW.toISOString(),
    window: { from: NOW.toISOString(), to: NOW.toISOString(), buckets: 36 },
    kpis: { down: 0, degraded: 0, maintenance: 0, up: 0, nodata: 0 },
    tiles: [],
    truncated: false,
    incomplete: false,
  };

  const harness = ({ row = baseRow, count = 1 }: { row?: Row; count?: number } = {}) => {
    const calls = { countRead: 0, readWall: [] as unknown[] };
    return {
      calls,
      store: {
        findById: async ({ id }: { id: string }) => (id === row.id ? row : undefined),
        countRead: async () => {
          calls.countRead++;
          return row.revokedAt ? undefined : { count, windowStart: rateWindowStart({ now: NOW }) };
        },
      },
      readWall: async (args: unknown) => {
        calls.readWall.push(args);
        return snapshot;
      },
    };
  };

  it("reads the frozen scope through the trusted reader and counts the read", async () => {
    const h = harness();
    const result = await readWallLinkSnapshot({
      token: generated.token,
      store: h.store,
      readWall: h.readWall,
      now: NOW,
    });
    expect(result).toEqual({ state: "ok", snapshot });
    expect(h.calls.countRead).toBe(1);
    expect(h.calls.readWall).toEqual([
      { title: "Lobby TV", scope: { kind: "systems", systemIds: ["s1"] }, environmentId: "prod" },
    ]);
  });

  it("writes nothing and reads nothing for a wrong secret", async () => {
    const h = harness();
    const forged = `ckwall_${generated.id}_forged`;
    const result = await readWallLinkSnapshot({
      token: forged,
      store: h.store,
      readWall: h.readWall,
      now: NOW,
    });
    expect(result).toEqual({ state: "unavailable" });
    expect(h.calls.countRead).toBe(0);
    expect(h.calls.readWall).toHaveLength(0);
  });

  it("refuses a revoked or expired link", async () => {
    for (const row of [
      { ...baseRow, revokedAt: NOW },
      { ...baseRow, expiresAt: new Date(NOW.getTime() - 1) },
    ]) {
      const h = harness({ row });
      expect(
        await readWallLinkSnapshot({ token: generated.token, store: h.store, readWall: h.readWall, now: NOW }),
      ).toEqual({ state: "unavailable" });
      expect(h.calls.readWall).toHaveLength(0);
    }
  });

  it("stops reading once the shared per-link count passes the limit", async () => {
    const h = harness({ count: WALL_LINK_RATE_LIMIT_PER_MINUTE + 1 });
    const result = await readWallLinkSnapshot({
      token: generated.token,
      store: h.store,
      readWall: h.readWall,
      now: NOW,
    });
    expect(result.state).toBe("rate_limited");
    expect(h.calls.readWall).toHaveLength(0);
  });

  it("lists metadata only, never the hash", () => {
    const dto = toWallLinkDto({ row: baseRow, now: NOW });
    expect(JSON.stringify(dto)).not.toContain(baseRow.tokenHash);
    expect(dto.status).toBe("active");
  });
});

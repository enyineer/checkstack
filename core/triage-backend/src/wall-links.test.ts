import { describe, expect, it } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import {
  WALL_LINK_RATE_LIMIT_PER_MINUTE,
  WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE,
  type WallSnapshot,
} from "@checkstack/triage-common";
import type { TriageWallViewRead } from "@checkstack/triage-backend-api";
import type * as schema from "./schema";
import {
  WALL_LINK_RATE_WINDOW_MS,
  authorizeWallLinkScope,
  decideWallLinkAudience,
  decideWallLinkRead,
  generateWallLinkToken,
  hashWallLinkSecret,
  pageSystemOptions,
  parseWallLinkToken,
  probeClientHash,
  probeVerdict,
  rateVerdict,
  rateWindowStart,
  readWallLinkSnapshot,
  toWallLinkDto,
  wallLinkStatus,
  type WallLinkCreatorView,
} from "./wall-links";

/**
 * Behavior tests for the handler-enforced wall-link authorization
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
        view: "home",
        principal: user({ accessRules: ["*"] }),
        scope: systems,
        readableSystemIds: new Set(["s1", "s2", "s3"]),
      }),
    ).toEqual({ ok: true });
  });

  it("a team-grant holder may freeze only the systems its grants allow", () => {
    const verdict = authorizeWallLinkScope({
        view: "home",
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
        view: "home",
        principal: user(),
        scope: systems,
        readableSystemIds: new Set(),
      }).ok,
    ).toBe(false);
  });

  it("refuses every system when the directory cannot tell what is readable", () => {
    expect(
      authorizeWallLinkScope({
        view: "home",
        principal: user({ accessRules: ["*"] }),
        scope: systems,
        readableSystemIds: null,
      }).ok,
    ).toBe(false);
  });

  it("allows only the creator's own teams", () => {
    expect(
      authorizeWallLinkScope({
        view: "home",
        principal: user(),
        scope: { kind: "teams", teamIds: ["team-a"] },
        readableSystemIds: null,
      }),
    ).toEqual({ ok: true });
    const verdict = authorizeWallLinkScope({
        view: "home",
      principal: user({ accessRules: ["*"] }),
      scope: { kind: "teams", teamIds: ["team-a", "team-b"] },
      readableSystemIds: null,
    });
    expect(verdict.ok).toBe(false);
    expect(!verdict.ok && verdict.problems.join(" ")).toContain("team-b");
  });

  it("leaves the choice of a dashboard to the view provider, after the principal checks", () => {
    const dashboard = { kind: "dashboard" as const, dashboardId: "d1" };
    expect(
      authorizeWallLinkScope({ view: "dashboards.dashboard", principal: user(), scope: dashboard, readableSystemIds: null }),
    ).toEqual({ ok: true });
    for (const principal of [
      { type: "service", pluginId: "x" } as AuthUser,
      user({ credential: { kind: "personal-access-token", tokenId: "pat-1" } }),
      user({ credential: { kind: "oauth-token", scopes: [], grantedRules: [], maxEffect: "destructive" } }),
    ]) {
      expect(
        authorizeWallLinkScope({ view: "dashboards.dashboard", principal, scope: dashboard, readableSystemIds: null }).ok,
      ).toBe(false);
    }
  });

  it("refuses services, applications, personal access tokens and OAuth tokens", () => {
    const all = new Set(["s1", "s2"]);
    const principals: AuthUser[] = [
      { type: "service", pluginId: "x" },
      { type: "application", id: "app", name: "app", accessRules: ["*"] },
      user({ accessRules: ["*"], credential: { kind: "personal-access-token", tokenId: "pat-1" } }),
      user({ accessRules: ["*"], credential: { kind: "oauth-token", scopes: [], grantedRules: [], maxEffect: "destructive" } }),
    ];
    for (const principal of principals) {
      expect(
        authorizeWallLinkScope({ view: "home", principal, scope: systems, readableSystemIds: all }).ok,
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

/** A creator who still holds everything they froze (the baseline). */
const knownCreator = (
  over: Partial<Extract<WallLinkCreatorView, { state: "known" }>> = {},
): WallLinkCreatorView => ({
  state: "known",
  userId: "u1",
  name: "Ada",
  roles: ["viewer"],
  accessRules: ["catalog.system.read"],
  teamIds: ["team-a"],
  readableSystemIds: new Set(["s1", "s2"]),
  ...over,
});

describe("decideWallLinkAudience (read-time re-validation)", () => {
  const systems = { kind: "systems" as const, systemIds: ["s1", "s2", "s3"] };
  const teams = { kind: "teams" as const, teamIds: ["team-a", "team-b"] };

  it("a creator holding a global read rule still sees every frozen system", () => {
    // The directory answers `all systems` for a global holder.
    const everything = new Set(["s1", "s2", "s3", "s4"]);
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: systems,
        creator: knownCreator({ readableSystemIds: everything }),
      }),
    ).toEqual({ ok: true, scope: systems, restrictSystemIds: null });
  });

  it("a team-grant holder keeps only the systems the grants still allow", () => {
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: systems,
        creator: knownCreator({ readableSystemIds: new Set(["s2"]) }),
      }),
    ).toEqual({
      ok: true,
      scope: { kind: "systems", systemIds: ["s2"] },
      restrictSystemIds: null,
    });
  });

  it("a creator who lost every grant gets the link revoked", () => {
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: systems,
        creator: knownCreator({ readableSystemIds: new Set() }),
      }),
    ).toEqual({ ok: false, revoke: true });
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: systems,
        creator: knownCreator({ readableSystemIds: new Set(["unrelated"]) }),
      }),
    ).toEqual({ ok: false, revoke: true });
  });

  it("a dashboard scope passes through (the provider narrows per panel) while the creator exists", () => {
    const dashboard = { kind: "dashboard" as const, dashboardId: "d1" };
    expect(decideWallLinkAudience({ view: "dashboards.dashboard", scope: dashboard, creator: knownCreator() })).toEqual({
      ok: true,
      scope: dashboard,
      restrictSystemIds: null,
    });
    expect(decideWallLinkAudience({ view: "dashboards.dashboard", scope: dashboard, creator: { state: "gone" } })).toEqual({
      ok: false,
      revoke: true,
    });
  });

  it("a deleted creator gets the link revoked, for either scope kind", () => {
    expect(decideWallLinkAudience({ view: "home", scope: systems, creator: { state: "gone" } })).toEqual({
      ok: false,
      revoke: true,
    });
    expect(decideWallLinkAudience({ view: "home", scope: teams, creator: { state: "gone" } })).toEqual({
      ok: false,
      revoke: true,
    });
  });

  it("fails closed WITHOUT revoking when the directory cannot say what the creator reads", () => {
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: systems,
        creator: knownCreator({ readableSystemIds: null }),
      }),
    ).toEqual({ ok: false, revoke: false });
  });

  it("a team scope keeps only the teams the creator is still in and restricts to readable systems", () => {
    const readable = new Set(["s1"]);
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: teams,
        creator: knownCreator({ teamIds: ["team-b", "team-z"], readableSystemIds: readable }),
      }),
    ).toEqual({
      ok: true,
      scope: { kind: "teams", teamIds: ["team-b"] },
      restrictSystemIds: readable,
    });
  });

  it("a team scope is revoked when the creator left every team or reads nothing", () => {
    expect(
      decideWallLinkAudience({ view: "home", scope: teams, creator: knownCreator({ teamIds: ["other"] }) }),
    ).toEqual({ ok: false, revoke: true });
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: teams,
        creator: knownCreator({ readableSystemIds: new Set() }),
      }),
    ).toEqual({ ok: false, revoke: true });
  });

  it("a team scope is not narrowed by systems when the directory cannot tell", () => {
    expect(
      decideWallLinkAudience({
        view: "home",
        scope: teams,
        creator: knownCreator({ readableSystemIds: null }),
      }),
    ).toEqual({
      ok: true,
      scope: { kind: "teams", teamIds: ["team-a"] },
      restrictSystemIds: null,
    });
  });
});

describe("per-client limit of unavailable answers", () => {
  const windowStart = rateWindowStart({ now: NOW });

  it("allows up to the limit and then points at the window reset", () => {
    expect(
      probeVerdict({ count: WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE - 1, windowStart, now: NOW }),
    ).toEqual({ allowed: true });
    expect(
      probeVerdict({ count: WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE, windowStart, now: NOW }),
    ).toEqual({ allowed: false, retryAfterSeconds: 30 });
  });

  it("keys on a hash of the address, one bucket for an unknown address", () => {
    expect(probeClientHash({ ip: "203.0.113.7" })).toMatch(/^[0-9a-f]{64}$/);
    expect(probeClientHash({ ip: "203.0.113.7" })).not.toContain("203");
    expect(probeClientHash({ ip: "203.0.113.7" })).toBe(probeClientHash({ ip: "203.0.113.7" }));
    expect(probeClientHash({ ip: "203.0.113.7" })).not.toBe(probeClientHash({ ip: "203.0.113.8" }));
    expect(probeClientHash({ ip: undefined })).toBe(probeClientHash({ ip: "" }));
  });
});

describe("pageSystemOptions (wall-link picker)", () => {
  const systems = [
    { id: "3", name: "Checkout API" },
    { id: "1", name: "billing" },
    { id: "2", name: "Billing worker" },
    { id: "4", name: "Search" },
  ];

  it("filters case-insensitively, sorts by name and pages", () => {
    const first = pageSystemOptions({ systems, query: "BILL", limit: 1, offset: 0 });
    expect(first).toEqual({
      systems: [{ id: "1", name: "billing" }],
      total: 2,
      hasMore: true,
    });
    const second = pageSystemOptions({ systems, query: "BILL", limit: 1, offset: 1 });
    expect(second).toEqual({
      systems: [{ id: "2", name: "Billing worker" }],
      total: 2,
      hasMore: false,
    });
  });

  it("returns everything for an empty query and nothing past the end", () => {
    expect(pageSystemOptions({ systems, query: undefined, limit: 10, offset: 0 }).total).toBe(4);
    expect(pageSystemOptions({ systems, query: "  ", limit: 10, offset: 9 })).toEqual({
      systems: [],
      total: 4,
      hasMore: false,
    });
  });
});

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

  const harness = ({
    row = baseRow,
    count = 1,
    creator = knownCreator(),
    creatorFails = false,
    probeSeen = 0,
    view,
    environmentGone = false,
  }: {
    environmentGone?: boolean;
    row?: Row;
    count?: number;
    creator?: WallLinkCreatorView;
    creatorFails?: boolean;
    probeSeen?: number;
    /** What the (mock) dashboard provider answers; omit = no provider. */
    view?: TriageWallViewRead | "throw";
  } = {}) => {
    const calls = {
      countRead: 0,
      revoked: [] as string[],
      readWall: [] as unknown[],
      readView: [] as unknown[],
      recorded: 0,
      creatorLookups: [] as string[],
    };
    return {
      calls,
      store: {
        findById: async ({ id }: { id: string }) => (id === row.id ? row : undefined),
        countRead: async () => {
          calls.countRead++;
          return row.revokedAt ? undefined : { count, windowStart: rateWindowStart({ now: NOW }) };
        },
        revoke: async ({ id }: { id: string }) => {
          calls.revoked.push(id);
          return true;
        },
      },
      resolveCreatorView: async ({ userId }: { userId: string }) => {
        calls.creatorLookups.push(userId);
        if (creatorFails) throw new Error("auth unavailable");
        return creator;
      },
      readWall: async (args: unknown) => {
        calls.readWall.push(args);
        return snapshot;
      },
      environmentExists: async () => !environmentGone,
      readView: async (args: unknown) => {
        calls.readView.push(args);
        if (view === "throw") throw new Error("provider down");
        return view;
      },
      probe: {
        clientHash: probeClientHash({ ip: "198.51.100.1" }),
        store: {
          peek: async () => probeSeen,
          record: async () => {
            calls.recorded++;
            return probeSeen + 1;
          },
        },
      },
    };
  };

  const read = (h: ReturnType<typeof harness>, token = generated.token, withProbe = false) =>
    readWallLinkSnapshot({
      token,
      store: h.store,
      resolveCreatorView: h.resolveCreatorView,
      readWall: h.readWall,
      readView: h.readView,
      environmentExists: h.environmentExists,
      probe: withProbe ? h.probe : undefined,
      now: NOW,
    });

  it("reads the creator-narrowed scope through the trusted reader and counts the read", async () => {
    const h = harness();
    expect(await read(h)).toEqual({ state: "ok", snapshot });
    expect(h.calls.countRead).toBe(1);
    expect(h.calls.creatorLookups).toEqual(["u1"]);
    expect(h.calls.readWall).toEqual([
      {
        title: "Lobby TV",
        scope: { kind: "systems", systemIds: ["s1"] },
        environmentId: "prod",
        restrictSystemIds: null,
      },
    ]);
  });

  it("says the scope is gone, never an all-clear, when its environment was deleted", async () => {
    const h = harness({ environmentGone: true });
    expect(await read(h)).toEqual({ state: "scope_removed" });
    expect(h.calls.readWall).toHaveLength(0);
  });

  it("shows only what the creator can still read", async () => {
    const h = harness({
      row: { ...baseRow, scope: { kind: "systems", systemIds: ["s1", "s2"] } },
      creator: knownCreator({ readableSystemIds: new Set(["s2"]) }),
    });
    expect((await read(h)).state).toBe("ok");
    expect(h.calls.readWall).toEqual([
      expect.objectContaining({ scope: { kind: "systems", systemIds: ["s2"] } }),
    ]);
    expect(h.calls.revoked).toEqual([]);
  });

  it("revokes a link whose creator lost all access and shows nothing", async () => {
    const h = harness({ creator: knownCreator({ readableSystemIds: new Set() }) });
    expect(await read(h)).toEqual({ state: "unavailable" });
    expect(h.calls.revoked).toEqual([baseRow.id]);
    expect(h.calls.readWall).toHaveLength(0);
  });

  it("revokes a link whose creator was deleted", async () => {
    const h = harness({ creator: { state: "gone" } });
    expect(await read(h)).toEqual({ state: "unavailable" });
    expect(h.calls.revoked).toEqual([baseRow.id]);
  });

  it("fails closed without revoking when the creator's view cannot be resolved", async () => {
    const h = harness({ creatorFails: true });
    expect(await read(h)).toEqual({ state: "unavailable" });
    expect(h.calls.revoked).toEqual([]);
    expect(h.calls.readWall).toHaveLength(0);
  });

  it("writes nothing and reads nothing for a wrong secret", async () => {
    const h = harness();
    expect(await read(h, `ckwall_${generated.id}_forged`)).toEqual({ state: "unavailable" });
    expect(h.calls.countRead).toBe(0);
    expect(h.calls.creatorLookups).toHaveLength(0);
    expect(h.calls.readWall).toHaveLength(0);
  });

  it("refuses a revoked or expired link", async () => {
    for (const row of [
      { ...baseRow, revokedAt: NOW },
      { ...baseRow, expiresAt: new Date(NOW.getTime() - 1) },
    ]) {
      const h = harness({ row });
      expect(await read(h)).toEqual({ state: "unavailable" });
      expect(h.calls.readWall).toHaveLength(0);
    }
  });

  it("stops reading once the shared per-link count passes the limit", async () => {
    const h = harness({ count: WALL_LINK_RATE_LIMIT_PER_MINUTE + 1 });
    expect((await read(h)).state).toBe("rate_limited");
    expect(h.calls.readWall).toHaveLength(0);
  });

  it("counts an unavailable answer against the client, and an ok answer not", async () => {
    const bad = harness();
    expect(await read(bad, "ckwall_garbage", true)).toEqual({ state: "unavailable" });
    expect(bad.calls.recorded).toBe(1);

    const good = harness();
    expect((await read(good, generated.token, true)).state).toBe("ok");
    expect(good.calls.recorded).toBe(0);
  });

  it("answers rate_limited to a client past the limit without any lookup", async () => {
    const h = harness({ probeSeen: WALL_LINK_UNAVAILABLE_LIMIT_PER_MINUTE });
    const result = await read(h, generated.token, true);
    expect(result).toEqual({ state: "rate_limited", retryAfterSeconds: 30 });
    expect(h.calls.countRead).toBe(0);
    expect(h.calls.readWall).toHaveLength(0);
  });

  describe("dashboard links (view provider)", () => {
    const dashboardRow: Row = {
      ...baseRow,
      view: "dashboard",
      scope: { kind: "dashboard", dashboardId: "d1" },
      environmentId: null,
    };

    it("reads the dashboard AS the creator, with the creator's live rules and teams", async () => {
      const h = harness({
        row: dashboardRow,
        view: { state: "ok", payload: { panels: 2 } },
      });
      expect(await read(h)).toEqual({
        state: "view",
        view: {
          view: "dashboard",
          title: "Lobby TV",
          generatedAt: NOW.toISOString(),
          payload: { panels: 2 },
        },
      });
      expect(h.calls.readView).toEqual([
        expect.objectContaining({
          scope: { kind: "dashboard", dashboardId: "d1" },
          linkName: "Lobby TV",
          creator: expect.objectContaining({
            userId: "u1",
            accessRules: ["catalog.system.read"],
            teamIds: ["team-a"],
          }),
        }),
      ]);
      // The Home reader is never involved.
      expect(h.calls.readWall).toHaveLength(0);
    });

    it("uses the provider's title when it gives one", async () => {
      const h = harness({
        row: dashboardRow,
        view: { state: "ok", title: "Payments", payload: {} },
      });
      const answer = await read(h);
      expect(answer.state === "view" && answer.view.title).toBe("Payments");
    });

    it("counts the read and rate-limits like a Home link", async () => {
      const ok = harness({ row: dashboardRow, view: { state: "ok", payload: {} } });
      await read(ok);
      expect(ok.calls.countRead).toBe(1);

      const hammered = harness({
        row: dashboardRow,
        count: WALL_LINK_RATE_LIMIT_PER_MINUTE + 1,
        view: { state: "ok", payload: {} },
      });
      expect((await read(hammered)).state).toBe("rate_limited");
      expect(hammered.calls.readView).toHaveLength(0);
    });

    it("revokes the link when the provider says nothing is left, and shows nothing", async () => {
      const h = harness({
        row: dashboardRow,
        view: { state: "unavailable", revoke: true },
      });
      expect(await read(h)).toEqual({ state: "unavailable" });
      expect(h.calls.revoked).toEqual([baseRow.id]);
    });

    it("fails closed WITHOUT revoking on a transient provider answer or error", async () => {
      const soft = harness({
        row: dashboardRow,
        view: { state: "unavailable", revoke: false },
      });
      expect(await read(soft)).toEqual({ state: "unavailable" });
      expect(soft.calls.revoked).toEqual([]);

      const broken = harness({ row: dashboardRow, view: "throw" });
      expect(await read(broken)).toEqual({ state: "unavailable" });
      expect(broken.calls.revoked).toEqual([]);
    });

    it("answers unavailable when no provider serves dashboards", async () => {
      const h = harness({ row: dashboardRow });
      expect(await read(h)).toEqual({ state: "unavailable" });
    });

    it("revokes a link whose creator was deleted, without asking the provider", async () => {
      const h = harness({
        row: dashboardRow,
        creator: { state: "gone" },
        view: { state: "ok", payload: {} },
      });
      expect(await read(h)).toEqual({ state: "unavailable" });
      expect(h.calls.revoked).toEqual([baseRow.id]);
      expect(h.calls.readView).toHaveLength(0);
    });

    it("never reads the dashboard for a wrong secret or a revoked link", async () => {
      const wrong = harness({ row: dashboardRow, view: { state: "ok", payload: {} } });
      expect(await read(wrong, `ckwall_${generated.id}_forged`)).toEqual({
        state: "unavailable",
      });
      const revoked = harness({
        row: { ...dashboardRow, revokedAt: NOW },
        view: { state: "ok", payload: {} },
      });
      expect(await read(revoked)).toEqual({ state: "unavailable" });
      expect(wrong.calls.readView).toHaveLength(0);
      expect(revoked.calls.readView).toHaveLength(0);
    });

    it("counts a dashboard link's unavailable answer against the client", async () => {
      const h = harness({ row: dashboardRow });
      expect(await read(h, generated.token, true)).toEqual({ state: "unavailable" });
      expect(h.calls.recorded).toBe(1);
    });
  });

  it("lists metadata only, never the hash", () => {
    const dto = toWallLinkDto({ row: baseRow, now: NOW });
    expect(JSON.stringify(dto)).not.toContain(baseRow.tokenHash);
    expect(dto.status).toBe("active");
  });
});

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  GOALERT_CONNECTION_CONFIG,
  GOALERT_READ_QUERY,
  GoAlertConnectionSchema,
} from "./connection-config";
import { GoAlertError, shiftsInWindow } from "./goalert-client";
import { createGoAlertScheduleProvider } from "./schedule-provider";

interface Recorded {
  path: string;
  authorization: string | null;
  referer: string | null;
  body: string;
}

const NOW = new Date("2026-12-18T10:00:00Z");
const user = (id: string) => ({
  id,
  name: `User ${id}`,
  email: `${id}@x.test`,
});

let calls: Recorded[] = [];
let server: ReturnType<typeof Bun.serve>;
let graphql: (body: {
  query: string;
  variables: Record<string, unknown>;
}) => Response;
let generic: (
  body: Record<string, string>,
  authorization: string | null,
) => Response;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      const body = await request.text();
      calls.push({
        path: url.pathname,
        authorization: request.headers.get("authorization"),
        referer: request.headers.get("referer"),
        body,
      });
      if (url.pathname === "/api/v2/identity/providers/basic") {
        const form = new URLSearchParams(body);
        if (form.get("password") !== "right") {
          return new Response(null, {
            status: 302,
            headers: { location: "/?login_error=x" },
          });
        }
        return new Response(null, {
          status: 302,
          headers: {
            "set-cookie": "goalert_session.2=SESSION123; Path=/; HttpOnly",
          },
        });
      }
      if (url.pathname === "/api/graphql") return graphql(JSON.parse(body));
      if (url.pathname === "/api/v2/generic/incoming") {
        return generic(JSON.parse(body), request.headers.get("authorization"));
      }
      return new Response("nope", { status: 404 });
    },
  });
});
afterAll(async () => {
  await server.stop(true);
});
beforeEach(() => {
  calls = [];
  graphql = () => Response.json({ data: {} });
  generic = () => new Response(null, { status: 204 });
});

const apiKeyConfig = () => ({
  baseUrl: `http://127.0.0.1:${server.port}/`,
  authMode: "apiKey" as const,
  apiKey: "KEY-1",
});
const provider = createGoAlertScheduleProvider({
  now: () => NOW,
}) as Required<ReturnType<typeof createGoAlertScheduleProvider>>;

describe("shiftsInWindow", () => {
  const ref = (id: string) => ({
    externalId: id,
    name: null,
    email: null,
    checkstackUserId: null,
  });
  const at = (iso: string) => new Date(`2026-12-18T${iso}:00Z`);

  test("clips to the window, drops what is outside, merges adjacent same-person shifts", () => {
    const out = shiftsInWindow({
      from: at("10:00"),
      to: at("20:00"),
      shifts: [
        { userRef: ref("a"), start: at("08:00"), end: at("12:00") },
        { userRef: ref("a"), start: at("12:00"), end: at("14:00") },
        { userRef: ref("b"), start: at("14:00"), end: at("22:00") },
        { userRef: ref("c"), start: at("21:00"), end: at("23:00") },
        { userRef: ref("d"), start: at("01:00"), end: at("02:00") },
      ],
    });
    expect(
      out.map((s) => [
        s.userRef.externalId,
        s.start.toISOString(),
        s.end.toISOString(),
      ]),
    ).toEqual([
      ["a", "2026-12-18T10:00:00.000Z", "2026-12-18T14:00:00.000Z"],
      ["b", "2026-12-18T14:00:00.000Z", "2026-12-18T20:00:00.000Z"],
    ]);
  });

  test("merges OVERLAPPING shifts of one person (the same person in two rotations)", () => {
    const out = shiftsInWindow({
      from: at("00:00"),
      to: at("12:00"),
      shifts: [
        { userRef: ref("a"), start: at("00:00"), end: at("08:00") },
        { userRef: ref("a"), start: at("06:00"), end: at("10:00") },
        { userRef: ref("a"), start: at("07:00"), end: at("09:00") },
      ],
    });
    expect(
      out.map((s) => [s.start.toISOString(), s.end.toISOString()]),
    ).toEqual([["2026-12-18T00:00:00.000Z", "2026-12-18T10:00:00.000Z"]]);
  });

  test("keeps simultaneous shifts of different people", () => {
    const out = shiftsInWindow({
      from: at("00:00"),
      to: at("12:00"),
      shifts: [
        { userRef: ref("a"), start: at("00:00"), end: at("12:00") },
        { userRef: ref("b"), start: at("00:00"), end: at("12:00") },
      ],
    });
    expect(out).toHaveLength(2);
  });
});

describe("GoAlert schedule provider (HTTP contract)", () => {
  test("listSchedules follows pagination and sends the one read document with a bearer key", async () => {
    graphql = ({ variables }) =>
      Response.json({
        data: {
          schedules: variables.after
            ? {
                nodes: [{ id: "s0", name: "Alpha" }],
                pageInfo: { hasNextPage: false, endCursor: null },
              }
            : {
                nodes: [{ id: "s1", name: "Zulu" }],
                pageInfo: { hasNextPage: true, endCursor: "c1" },
              },
        },
      });
    const { schedules, nextCursor } = await provider.listSchedules({
      config: apiKeyConfig(),
      cursor: null,
    });
    expect(nextCursor).toBeNull();
    expect(schedules).toEqual([
      { id: "s0", name: "Alpha" },
      { id: "s1", name: "Zulu" },
    ]);
    expect(calls).toHaveLength(2);
    const first = calls[0];
    expect(first?.authorization).toBe("Bearer KEY-1");
    const sent = JSON.parse(first?.body ?? "{}");
    expect(sent.query).toBe(GOALERT_READ_QUERY);
    expect(sent.variables).toMatchObject({ schedules: true, shifts: false });
  });

  test("listShifts asks from now (GoAlert only answers forward) and clips to the window", async () => {
    graphql = ({ variables }) => {
      expect(variables).toMatchObject({
        schedules: false,
        shifts: true,
        scheduleId: "sched-1",
        start: new Date(NOW.getTime() - 10 * 60_000).toISOString(),
      });
      return Response.json({
        data: {
          schedule: {
            shifts: [
              {
                start: "2026-12-18T09:55:00Z",
                end: "2026-12-19T09:00:00Z",
                user: user("alice"),
              },
              {
                start: "2026-12-19T09:00:00Z",
                end: "2026-12-19T11:59:00Z",
                truncated: true,
                user: user("bob"),
              },
            ],
          },
        },
      });
    };
    const { shifts } = await provider.listShifts({
      config: apiKeyConfig(),
      externalScheduleId: "sched-1",
      from: new Date("2026-12-18T12:00:00Z"),
      to: new Date("2026-12-19T12:00:00Z"),
      cursor: null,
    });
    expect(
      shifts.map((s) => [
        s.userRef.externalId,
        s.userRef.email,
        s.start.toISOString(),
        s.end.toISOString(),
      ]),
    ).toEqual([
      [
        "alice",
        "alice@x.test",
        "2026-12-18T12:00:00.000Z",
        "2026-12-19T09:00:00.000Z",
      ],
      [
        "bob",
        "bob@x.test",
        "2026-12-19T09:00:00.000Z",
        "2026-12-19T12:00:00.000Z",
      ],
    ]);
    expect(shifts[0]?.userRef.checkstackUserId).toBeNull();
  });

  test("a schedule GoAlert has not set up yet is an error, never an empty answer", async () => {
    // Right after a rotation is created GoAlert answers, for a few seconds,
    // with one zero-length shift at the very end of the window. That is "not
    // computed yet", not "nobody is on call": reading it as empty would be
    // cached for a minute and page nobody.
    const to = new Date(NOW.getTime() + 3 * 86_400_000);
    graphql = () =>
      Response.json({
        data: {
          schedule: {
            shifts: [
              {
                start: to.toISOString(),
                end: to.toISOString(),
                truncated: true,
                user: user("alice"),
              },
            ],
          },
        },
      });
    await expect(
      provider.listShifts({
        config: apiKeyConfig(),
        externalScheduleId: "sched-1",
        from: NOW,
        to,
        cursor: null,
      }),
    ).rejects.toThrow(/not finished setting up/);
  });

  test("a zero-length shift beside a real one is dropped, and a schedule with no coverage is empty", async () => {
    const to = new Date(NOW.getTime() + 3_600_000);
    graphql = () =>
      Response.json({
        data: {
          schedule: {
            shifts: [
              {
                start: NOW.toISOString(),
                end: to.toISOString(),
                truncated: true,
                user: user("alice"),
              },
              {
                start: to.toISOString(),
                end: to.toISOString(),
                truncated: true,
                user: user("bob"),
              },
            ],
          },
        },
      });
    const ready = await provider.listShifts({
      config: apiKeyConfig(),
      externalScheduleId: "sched-1",
      from: NOW,
      to,
      cursor: null,
    });
    expect(ready.shifts.map((s) => s.userRef.externalId)).toEqual(["alice"]);

    graphql = () => Response.json({ data: { schedule: { shifts: [] } } });
    const uncovered = await provider.listShifts({
      config: apiKeyConfig(),
      externalScheduleId: "sched-1",
      from: NOW,
      to,
      cursor: null,
    });
    expect(uncovered.shifts).toEqual([]);
  });

  test("a window entirely in the past asks GoAlert nothing", async () => {
    const { shifts } = await provider.listShifts({
      config: apiKeyConfig(),
      externalScheduleId: "sched-1",
      from: new Date("2026-12-01T00:00:00Z"),
      to: new Date("2026-12-02T00:00:00Z"),
      cursor: null,
    });
    expect(shifts).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  test("an unknown schedule is a clear error", async () => {
    graphql = () => Response.json({ data: { schedule: null } });
    await expect(
      provider.listShifts({
        config: apiKeyConfig(),
        externalScheduleId: "gone",
        from: NOW,
        to: new Date(NOW.getTime() + 3_600_000),
        cursor: null,
      }),
    ).rejects.toThrow(/This schedule no longer exists in GoAlert/);
  });

  test("password mode signs in with a same-origin referer, then uses the session as bearer", async () => {
    graphql = () =>
      Response.json({
        data: {
          schedules: {
            nodes: [],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
    await provider.listSchedules({
      config: {
        baseUrl: `http://127.0.0.1:${server.port}`,
        authMode: "password",
        username: "u",
        password: "right",
      },
      cursor: null,
    });
    expect(calls[0]?.path).toBe("/api/v2/identity/providers/basic");
    expect(calls[0]?.referer).toBe(`http://127.0.0.1:${server.port}/`);
    expect(calls[1]?.authorization).toBe("Bearer SESSION123");
  });

  test("a wrong password says so, without echoing it", async () => {
    const error = await provider
      .listSchedules({
        config: {
          baseUrl: `http://127.0.0.1:${server.port}`,
          authMode: "password",
          username: "u",
          password: "wrong-secret",
        },
        cursor: null,
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoAlertError);
    expect((error as GoAlertError).kind).toBe("auth");
    expect((error as Error).message).toContain(
      "refused the username or password",
    );
    expect((error as Error).message).not.toContain("wrong-secret");
  });

  test("a key made for another query points at the connection form", async () => {
    graphql = () =>
      Response.json({
        errors: [
          {
            message: "wrong query for API key",
            extensions: { code: "invalid_query" },
          },
        ],
        data: null,
      });
    const error = await provider
      .listSchedules({ config: apiKeyConfig(), cursor: null })
      .catch((e: unknown) => e);
    expect((error as GoAlertError).kind).toBe("query");
    expect((error as Error).message).toContain("different query");
  });

  test("a malformed key (plain 400) and a 401 are auth errors", async () => {
    graphql = () =>
      new Response("illegal base64 data at input byte 5", { status: 400 });
    const bad = await provider
      .listSchedules({ config: apiKeyConfig(), cursor: null })
      .catch((e: unknown) => e);
    expect((bad as GoAlertError).kind).toBe("auth");
    graphql = () => new Response("unauthorized", { status: 401 });
    const denied = await provider
      .listSchedules({ config: apiKeyConfig(), cursor: null })
      .catch((e: unknown) => e);
    expect((denied as GoAlertError).kind).toBe("auth");
    expect((denied as Error).message).toContain("API key");
    expect((denied as Error).message).not.toContain("KEY-1");
  });

  test("an unreachable instance is reported as such", async () => {
    const error = await provider
      .listSchedules({
        config: { ...apiKeyConfig(), baseUrl: "http://127.0.0.1:1" },
        cursor: null,
      })
      .catch((e: unknown) => e);
    expect((error as GoAlertError).kind).toBe("unreachable");
  });

  test("createAlert posts to the generic API with the service key as bearer and returns the dedup key", async () => {
    let received: Record<string, string> | undefined;
    generic = (body, authorization) => {
      received = body;
      expect(authorization).toBe("Bearer SERVICE-KEY");
      return new Response(null, { status: 204 });
    };
    const result = await provider.createAlert({
      config: apiKeyConfig(),
      externalServiceId: "SERVICE-KEY",
      summary: "DB down",
      dedupKey: "page-42",
      details: { system: "db" },
      severity: "critical",
      priority: "P1",
      escalationTarget: "platform-team",
      links: [
        { label: "Page", url: "https://checkstack.test/oncall/pages/page-42" },
      ],
    });
    expect(result).toEqual({ externalAlertId: "page-42" });
    // The generic API has no severity, priority or link fields: they ride in the details.
    expect(received).toEqual({
      summary: "DB down",
      details:
        "system: db\nseverity: critical\npriority: P1\nescalation: platform-team\nPage: https://checkstack.test/oncall/pages/page-42",
      dedup: "page-42",
    });
    expect(calls[0]?.path).toBe("/api/v2/generic/incoming");
    expect(calls[0]?.path).not.toContain("SERVICE-KEY");
  });

  test("resolveAlert closes by dedup key; a bad service key is a clear error", async () => {
    let received: Record<string, string> | undefined;
    generic = (body) => {
      received = body;
      return new Response(null, { status: 204 });
    };
    await provider.resolveAlert({
      config: apiKeyConfig(),
      externalServiceId: "SERVICE-KEY",
      externalAlertId: "page-42",
    });
    expect(received).toEqual({ dedup: "page-42", action: "close" });
    generic = () => new Response("nope", { status: 401 });
    await expect(
      provider.resolveAlert({
        config: apiKeyConfig(),
        externalServiceId: "BAD",
        externalAlertId: "page-42",
      }),
    ).rejects.toThrow(/integration key/);
  });
});

describe("GoAlert provider declaration", () => {
  test("declares what it can do and the versioned config the integration connection shares", () => {
    expect(provider.kind).toBe("external");
    expect(provider.capabilities).toEqual({ shifts: true, alerts: true });
    expect(provider.id).toBe("goalert");
    expect(provider.config).toBe(GOALERT_CONNECTION_CONFIG);
    expect(GOALERT_CONNECTION_CONFIG.version).toBe(1);
  });

  test("test() reports the number of visible schedules, and a failure as a result", async () => {
    graphql = () =>
      Response.json({
        data: {
          schedules: {
            nodes: [{ id: "s1", name: "A" }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
    expect(await provider.testConnection({ config: apiKeyConfig() })).toEqual({
      ok: true,
      message: "Connected. 1 schedule visible.",
    });
    graphql = () => new Response("unauthorized", { status: 401 });
    const failed = await provider.testConnection({ config: apiKeyConfig() });
    expect(failed.ok).toBe(false);
    expect(failed.message).not.toContain("KEY-1");
  });
});

describe("connection schema", () => {
  test("an API-key connection needs the key; a password connection needs both fields", () => {
    expect(
      GoAlertConnectionSchema.safeParse({
        baseUrl: "https://g.test",
        authMode: "apiKey",
      }).success,
    ).toBe(false);
    expect(
      GoAlertConnectionSchema.safeParse({
        baseUrl: "https://g.test",
        authMode: "apiKey",
        apiKey: "k",
      }).success,
    ).toBe(true);
    expect(
      GoAlertConnectionSchema.safeParse({
        baseUrl: "https://g.test",
        authMode: "password",
        username: "u",
      }).success,
    ).toBe(false);
    expect(
      GoAlertConnectionSchema.safeParse({
        baseUrl: "https://g.test",
        authMode: "password",
        username: "u",
        password: "p",
      }).success,
    ).toBe(true);
  });
});

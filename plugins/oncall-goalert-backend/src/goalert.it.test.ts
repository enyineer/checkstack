/**
 * Real-protocol test of the GoAlert provider against the official GoAlert image
 * (docker-compose-it.yml `goalert`). The fixture is created through GoAlert's
 * own GraphQL API as the bootstrapped admin: two users (with emails), a daily
 * rotation of them, a schedule on it, a service with a Generic API key, a
 * read-only user and two GraphQL API keys. Reruns reuse what already exists.
 */
import { beforeAll, describe, expect, it } from "bun:test";
import {
  describeItService,
  itServices,
  waitFor,
} from "@checkstack/test-utils-backend";
import {
  buildVerifiedEmailIndex,
  matchExternalUsers,
} from "@checkstack/oncall-backend-api";
import {
  GOALERT_READ_QUERY,
  GoAlertConnectionSchema,
} from "./connection-config";
import { createGoAlertIntegrationProvider } from "./integration-provider";
import { createGoAlertScheduleProvider } from "./schedule-provider";

const goalert = itServices.goalert;
const SCHEDULE_NAME = "it-checkstack-schedule";
const ROTATION_NAME = "it-checkstack-rotation";
const SERVICE_NAME = "it-checkstack-service";
const ALICE = {
  username: "it-alice",
  name: "Alice Anders",
  email: "alice@it.test",
};
const BOB = { username: "it-bob", name: "Bob Brown", email: "bob@it.test" };
const READER = { username: "it-reader", password: "it-reader-pass-123" };
const DAY_MS = 86_400_000;

async function login({
  username,
  password,
}: {
  username: string;
  password: string;
}): Promise<string> {
  const response = await fetch(
    `${goalert.url}/api/v2/identity/providers/basic`,
    {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        referer: `${goalert.url}/`,
      },
      body: new URLSearchParams({ username, password }).toString(),
    },
  );
  const cookie = response.headers
    .getSetCookie()
    .find((c) => c.startsWith("goalert_session.2="));
  if (!cookie) throw new Error(`GoAlert login failed for ${username}`);
  return cookie.split(";")[0]?.slice("goalert_session.2=".length) ?? "";
}

async function gql<T>({
  token,
  query,
  variables = {},
}: {
  token: string;
  query: string;
  variables?: Record<string, unknown>;
}): Promise<T> {
  const response = await fetch(`${goalert.url}/api/graphql`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await response.json()) as {
    data?: T;
    errors?: Array<{ message: string }>;
  };
  if (body.errors?.length)
    throw new Error(`GoAlert fixture error: ${body.errors[0]?.message}`);
  return body.data as T;
}

interface Fixture {
  scheduleId: string;
  rotationId: string;
  userIds: { alice: string; bob: string };
  serviceKey: string;
  serviceId: string;
  apiKey: string;
  otherQueryKey: string;
  adminToken: string;
}

async function ensureUser({
  token,
  username,
  name,
  email,
  password,
}: {
  token: string;
  username: string;
  name: string;
  email: string;
  password: string;
}): Promise<string> {
  const found = await gql<{
    users: { nodes: Array<{ id: string; name: string }> };
  }>({
    token,
    query: `query($s:String){ users(input:{search:$s, first:50}){ nodes{ id name } } }`,
    variables: { s: name },
  });
  const existing = found.users.nodes.find((u) => u.name === name);
  if (existing) return existing.id;
  const created = await gql<{ createUser: { id: string } }>({
    token,
    query: `mutation($i:CreateUserInput!){ createUser(input:$i){ id } }`,
    variables: { i: { username, password, name, email, role: "user" } },
  });
  return created.createUser.id;
}

async function buildFixture(): Promise<Fixture> {
  const adminToken = await login({
    username: goalert.adminUser,
    password: goalert.adminPassword,
  });
  const alice = await ensureUser({
    token: adminToken,
    ...ALICE,
    password: "it-alice-pass-123",
  });
  const bob = await ensureUser({
    token: adminToken,
    ...BOB,
    password: "it-bob-pass-12345",
  });
  await ensureUser({
    token: adminToken,
    username: READER.username,
    name: "IT Reader",
    email: "reader@it.test",
    password: READER.password,
  });

  const rotations = await gql<{
    rotations: { nodes: Array<{ id: string; name: string }> };
  }>({
    token: adminToken,
    query: `query($s:String){ rotations(input:{search:$s, first:50}){ nodes{ id name } } }`,
    variables: { s: ROTATION_NAME },
  });
  let rotationId = rotations.rotations.nodes.find(
    (r) => r.name === ROTATION_NAME,
  )?.id;
  if (!rotationId) {
    rotationId = (
      await gql<{ createRotation: { id: string } }>({
        token: adminToken,
        query: `mutation($i:CreateRotationInput!){ createRotation(input:$i){ id } }`,
        variables: {
          i: {
            name: ROTATION_NAME,
            timeZone: "UTC",
            // A fixed anchor: handoffs are daily at 09:00 UTC, whatever day the suite runs.
            start: "2026-01-01T09:00:00Z",
            type: "daily",
            shiftLength: 1,
            userIDs: [alice, bob],
          },
        },
      })
    ).createRotation.id;
  }

  const schedules = await gql<{
    schedules: { nodes: Array<{ id: string; name: string }> };
  }>({
    token: adminToken,
    query: `query($s:String){ schedules(input:{search:$s, first:50}){ nodes{ id name } } }`,
    variables: { s: SCHEDULE_NAME },
  });
  let scheduleId = schedules.schedules.nodes.find(
    (s) => s.name === SCHEDULE_NAME,
  )?.id;
  if (!scheduleId) {
    scheduleId = (
      await gql<{ createSchedule: { id: string } }>({
        token: adminToken,
        query: `mutation($i:CreateScheduleInput!){ createSchedule(input:$i){ id } }`,
        variables: {
          i: {
            name: SCHEDULE_NAME,
            timeZone: "UTC",
            targets: [
              {
                target: { type: "rotation", id: rotationId },
                rules: [
                  {
                    start: "00:00",
                    end: "00:00",
                    weekdayFilter: Array.from({ length: 7 }, () => true),
                  },
                ],
              },
            ],
          },
        },
      })
    ).createSchedule.id;
  }

  const services = await gql<{
    services: {
      nodes: Array<{
        id: string;
        name: string;
        integrationKeys: Array<{ id: string; href: string; type: string }>;
      }>;
    };
  }>({
    token: adminToken,
    query: `query($s:String){ services(input:{search:$s, first:50}){ nodes{ id name integrationKeys{ id href type } } } }`,
    variables: { s: SERVICE_NAME },
  });
  let service = services.services.nodes.find((s) => s.name === SERVICE_NAME);
  if (!service) {
    const policy = await gql<{ createEscalationPolicy: { id: string } }>({
      token: adminToken,
      query: `mutation($i:CreateEscalationPolicyInput!){ createEscalationPolicy(input:$i){ id } }`,
      variables: {
        i: {
          name: `${SERVICE_NAME}-policy`,
          steps: [{ delayMinutes: 5, targets: [{ type: "user", id: alice }] }],
        },
      },
    });
    service = (
      await gql<{
        createService: {
          id: string;
          name: string;
          integrationKeys: Array<{ id: string; href: string; type: string }>;
        };
      }>({
        token: adminToken,
        query: `mutation($i:CreateServiceInput!){ createService(input:$i){ id name integrationKeys{ id href type } } }`,
        variables: {
          i: {
            name: SERVICE_NAME,
            escalationPolicyID: policy.createEscalationPolicy.id,
            newIntegrationKeys: [{ type: "generic", name: "checkstack" }],
          },
        },
      })
    ).createService;
  }
  const genericKey = service.integrationKeys.find((k) => k.type === "generic");
  const serviceKey = genericKey
    ? new URL(genericKey.href).searchParams.get("token")
    : null;
  if (!serviceKey)
    throw new Error(
      "GoAlert fixture: the service has no generic integration key",
    );

  const createKey = async ({
    name,
    query,
  }: {
    name: string;
    query: string;
  }): Promise<string> =>
    (
      await gql<{ createGQLAPIKey: { token: string } }>({
        token: adminToken,
        query: `mutation($i:CreateGQLAPIKeyInput!){ createGQLAPIKey(input:$i){ token } }`,
        variables: {
          i: {
            name: `${name}-${Date.now()}`,
            description: "Checkstack IT",
            expiresAt: new Date(Date.now() + 30 * DAY_MS).toISOString(),
            role: "user",
            query,
          },
        },
      })
    ).createGQLAPIKey.token;

  return {
    scheduleId,
    rotationId,
    userIds: { alice, bob },
    serviceKey,
    serviceId: service.id,
    apiKey: await createKey({ name: "checkstack", query: GOALERT_READ_QUERY }),
    otherQueryKey: await createKey({
      name: "other",
      query: "query { user { id } }",
    }),
    adminToken,
  };
}

describeItService("goalert", "oncall-goalert provider (real GoAlert)", () => {
  let fixture: Fixture;
  const raw = createGoAlertScheduleProvider() as Required<
    ReturnType<typeof createGoAlertScheduleProvider>
  >;
  type Config = Parameters<typeof raw.listSchedules>[0]["config"];
  // The provider answers one page at a time; GoAlert answers everything in one.
  const provider = {
    listShifts: async (args: {
      config: Config;
      externalScheduleId: string;
      from: Date;
      to: Date;
    }) => (await raw.listShifts({ ...args, cursor: null })).shifts,
    listSchedules: async ({ config }: { config: Config }) =>
      (await raw.listSchedules({ config, cursor: null })).schedules,
    createAlert: (args: {
      config: Config;
      externalServiceId: string;
      summary: string;
      dedupKey: string;
      details: Record<string, string>;
    }) =>
      raw.createAlert({
        ...args,
        severity: null,
        priority: null,
        escalationTarget: null,
        links: [],
      }),
    resolveAlert: raw.resolveAlert,
  };
  const apiKeyConfig = (apiKey: string) =>
    GoAlertConnectionSchema.parse({
      baseUrl: goalert.url,
      authMode: "apiKey",
      apiKey,
    });

  beforeAll(async () => {
    fixture = await buildFixture();
    // GoAlert's engine initialises a new rotation's state within a cycle or two;
    // until then the shift in progress is missing, or names a different person
    // than the rotation's active user. Wait until GoAlert agrees with itself,
    // and keeps agreeing over consecutive checks, before asserting on it.
    let agreeing = 0;
    await waitFor({
      description:
        "GoAlert to report the rotation's active user as the shift in progress",
      timeoutMs: 60_000,
      intervalMs: 500,
      check: async () => {
        const now = new Date();
        const shifts = await provider.listShifts({
          config: apiKeyConfig(fixture.apiKey),
          externalScheduleId: fixture.scheduleId,
          from: now,
          to: new Date(now.getTime() + 60_000),
        });
        const { rotation } = await gql<{
          rotation: { activeUserIndex: number; users: Array<{ id: string }> };
        }>({
          token: fixture.adminToken,
          query: `query($id:ID!){ rotation(id:$id){ activeUserIndex users{ id } } }`,
          variables: { id: fixture.rotationId },
        });
        const active = rotation.users[rotation.activeUserIndex]?.id;
        const inProgress = shifts[0];
        const agrees =
          inProgress !== undefined &&
          inProgress.start.getTime() <= now.getTime() &&
          inProgress.userRef.externalId === active;
        agreeing = agrees ? agreeing + 1 : 0;
        return agreeing >= 3;
      },
    });
  }, 90_000);

  it("lists the schedule through an API key bound to Checkstack's query", async () => {
    const schedules = await provider.listSchedules({
      config: apiKeyConfig(fixture.apiKey),
    });
    expect(schedules).toContainEqual({
      id: fixture.scheduleId,
      name: SCHEDULE_NAME,
    });
  });

  it("lists schedules through a username and password too", async () => {
    const schedules = await provider.listSchedules({
      config: GoAlertConnectionSchema.parse({
        baseUrl: goalert.url,
        authMode: "password",
        username: READER.username,
        password: READER.password,
      }),
    });
    expect(schedules.map((s) => s.id)).toContain(fixture.scheduleId);
  });

  it("listShifts matches the rotation, handoffs included, over a 4 day window", async () => {
    const now = new Date();
    const to = new Date(now.getTime() + 4 * DAY_MS);
    const shifts = await provider.listShifts({
      config: apiKeyConfig(fixture.apiKey),
      externalScheduleId: fixture.scheduleId,
      from: now,
      to,
    });
    // The truth, asked of GoAlert as the admin: who is active and the next handoffs.
    const rotation = await gql<{
      rotation: {
        activeUserIndex: number;
        nextHandoffTimes: string[];
        users: Array<{ id: string }>;
      };
    }>({
      token: fixture.adminToken,
      query: `query($id:ID!){ rotation(id:$id){ activeUserIndex nextHandoffTimes(num:5) users{ id } } }`,
      variables: { id: fixture.rotationId },
    });
    const { activeUserIndex, nextHandoffTimes, users } = rotation.rotation;
    const handoffs = nextHandoffTimes
      .map((t) => new Date(t))
      .filter((t) => t < to);
    expect(handoffs.length).toBeGreaterThanOrEqual(3);
    // Every handoff is 09:00 UTC (the rotation's anchor), a day apart.
    for (const handoff of handoffs) expect(handoff.getUTCHours()).toBe(9);

    const expectedUsers = [
      ...handoffs.map(
        (_, i) => users[(activeUserIndex + i) % users.length]?.id,
      ),
      users[(activeUserIndex + handoffs.length) % users.length]?.id,
    ];
    expect(shifts.map((s) => s.userRef.externalId)).toEqual(expectedUsers);
    // Contiguous: each shift ends where the next starts, on the handoff.
    expect(shifts[0]?.end.getTime()).toBe(handoffs[0]?.getTime());
    for (let i = 1; i < shifts.length; i += 1) {
      expect(shifts[i]?.start.getTime()).toBe(shifts[i - 1]?.end.getTime());
    }
    expect(shifts.at(-1)?.end.getTime()).toBe(to.getTime());
    // The two rotation members alternate.
    const ids = shifts.map((s) => s.userRef.externalId);
    expect(new Set(ids)).toEqual(
      new Set([fixture.userIds.alice, fixture.userIds.bob]),
    );
    expect(shifts.every((s) => s.userRef.email?.endsWith("@it.test"))).toBe(
      true,
    );
  });

  describe("a schedule with several rotations and restrictions", () => {
    const CAROL = {
      username: "it-carol",
      name: "Carol Clark",
      email: "carol@it.test",
    };
    const MULTI_NAME = "it-checkstack-multi-schedule";
    const SOLO_ROTATION = "it-checkstack-rotation-carol";
    let multiScheduleId = "";
    let carolId = "";

    const findByName = async ({
      field,
      name,
    }: {
      field: "rotations" | "schedules";
      name: string;
    }) => {
      const data = await gql<
        Record<string, { nodes: Array<{ id: string; name: string }> }>
      >({
        token: fixture.adminToken,
        query: `query($s:String){ ${field}(input:{search:$s, first:50}){ nodes{ id name } } }`,
        variables: { s: name },
      });
      return data[field]?.nodes.find((n) => n.name === name)?.id;
    };

    beforeAll(async () => {
      carolId = await ensureUser({
        token: fixture.adminToken,
        ...CAROL,
        password: "it-carol-pass-12345",
      });
      let soloRotation = await findByName({
        field: "rotations",
        name: SOLO_ROTATION,
      });
      if (!soloRotation) {
        soloRotation = (
          await gql<{ createRotation: { id: string } }>({
            token: fixture.adminToken,
            query: `mutation($i:CreateRotationInput!){ createRotation(input:$i){ id } }`,
            variables: {
              i: {
                name: SOLO_ROTATION,
                timeZone: "UTC",
                start: "2026-01-01T00:00:00Z",
                type: "daily",
                shiftLength: 1,
                userIDs: [carolId],
              },
            },
          })
        ).createRotation.id;
      }
      let scheduleId = await findByName({
        field: "schedules",
        name: MULTI_NAME,
      });
      if (!scheduleId) {
        // Sunday first, as GoAlert numbers weekdays: Monday to Friday only.
        const weekdays = [false, true, true, true, true, true, false];
        scheduleId = (
          await gql<{ createSchedule: { id: string } }>({
            token: fixture.adminToken,
            query: `mutation($i:CreateScheduleInput!){ createSchedule(input:$i){ id } }`,
            variables: {
              i: {
                name: MULTI_NAME,
                timeZone: "UTC",
                targets: [
                  {
                    // Rotation one: Alice and Bob, around the clock.
                    target: { type: "rotation", id: fixture.rotationId },
                    rules: [
                      {
                        start: "00:00",
                        end: "00:00",
                        weekdayFilter: Array.from({ length: 7 }, () => true),
                      },
                    ],
                  },
                  {
                    // Rotation two: Carol, 10:00 to 12:00 UTC, weekdays only.
                    target: { type: "rotation", id: soloRotation },
                    rules: [
                      { start: "10:00", end: "12:00", weekdayFilter: weekdays },
                    ],
                  },
                ],
              },
            },
          })
        ).createSchedule.id;
      }
      multiScheduleId = scheduleId;
      const tomorrow = new Date();
      tomorrow.setUTCHours(0, 0, 0, 0);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
      await waitFor({
        description: "GoAlert to compute the restricted rotation's shifts",
        timeoutMs: 30_000,
        intervalMs: 500,
        check: async () => {
          const shifts = await provider.listShifts({
            config: apiKeyConfig(fixture.apiKey),
            externalScheduleId: multiScheduleId,
            from: tomorrow,
            to: new Date(tomorrow.getTime() + 8 * DAY_MS),
          });
          return shifts.some((s) => s.userRef.externalId === carolId);
        },
      });
    }, 60_000);

    it("lists both rotations: the restricted one only inside its window and weekdays", async () => {
      const from = new Date();
      from.setUTCHours(0, 0, 0, 0);
      from.setUTCDate(from.getUTCDate() + 1);
      const to = new Date(from.getTime() + 8 * DAY_MS);
      const shifts = await provider.listShifts({
        config: apiKeyConfig(fixture.apiKey),
        externalScheduleId: multiScheduleId,
        from,
        to,
      });
      const carol = shifts.filter((s) => s.userRef.externalId === carolId);
      const others = shifts.filter((s) => s.userRef.externalId !== carolId);

      // Restricted rotation: whole 10:00 to 12:00 shifts, never on a weekend.
      expect(carol.length).toBeGreaterThanOrEqual(5);
      for (const shift of carol) {
        expect(shift.start.getUTCHours()).toBe(10);
        expect(shift.start.getUTCMinutes()).toBe(0);
        expect(shift.end.getTime() - shift.start.getTime()).toBe(2 * 3_600_000);
        expect([0, 6]).not.toContain(shift.start.getUTCDay());
      }
      // A weekend inside the window left a day without Carol.
      const carolDays = new Set(
        carol.map((s) => s.start.toISOString().slice(0, 10)),
      );
      expect(carolDays.size).toBe(carol.length);
      expect(carolDays.size).toBeLessThan(8);

      // The unrestricted rotation covers the window; while Carol is on call
      // one of Alice and Bob is on call too (two people at once, not merged).
      expect(new Set(others.map((s) => s.userRef.externalId))).toEqual(
        new Set([fixture.userIds.alice, fixture.userIds.bob]),
      );
      for (const shift of carol) {
        expect(
          others.some((o) => o.start <= shift.start && o.end >= shift.end),
        ).toBe(true);
      }
    });
  });

  describe("a schedule with overrides", () => {
    const SOLO_ALICE_ROTATION = "it-checkstack-rotation-alice-solo";
    let overrideScheduleId = "";
    let overrideStart = new Date(0);

    const createdId = async ({
      query,
      variables,
      field,
    }: {
      query: string;
      variables: Record<string, unknown>;
      field: string;
    }) =>
      (
        await gql<Record<string, { id: string }>>({
          token: fixture.adminToken,
          query,
          variables,
        })
      )[field]?.id ?? "";

    beforeAll(async () => {
      const found = await gql<{
        rotations: { nodes: Array<{ id: string; name: string }> };
      }>({
        token: fixture.adminToken,
        query: `query($s:String){ rotations(input:{search:$s, first:50}){ nodes{ id name } } }`,
        variables: { s: SOLO_ALICE_ROTATION },
      });
      const aliceRotation =
        found.rotations.nodes.find((r) => r.name === SOLO_ALICE_ROTATION)?.id ??
        (await createdId({
          field: "createRotation",
          query: `mutation($i:CreateRotationInput!){ createRotation(input:$i){ id } }`,
          variables: {
            i: {
              name: SOLO_ALICE_ROTATION,
              timeZone: "UTC",
              start: "2026-01-01T00:00:00Z",
              type: "daily",
              shiftLength: 1,
              userIDs: [fixture.userIds.alice],
            },
          },
        }));
      // A fresh schedule per run: overrides are time-bound and must not pile up on a reused one.
      overrideScheduleId = await createdId({
        field: "createSchedule",
        query: `mutation($i:CreateScheduleInput!){ createSchedule(input:$i){ id } }`,
        variables: {
          i: {
            name: `it-checkstack-override-schedule-${Date.now()}`,
            timeZone: "UTC",
            targets: [
              {
                target: { type: "rotation", id: aliceRotation },
                rules: [
                  {
                    start: "00:00",
                    end: "00:00",
                    weekdayFilter: Array.from({ length: 7 }, () => true),
                  },
                ],
              },
            ],
          },
        },
      });
      // Tomorrow 12:00 to 14:00 UTC: Bob takes over from Alice, then (a second
      // override, 16:00 to 17:00) Bob is added alongside her.
      overrideStart = new Date();
      overrideStart.setUTCHours(12, 0, 0, 0);
      overrideStart.setUTCDate(overrideStart.getUTCDate() + 1);
      const at = (hours: number) =>
        new Date(overrideStart.getTime() + hours * 3_600_000).toISOString();
      const override = `mutation($i:CreateUserOverrideInput!){ createUserOverride(input:$i){ id } }`;
      await createdId({
        field: "createUserOverride",
        query: override,
        variables: {
          i: {
            scheduleID: overrideScheduleId,
            addUserID: fixture.userIds.bob,
            removeUserID: fixture.userIds.alice,
            start: at(0),
            end: at(2),
          },
        },
      });
      await createdId({
        field: "createUserOverride",
        query: override,
        variables: {
          i: {
            scheduleID: overrideScheduleId,
            addUserID: fixture.userIds.bob,
            start: at(4),
            end: at(5),
          },
        },
      });
      await waitFor({
        // The engine initialises a new rotation within one cycle: until then the
        // shift in progress (Alice, from now) is missing from GoAlert's answer.
        description:
          "GoAlert to compute the schedule's shifts with the overrides",
        timeoutMs: 30_000,
        intervalMs: 500,
        check: async () => {
          const now = new Date();
          const shifts = await provider.listShifts({
            config: apiKeyConfig(fixture.apiKey),
            externalScheduleId: overrideScheduleId,
            from: now,
            to: new Date(overrideStart.getTime() + 6 * 3_600_000),
          });
          return (
            shifts.some((s) => s.userRef.externalId === fixture.userIds.bob) &&
            shifts.some(
              (s) =>
                s.userRef.externalId === fixture.userIds.alice &&
                s.start <= now,
            )
          );
        },
      });
    }, 60_000);

    it("a replace override swaps the person for its window, an add override puts a second person on call", async () => {
      const from = new Date(overrideStart.getTime() - 3_600_000);
      const to = new Date(overrideStart.getTime() + 6 * 3_600_000);
      const shifts = await provider.listShifts({
        config: apiKeyConfig(fixture.apiKey),
        externalScheduleId: overrideScheduleId,
        from,
        to,
      });
      const h = (hours: number) => overrideStart.getTime() + hours * 3_600_000;
      const spans = (id: string) =>
        shifts
          .filter((s) => s.userRef.externalId === id)
          .map((s) => [s.start.getTime(), s.end.getTime()]);
      // Alice: on call before the swap, off call 12:00-14:00, back until the end.
      expect(spans(fixture.userIds.alice)).toEqual([
        [from.getTime(), h(0)],
        [h(2), to.getTime()],
      ]);
      // Bob: the replacement window, then the added hour; Alice is ALSO on call then.
      expect(spans(fixture.userIds.bob)).toEqual([
        [h(0), h(2)],
        [h(4), h(5)],
      ]);
    });
  });

  it("maps both rotation users to Checkstack users by verified email", async () => {
    const now = new Date();
    const shifts = await provider.listShifts({
      config: apiKeyConfig(fixture.apiKey),
      externalScheduleId: fixture.scheduleId,
      from: now,
      to: new Date(now.getTime() + 3 * DAY_MS),
    });
    const refs = [
      ...new Map(shifts.map((s) => [s.userRef.externalId, s.userRef])).values(),
    ];
    const verifiedEmails = buildVerifiedEmailIndex({
      users: [
        {
          id: "cs-alice",
          email: "Alice@it.test",
          emailVerified: true,
          emailIsPlaceholder: false,
        },
        {
          id: "cs-bob",
          email: "bob@it.test",
          emailVerified: true,
          emailIsPlaceholder: false,
        },
      ],
    });
    const matched = matchExternalUsers({
      refs,
      verifiedEmails,
      manual: new Map(),
    });
    expect(matched.get(fixture.userIds.alice)).toEqual({
      userId: "cs-alice",
      source: "email",
    });
    expect(matched.get(fixture.userIds.bob)).toEqual({
      userId: "cs-bob",
      source: "email",
    });
    // An unverified address does not map.
    const unverified = matchExternalUsers({
      refs,
      verifiedEmails: buildVerifiedEmailIndex({
        users: [
          {
            id: "cs-alice",
            email: "alice@it.test",
            emailVerified: false,
            emailIsPlaceholder: false,
          },
        ],
      }),
      manual: new Map(),
    });
    expect(unverified.size).toBe(0);
  });

  it("createAlert opens an alert visible in GoAlert; resolveAlert closes it", async () => {
    const dedupKey = `page-${crypto.randomUUID()}`;
    const config = apiKeyConfig(fixture.apiKey);
    const { externalAlertId } = (await provider.createAlert?.({
      config,
      externalServiceId: fixture.serviceKey,
      summary: `Checkstack IT ${dedupKey}`,
      dedupKey,
      details: { system: "orders-db", severity: "critical" },
    })) ?? { externalAlertId: "" };
    expect(externalAlertId).toBe(dedupKey);

    const findAlert = async () => {
      const data = await gql<{
        alerts: {
          nodes: Array<{
            status: string;
            summary: string;
            details: string;
            serviceID: string;
          }>;
        };
      }>({
        token: fixture.adminToken,
        query: `query($s:String){ alerts(input:{search:$s, first:5, filterByStatus:[StatusAcknowledged,StatusUnacknowledged,StatusClosed]}){ nodes{ status summary details serviceID } } }`,
        variables: { s: dedupKey },
      });
      return data.alerts.nodes[0];
    };
    const open = await findAlert();
    expect(open?.status).toBe("StatusUnacknowledged");
    expect(open?.details).toContain("system: orders-db");
    expect(open?.serviceID).toBe(fixture.serviceId);

    // The same dedup key does not open a second alert.
    await provider.createAlert?.({
      config,
      externalServiceId: fixture.serviceKey,
      summary: `Checkstack IT ${dedupKey}`,
      dedupKey,
      details: {},
    });
    const again = await gql<{ alerts: { nodes: unknown[] } }>({
      token: fixture.adminToken,
      query: `query($s:String){ alerts(input:{search:$s, first:5, filterByStatus:[StatusAcknowledged,StatusUnacknowledged,StatusClosed]}){ nodes{ status } } }`,
      variables: { s: dedupKey },
    });
    expect(again.alerts.nodes).toHaveLength(1);

    await provider.resolveAlert?.({
      config,
      externalServiceId: fixture.serviceKey,
      externalAlertId,
    });
    expect((await findAlert())?.status).toBe("StatusClosed");
  });

  it("the integration provider's connection test reports the schedule count", async () => {
    const result = await createGoAlertIntegrationProvider().testConnection?.({
      config: apiKeyConfig(fixture.apiKey),
    });
    expect(result?.ok).toBe(true);
    expect(result?.message).toMatch(/Connected\. \d+ schedules? visible/);
  });

  describe("bad credentials give a clear error", () => {
    it("a malformed API key", async () => {
      await expect(
        provider.listSchedules({ config: apiKeyConfig("not-a-real-key") }),
      ).rejects.toThrow(/API key|GoAlert/);
      const result = await createGoAlertIntegrationProvider().testConnection?.({
        config: apiKeyConfig("not-a-real-key"),
      });
      expect(result?.ok).toBe(false);
      expect(result?.message).not.toContain("not-a-real-key");
    });

    it("a valid key made for another query", async () => {
      await expect(
        provider.listSchedules({ config: apiKeyConfig(fixture.otherQueryKey) }),
      ).rejects.toThrow(/different query/);
    });

    it("a wrong password", async () => {
      await expect(
        provider.listSchedules({
          config: GoAlertConnectionSchema.parse({
            baseUrl: goalert.url,
            authMode: "password",
            username: READER.username,
            password: "definitely-wrong",
          }),
        }),
      ).rejects.toThrow(/refused the username or password/);
    });

    it("a wrong service integration key", async () => {
      await expect(
        provider.createAlert?.({
          config: apiKeyConfig(fixture.apiKey),
          externalServiceId: crypto.randomUUID(),
          summary: "x",
          dedupKey: "x",
          details: {},
        }),
      ).rejects.toThrow(/integration key/);
    });
  });
});

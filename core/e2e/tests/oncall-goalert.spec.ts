import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import {
  request as playwrightRequest,
  type APIRequestContext,
} from "@playwright/test";

/**
 * A GoAlert schedule mirrored into on-call, end to end against a REAL GoAlert
 * (docker-compose-it.yml `goalert`). `CHECKSTACK_E2E_GOALERT_URL` names the
 * instance. Locally the spec skips without it; in CI (`CI` set) it NEVER skips:
 * the E2E job starts GoAlert and sets the URL, and a missing URL fails the
 * spec instead of silently dropping the coverage.
 *
 * The fixture is created through GoAlert's own API as its bootstrapped admin:
 * two people with emails and a daily rotation of them. Checkstack gets one user
 * with a VERIFIED matching email and one with an UNVERIFIED matching email:
 * the first resolves by email, the second stays unmapped until an admin maps
 * them by hand in the editor. Data-isolated: everything is namespaced.
 */
test.describe.configure({ mode: "serial" });

const GOALERT_URL = process.env.CHECKSTACK_E2E_GOALERT_URL;
const GOALERT_ADMIN = process.env.CHECKSTACK_E2E_GOALERT_ADMIN ?? "admin";
const GOALERT_ADMIN_PASSWORD =
  process.env.CHECKSTACK_E2E_GOALERT_ADMIN_PASSWORD ?? "it-goalert-admin-pass";
const SHOTS = process.env.SHOTS_DIR;
const NAV = 30_000;
/** GoAlert settling (up to 60 s) plus the 60 s verified-email index TTL, with headroom. */
const TEST_TIMEOUT = 180_000;
const NS = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const PASSWORD = "E2eGoalertPass123";

const IN_CI = !!process.env.CI;

test.skip(
  !GOALERT_URL && !IN_CI,
  "needs CHECKSTACK_E2E_GOALERT_URL (a GoAlert from docker-compose-it.yml)",
);

test.beforeAll(() => {
  if (IN_CI && !GOALERT_URL) {
    throw new Error(
      "CHECKSTACK_E2E_GOALERT_URL is not set in CI: the E2E job must start GoAlert (docker-compose-it.yml) and pass its URL.",
    );
  }
});

async function orpc<T = Record<string, unknown>>({
  request,
  plugin,
  proc,
  input,
  dates = [],
}: {
  request: APIRequestContext;
  plugin: string;
  proc: string;
  input?: unknown;
  /** Input fields that are dates (the RPC wire format tags them in `meta`). */
  dates?: string[];
}): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: {
      json: input ?? {},
      ...(dates.length > 0 ? { meta: dates.map((key) => [1, key]) } : {}),
    },
  });
  const text = await res.text();
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`,
  ).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

async function goalertToken(): Promise<string> {
  const response = await fetch(
    `${GOALERT_URL}/api/v2/identity/providers/basic`,
    {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        referer: `${GOALERT_URL}/`,
      },
      body: new URLSearchParams({
        username: GOALERT_ADMIN,
        password: GOALERT_ADMIN_PASSWORD,
      }).toString(),
    },
  );
  const cookie = response.headers
    .getSetCookie()
    .find((c) => c.startsWith("goalert_session.2="));
  if (!cookie) throw new Error("GoAlert admin login failed");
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
  const response = await fetch(`${GOALERT_URL}/api/graphql`, {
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
    throw new Error(`GoAlert: ${body.errors[0]?.message}`);
  return body.data as T;
}

/**
 * Waits until GoAlert's engine has initialized a new rotation: a REAL shift in
 * progress (it has begun and has not ended) names the rotation's active user,
 * on several consecutive reads. Right after creation GoAlert answers with a
 * zero-length shift at the end of the window that already names the active
 * user, so "the first shift names the active user" is true while the engine
 * has computed nothing; only a shift that spans "now" proves it is ready.
 */
async function waitForRotationToSettle({
  token,
  scheduleId,
  rotationId,
}: {
  token: string;
  scheduleId: string;
  rotationId: string;
}): Promise<void> {
  const REQUIRED_CONSECUTIVE_AGREEMENTS = 3;
  let agreeing = 0;
  await expect
    .poll(
      async () => {
        const now = new Date();
        const data = await gql<{
          schedule: {
            shifts: Array<{ start: string; end: string; user: { id: string } }>;
          };
          rotation: { activeUserIndex: number; users: Array<{ id: string }> };
        }>({
          token,
          query: `query($s:ID!,$r:ID!,$from:ISOTimestamp!,$to:ISOTimestamp!){
            schedule(id:$s){ shifts(start:$from,end:$to){ start end user{ id } } }
            rotation(id:$r){ activeUserIndex users{ id } }
          }`,
          variables: {
            s: scheduleId,
            r: rotationId,
            from: now.toISOString(),
            to: new Date(now.getTime() + 60_000).toISOString(),
          },
        });
        const active = data.rotation.users[data.rotation.activeUserIndex]?.id;
        const inProgress = data.schedule.shifts.find(
          (shift) =>
            new Date(shift.start) <= now && new Date(shift.end) > now,
        );
        agreeing =
          active !== undefined && inProgress?.user.id === active
            ? agreeing + 1
            : 0;
        return agreeing;
      },
      {
        message: "GoAlert to report the rotation's active user as on call",
        timeout: 60_000,
        intervals: [500],
      },
    )
    .toBeGreaterThanOrEqual(REQUIRED_CONSECUTIVE_AGREEMENTS);
}

const ALICE = {
  name: `Alice Anders ${NS}`,
  email: `alice-${NS}@goalert-e2e.test`,
};
const BOB = { name: `Bob Brown ${NS}`, email: `bob-${NS}@goalert-e2e.test` };
const SCHEDULE_NAME = `E2E on-call ${NS}`;

let scheduleId = "";
/** What the first test leaves behind for the second (the tests run serially). */
let firstConnectionId = "";
let aliceUserId = "";
let goalertAuthToken = "";

test("a GoAlert schedule is mirrored, matches people by verified email and shows the shifts", async ({
  page,
  request,
  baseURL,
}) => {
  // Waits on real conditions below (GoAlert's engine, the verified-email index
  // that Checkstack caches for a minute): the default 30 s cannot hold them.
  test.setTimeout(TEST_TIMEOUT);
  // GoAlert side: two people, a daily rotation of them, a schedule on it.
  const token = await goalertToken();
  goalertAuthToken = token;
  const users = await Promise.all(
    [ALICE, BOB].map(async (person, index) => {
      const created = await gql<{ createUser: { id: string } }>({
        token,
        query: `mutation($i:CreateUserInput!){ createUser(input:$i){ id } }`,
        variables: {
          i: {
            username: `e2e-${index}-${NS}`,
            password: `GoalertE2e-${NS}-pw`,
            name: person.name,
            email: person.email,
            role: "user",
          },
        },
      });
      return created.createUser.id;
    }),
  );
  const rotation = await gql<{ createRotation: { id: string } }>({
    token,
    query: `mutation($i:CreateRotationInput!){ createRotation(input:$i){ id } }`,
    variables: {
      i: {
        name: `e2e-rotation-${NS}`,
        timeZone: "UTC",
        start: "2026-01-01T09:00:00Z",
        type: "daily",
        shiftLength: 1,
        userIDs: users,
      },
    },
  });
  const goalertSchedule = await gql<{ createSchedule: { id: string } }>({
    token,
    query: `mutation($i:CreateScheduleInput!){ createSchedule(input:$i){ id } }`,
    variables: {
      i: {
        name: `E2E rota ${NS}`,
        timeZone: "UTC",
        targets: [
          {
            target: { type: "rotation", id: rotation.createRotation.id },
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

  await waitForRotationToSettle({
    token,
    scheduleId: goalertSchedule.createSchedule.id,
    rotationId: rotation.createRotation.id,
  });

  // Checkstack side: Alice's address is verified, Bob's is not.
  const anonymous = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { origin: baseURL ?? "" },
  });
  const ids: string[] = [];
  for (const person of [ALICE, BOB]) {
    const res = await anonymous.post("/api/auth/sign-up/email", {
      data: { name: person.name, email: person.email, password: PASSWORD },
    });
    expect(
      res.ok(),
      `sign-up ${person.email}: ${res.status()} ${await res.text()}`,
    ).toBeTruthy();
    ids.push(((await res.json()) as { user: { id: string } }).user.id);
  }
  await anonymous.dispose();
  await orpc({
    request,
    plugin: "auth",
    proc: "markEmailVerified",
    input: { userIds: [ids[0]] },
  });
  aliceUserId = ids[0] ?? "";

  // The connection signs in as the first fixture user (role User, the realistic least privilege).
  const connection = await orpc<{ id: string }>({
    request,
    plugin: "integration",
    proc: "createConnection",
    input: {
      providerId: "oncall-goalert.goalert",
      name: `GoAlert ${NS}`,
      config: {
        baseUrl: GOALERT_URL,
        authMode: "password",
        username: `e2e-0-${NS}`,
        password: `GoalertE2e-${NS}-pw`,
      },
    },
  });
  firstConnectionId = connection.id;
  const test_ = await orpc<{ ok: boolean; message: string }>({
    request,
    plugin: "integration",
    proc: "testConnection",
    input: { id: connection.id },
  });
  expect(test_.ok, test_.message).toBe(true);

  // The UI: create the mirrored schedule through the editor.
  await page.goto("/oncall/schedules/new", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: "New on-call schedule", level: 1 }),
  ).toBeVisible({ timeout: NAV });
  await page.getByRole("radio", { name: "Read from GoAlert" }).click();
  await page.getByRole("combobox", { name: "GoAlert connection" }).click();
  await page.getByRole("option", { name: `GoAlert ${NS}` }).click();
  await page.getByRole("combobox", { name: "GoAlert schedule" }).click();
  await page.getByRole("option", { name: `E2E rota ${NS}` }).click();
  await page.locator("#oc-name").fill(SCHEDULE_NAME);
  if (SHOTS) {
    await page.waitForTimeout(400); // the picker's close animation
    await page.setViewportSize({ width: 1400, height: 1100 });
    await page.screenshot({
      path: `${SHOTS}/schedule-editor-new-goalert-source.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Create on-call schedule" }).last().click();
  await expect(page).toHaveURL(/\/oncall\/schedules\/(?!new$)[^/]+$/, {
    timeout: NAV,
  });
  scheduleId = page.url().split("/").pop() ?? "";
  expect(scheduleId).not.toBe("new");
  expect(goalertSchedule.createSchedule.id).toBeTruthy();

  // The timeline shows GoAlert's shifts; the people section shows who resolves how.
  await expect(
    page.getByRole("heading", { name: "People", level: 2 }),
  ).toBeVisible({ timeout: NAV });
  // Scoped to the People region: the name also appears in the timeline, where
  // `.first()` can land on a hidden copy.
  const people = page.getByRole("region", { name: "People" });
  await expect(people.getByText(ALICE.name).first()).toBeVisible({
    timeout: NAV,
  });
  // Checkstack matches people through a verified-email index it caches on the
  // shared cache for VERIFIED_EMAILS_TTL_MS (60 s). A read of that index shortly
  // before Alice was verified (a retry of this serial file right after a failed
  // attempt, another schedule being read) serves the old index until it
  // expires, so reload until the match appears instead of asserting once.
  await expect(async () => {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page
        .getByRole("region", { name: "People" })
        .getByText("(matched by verified email)")
        .first(),
    ).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 90_000, intervals: [2000] });
  await expect(people.getByText("No Checkstack user: cannot be alerted")).toBeVisible({
    timeout: NAV,
  });
  await expect(
    page.getByText(
      "1 of 2 people have no Checkstack user yet and cannot be alerted.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Next 14 days", level: 2 }),
  ).toBeVisible();
  if (SHOTS) {
    await page.setViewportSize({ width: 1400, height: 1500 });
    await page.screenshot({
      path: `${SHOTS}/schedule-editor-goalert-unmapped.png`,
      fullPage: true,
    });
  }

  // An admin chooses Bob's user by hand.
  await page
    .getByRole("combobox", {
      name: new RegExp(`Checkstack user of ${BOB.name}`),
    })
    .click();
  await page.getByRole("option", { name: new RegExp(BOB.name) }).click();
  await expect(page.getByText("(chosen by hand)")).toBeVisible({
    timeout: NAV,
  });
  await expect(
    page.getByText(
      "Everyone on the GoAlert schedule matches a Checkstack user.",
    ),
  ).toBeVisible({ timeout: NAV });
  if (SHOTS) {
    await page.screenshot({
      path: `${SHOTS}/schedule-editor-goalert-mapped.png`,
      fullPage: true,
    });
  }

  // The read side resolves them as Checkstack users, not as names.
  const shifts = await orpc<{
    final: Array<{ user: { userId: string | null; name: string | null } }>;
  }>({
    request,
    plugin: "oncall",
    proc: "listShifts",
    dates: ["from", "to"],
    input: {
      scheduleId,
      from: new Date().toISOString(),
      to: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    },
  });
  expect(shifts.final.length).toBeGreaterThanOrEqual(2);
  expect(new Set(shifts.final.map((s) => s.user.userId))).toEqual(new Set(ids));
});

test("a mirrored schedule is switched to another connection and schedule through the picker", async ({
  page,
  request,
}) => {
  test.setTimeout(TEST_TIMEOUT);
  expect(scheduleId, "the first test creates the mirrored schedule").not.toBe(
    "",
  );
  const token = goalertAuthToken;

  // A second GoAlert schedule whose rotation is only Alice, and a second
  // connection (a different name, the same GoAlert), so the switch is visible
  // in the connection AND the schedule.
  const found = await gql<{
    users: { nodes: Array<{ id: string; name: string }> };
  }>({
    token,
    query: `query($q:String!){ users(input:{search:$q, first:20}){ nodes{ id name } } }`,
    variables: { q: ALICE.name },
  });
  const aliceGoalertId = found.users.nodes.find(
    (u) => u.name === ALICE.name,
  )?.id;
  expect(aliceGoalertId, "Alice exists in GoAlert").toBeTruthy();
  const rotation = await gql<{ createRotation: { id: string } }>({
    token,
    query: `mutation($i:CreateRotationInput!){ createRotation(input:$i){ id } }`,
    variables: {
      i: {
        name: `e2e-rotation-b-${NS}`,
        timeZone: "UTC",
        start: "2026-01-01T09:00:00Z",
        type: "daily",
        shiftLength: 1,
        userIDs: [aliceGoalertId],
      },
    },
  });
  const secondName = `E2E rota B ${NS}`;
  const secondSchedule = await gql<{ createSchedule: { id: string } }>({
    token,
    query: `mutation($i:CreateScheduleInput!){ createSchedule(input:$i){ id } }`,
    variables: {
      i: {
        name: secondName,
        timeZone: "UTC",
        targets: [
          {
            target: { type: "rotation", id: rotation.createRotation.id },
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
  await waitForRotationToSettle({
    token,
    scheduleId: secondSchedule.createSchedule.id,
    rotationId: rotation.createRotation.id,
  });
  const secondConnection = await orpc<{ id: string }>({
    request,
    plugin: "integration",
    proc: "createConnection",
    input: {
      providerId: "oncall-goalert.goalert",
      name: `GoAlert B ${NS}`,
      config: {
        baseUrl: GOALERT_URL,
        authMode: "password",
        username: `e2e-0-${NS}`,
        password: `GoalertE2e-${NS}-pw`,
      },
    },
  });
  expect(secondConnection.id).not.toBe(firstConnectionId);

  // Before: the schedule mirrors the first rotation (Alice and Bob).
  const before = await orpc<{
    providerConfigRef: string | null;
    externalScheduleId: string | null;
  }>({
    request,
    plugin: "oncall",
    proc: "getSchedule",
    input: { id: scheduleId },
  });
  expect(before.providerConfigRef).toBe(firstConnectionId);

  await page.goto(`/oncall/schedules/${scheduleId}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByRole("heading", { name: "People", level: 2 }),
  ).toBeVisible({ timeout: NAV });
  const connectionPicker = page.getByRole("combobox", {
    name: "GoAlert connection",
  });
  if (!(await connectionPicker.isVisible())) {
    await page.getByRole("button", { name: /^Source/ }).click();
  }
  // Switching the connection forgets the schedule picked under the old one.
  await connectionPicker.click();
  await page.getByRole("option", { name: `GoAlert B ${NS}` }).click();
  await expect(
    page.getByRole("combobox", { name: "GoAlert schedule" }),
  ).toContainText("Choose a GoAlert schedule", { timeout: NAV });
  await page.getByRole("combobox", { name: "GoAlert schedule" }).click();
  await page.getByRole("option", { name: secondName }).click();
  await expect(
    page.getByRole("combobox", { name: "GoAlert schedule" }),
  ).toContainText(secondName);
  if (SHOTS) {
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: 1400, height: 1300 });
    await page.screenshot({
      path: `${SHOTS}/schedule-editor-goalert-switch.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Save changes" }).last().click();

  // After: stored against the second connection and schedule, and the read
  // side now resolves Alice only.
  await expect(async () => {
    const after = await orpc<{
      providerConfigRef: string | null;
      externalScheduleId: string | null;
    }>({
      request,
      plugin: "oncall",
      proc: "getSchedule",
      input: { id: scheduleId },
    });
    expect(after.providerConfigRef).toBe(secondConnection.id);
    expect(after.externalScheduleId).not.toBe(before.externalScheduleId);
  }).toPass({ timeout: NAV });
  await expect(async () => {
    const shifts = await orpc<{
      final: Array<{ user: { userId: string | null } }>;
    }>({
      request,
      plugin: "oncall",
      proc: "listShifts",
      dates: ["from", "to"],
      input: {
        scheduleId,
        from: new Date().toISOString(),
        to: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      },
    });
    expect(shifts.final.length).toBeGreaterThan(0);
    expect(new Set(shifts.final.map((s) => s.user.userId))).toEqual(
      new Set([aliceUserId]),
    );
  }).toPass({ timeout: 30_000 });
});

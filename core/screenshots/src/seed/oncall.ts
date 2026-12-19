import type { CheckstackClient } from "@checkstack/sdk";
import { AUTH_BASE, PUBLIC_ORIGIN } from "../config.ts";
import { seedOncallPages } from "./oncall-pages.ts";
import { seedCallFlows } from "./oncall-voice.ts";
import type { AiIntegrationSeed } from "./entities.ts";

/**
 * The on-call demo world: people, teams, rotating schedules (with an override
 * for holiday cover), escalation policies that walk app, email and chat
 * notifications, then phone calls, then a manager, attachments to the demo
 * systems / groups / teams, and a spread of pages in every state.
 *
 * Everything goes through the real RPC API except the page history: a page's
 * timeline (who was reached on which channel, a key press on a call) is the
 * product of hours of real escalation, so it is written straight into the
 * on-call tables (see `oncall-pages.ts`).
 */

const PASSWORD = "Checkstack-Demo-2026";
const EMAIL_DOMAIN = "acme.dev";

interface PersonSpec {
  key: string;
  name: string;
  team: "Payments" | "Platform" | "Storefront";
}

/** Made-up people; nobody here exists. */
const PEOPLE: readonly PersonSpec[] = [
  { key: "priya", name: "Priya Nair", team: "Payments" },
  { key: "marcus", name: "Marcus Weber", team: "Payments" },
  { key: "sofia", name: "Sofia Alvarez", team: "Payments" },
  { key: "jonas", name: "Jonas Becker", team: "Payments" },
  { key: "hannah", name: "Hannah Lindqvist", team: "Platform" },
  { key: "tomas", name: "Tomas Novak", team: "Platform" },
  { key: "daniel", name: "Daniel Okafor", team: "Platform" },
  { key: "mei", name: "Mei Tanaka", team: "Storefront" },
  { key: "lucas", name: "Lucas Ferreira", team: "Storefront" },
  { key: "amara", name: "Amara Osei", team: "Storefront" },
] as const;

/** Ids the page seeder and the capturer need. */
export interface OncallRefs {
  /** User id by person key (the admin is `alex`). */
  users: Record<string, string>;
  /** Display name by person key. */
  names: Record<string, string>;
  systemIds: Record<string, string>;
  paymentsPolicyId: string;
  criticalFlowId: string;
}

interface UserSignUp {
  user: { id: string };
}

async function signUp({
  name,
  email,
}: {
  name: string;
  email: string;
}): Promise<string> {
  const res = await fetch(`${AUTH_BASE}/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: PUBLIC_ORIGIN },
    body: JSON.stringify({ name, email, password: PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`Sign-up of ${email} failed: ${res.status} ${await res.text()}`);
  }
  return ((await res.json()) as UserSignUp).user.id;
}

/** The Monday on or before `now`, as YYYY-MM-DD in `timeZone`, counting from the handoff hour. */
export function mondayOnOrBefore({
  now,
  timeZone,
  handoffHour,
}: {
  now: Date;
  timeZone: string;
  handoffHour: number;
}): string {
  // Shift back by the handoff hour so a Monday before the handoff counts as the
  // previous rotation, then walk back to a Monday in the schedule's zone.
  let cursor = new Date(now.getTime() - handoffHour * 3_600_000);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });
  for (let i = 0; i < 8; i++) {
    const parts = Object.fromEntries(
      fmt.formatToParts(cursor).map((p) => [p.type, p.value]),
    );
    if (parts.weekday === "Mon") return `${parts.year}-${parts.month}-${parts.day}`;
    cursor = new Date(cursor.getTime() - 86_400_000);
  }
  throw new Error("No Monday within a week");
}

export async function seedOncall({
  client,
  adminUserId,
  adminName,
  aiIntegration,
  databaseUrl,
}: {
  client: CheckstackClient;
  adminUserId: string;
  adminName: string;
  aiIntegration: AiIntegrationSeed;
  databaseUrl: string;
}): Promise<OncallRefs> {
  const day = 86_400_000;
  const now = new Date();

  // --- people and teams ------------------------------------------------------
  const users: Record<string, string> = { alex: adminUserId };
  const names: Record<string, string> = { alex: adminName };
  for (const person of PEOPLE) {
    users[person.key] = await signUp({
      name: person.name,
      email: `${person.key}@${EMAIL_DOMAIN}`,
    });
    names[person.key] = person.name;
  }
  await client.auth.markEmailVerified({ userIds: Object.values(users) });
  // The people a policy reaches answer pages from Home too: the Responder role.
  for (const person of PEOPLE) {
    await client.auth.updateUserRoles({
      userId: users[person.key] as string,
      roles: ["responder"],
    });
  }

  const teams = await client.auth.getTeams();
  const teamId = (name: string): string => {
    const found = teams.find((t) => t.name === name);
    if (!found) throw new Error(`Seed team ${name} is missing`);
    return found.id;
  };
  for (const person of PEOPLE) {
    await client.auth.addUserToTeam({
      teamId: teamId(person.team),
      userId: users[person.key] as string,
    });
  }
  await client.auth.addUserToTeam({
    teamId: teamId("Payments"),
    userId: adminUserId,
  });
  const u = (key: string): string => users[key] as string;

  // --- schedules ---------------------------------------------------------------
  const berlinMonday = mondayOnOrBefore({
    now,
    timeZone: "Europe/Berlin",
    handoffHour: 9,
  });
  const londonMonday = mondayOnOrBefore({
    now,
    timeZone: "Europe/London",
    handoffHour: 19,
  });
  const newYorkMonday = mondayOnOrBefore({
    now,
    timeZone: "America/New_York",
    handoffHour: 10,
  });

  const primary = await client.oncall.createSchedule({
    name: "Payments primary",
    description: "First responder for checkout and payments. Weekly rotation.",
    timeZone: "Europe/Berlin",
    teamId: teamId("Payments"),
    layers: [
      {
        name: "Weekly rotation",
        startDate: berlinMonday,
        handoffTime: "09:00",
        rotationLength: 1,
        rotationUnit: "weeks",
        simultaneous: false,
        participants: [u("alex"), u("priya"), u("marcus"), u("sofia")],
        restrictions: [],
      },
    ],
  });
  const secondary = await client.oncall.createSchedule({
    name: "Payments secondary",
    description: "Backup when the primary does not answer.",
    timeZone: "Europe/Berlin",
    teamId: teamId("Payments"),
    layers: [
      {
        name: "Weekly rotation",
        startDate: berlinMonday,
        handoffTime: "09:00",
        rotationLength: 1,
        rotationUnit: "weeks",
        simultaneous: false,
        participants: [u("marcus"), u("sofia"), u("alex"), u("priya")],
        restrictions: [],
      },
    ],
  });
  const platform = await client.oncall.createSchedule({
    name: "Platform infrastructure",
    description: "Databases, cache, auth and edge. Day shift plus out of hours.",
    timeZone: "Europe/London",
    teamId: teamId("Platform"),
    layers: [
      {
        name: "Weekday day shift",
        startDate: londonMonday,
        handoffTime: "07:00",
        rotationLength: 1,
        rotationUnit: "days",
        simultaneous: false,
        participants: [u("hannah"), u("tomas"), u("daniel")],
        restrictions: [{ days: [1, 2, 3, 4, 5], start: "07:00", end: "19:00" }],
      },
      {
        name: "Out of hours",
        startDate: londonMonday,
        handoffTime: "19:00",
        rotationLength: 1,
        rotationUnit: "weeks",
        simultaneous: false,
        participants: [u("daniel"), u("hannah"), u("tomas")],
        restrictions: [],
      },
    ],
  });
  const storefront = await client.oncall.createSchedule({
    name: "Storefront web",
    description: "Storefront and search. Weekly rotation, US Eastern.",
    timeZone: "America/New_York",
    teamId: teamId("Storefront"),
    layers: [
      {
        name: "Weekly rotation",
        startDate: newYorkMonday,
        handoffTime: "10:00",
        rotationLength: 1,
        rotationUnit: "weeks",
        simultaneous: false,
        participants: [u("mei"), u("lucas"), u("amara")],
        restrictions: [],
      },
    ],
  });

  const management = await client.oncall.createSchedule({
    name: "Payments engineering manager",
    description: "The manager who is the last stop of the payments escalation.",
    timeZone: "Europe/Berlin",
    teamId: teamId("Payments"),
    layers: [
      {
        name: "Manager on call",
        startDate: berlinMonday,
        handoffTime: "09:00",
        rotationLength: 1,
        rotationUnit: "weeks",
        simultaneous: false,
        participants: [u("jonas")],
        restrictions: [],
      },
    ],
  });

  // Holiday cover on the primary schedule: Sofia takes a stretch over the
  // rotation (visible as an override bar on the schedule timeline).
  const coverStart = new Date(Math.ceil((now.getTime() + 4 * day) / 3_600_000) * 3_600_000);
  await client.oncall.addOverride({
    scheduleId: primary.id,
    userId: u("sofia"),
    start: coverStart,
    end: new Date(coverStart.getTime() + 36 * 3_600_000),
  });

  // --- voice call flows (referenced by the escalation levels) ------------------
  const flows = await seedCallFlows({
    client,
    paymentsTeamId: teamId("Payments"),
  });

  // --- escalation policies -----------------------------------------------------
  const paymentsPolicy = await client.oncall.createPolicy({
    name: "Payments critical",
    description:
      "Notify the primary, call primary and backup, then the whole team, then the manager.",
    repeatCount: 1,
    teamId: teamId("Payments"),
    levels: [
      {
        timeoutMinutes: 5,
        targets: [{ kind: "schedule", id: primary.id }],
        callFlowId: null,
      },
      {
        timeoutMinutes: 5,
        targets: [
          { kind: "schedule", id: primary.id },
          { kind: "schedule", id: secondary.id },
          { kind: "user", id: u("hannah") },
        ],
        callFlowId: flows.criticalFlowId,
      },
      {
        timeoutMinutes: 10,
        targets: [{ kind: "team", id: teamId("Payments") }],
        callFlowId: flows.criticalFlowId,
      },
      {
        timeoutMinutes: 15,
        targets: [{ kind: "schedule", id: management.id }],
        callFlowId: flows.criticalFlowId,
      },
    ],
  });
  const platformPolicy = await client.oncall.createPolicy({
    name: "Platform standard",
    description: "On-call engineer first, then the platform lead by phone.",
    repeatCount: 2,
    teamId: teamId("Platform"),
    levels: [
      {
        timeoutMinutes: 10,
        targets: [{ kind: "schedule", id: platform.id }],
        callFlowId: null,
      },
      {
        timeoutMinutes: 10,
        targets: [{ kind: "user", id: u("hannah") }],
        callFlowId: flows.defaultFlowId,
      },
    ],
  });
  const storefrontPolicy = await client.oncall.createPolicy({
    name: "Storefront business hours",
    description: "Notify the on-call engineer, then the whole team.",
    repeatCount: 0,
    teamId: teamId("Storefront"),
    levels: [
      {
        timeoutMinutes: 15,
        targets: [{ kind: "schedule", id: storefront.id }],
        callFlowId: null,
      },
      {
        timeoutMinutes: 30,
        targets: [{ kind: "team", id: teamId("Storefront") }],
        callFlowId: null,
      },
    ],
  });

  // --- attachments: who answers for which system -------------------------------
  const groups = await client.catalog.listGroups();
  const groupId = (name: string): string => {
    const found = groups.find((g) => g.name === name);
    if (!found) throw new Error(`Seed group ${name} is missing`);
    return found.id;
  };
  const attach = [
    { group: "Payments", team: "Payments", schedule: primary.id, policy: paymentsPolicy.id },
    { group: "Platform", team: "Platform", schedule: platform.id, policy: platformPolicy.id },
    { group: "Storefront", team: "Storefront", schedule: storefront.id, policy: storefrontPolicy.id },
  ] as const;
  for (const a of attach) {
    await client.oncall.setGroupAttachment({
      groupId: groupId(a.group),
      scheduleId: a.schedule,
      policyId: a.policy,
    });
    await client.oncall.setTeamAttachment({
      teamId: teamId(a.team),
      scheduleId: a.schedule,
      policyId: a.policy,
    });
  }
  const { systems } = await client.catalog.listSystems();
  const systemIds = Object.fromEntries(systems.map((s) => [s.name, s.id]));
  const checkoutId = systemIds["checkout-api"];
  if (!checkoutId) throw new Error("Seed system checkout-api is missing");
  // The flagship system carries its own attachment (it wins over its group's).
  await client.oncall.setSystemAttachment({
    systemId: checkoutId,
    scheduleId: primary.id,
    policyId: paymentsPolicy.id,
  });

  // --- voice assistant: the AI connection that writes the call summary ---------
  await client.voice.setAssistantSettings({
    connectionId: aiIntegration.integrationId,
  });

  await seedOncallPages({
    databaseUrl,
    client,
    users,
    systemIds,
    policyIds: {
      payments: paymentsPolicy.id,
      platform: platformPolicy.id,
      storefront: storefrontPolicy.id,
    },
    scheduleIds: {
      payments: primary.id,
      platform: platform.id,
      storefront: storefront.id,
    },
  });

  return {
    users,
    names,
    systemIds,
    paymentsPolicyId: paymentsPolicy.id,
    criticalFlowId: flows.criticalFlowId,
  };
}

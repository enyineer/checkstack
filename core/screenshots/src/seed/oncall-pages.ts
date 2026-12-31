import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as oncallSchema from "@checkstack/oncall-backend/src/schema";
import type { CheckstackClient } from "@checkstack/sdk";

/**
 * Pages in every state, with the timeline a real escalation leaves behind.
 *
 * A page's history (who was reached on which channel, a key press on a phone
 * call, the chain moving on) only exists after real time has passed, and the
 * paging engine escalates by timers. So the rows are written straight into the
 * on-call tables, with times relative to "now". The open pages get their
 * escalation timer pushed far out here (so the paging sweep never escalates
 * them behind a screenshot's back); the capture step brings it close right
 * before it looks at them (see `capture/oncall-capture.ts`).
 */

const SEARCH_PATH = "plugin_oncall,public";
const MINUTE = 60_000;

interface PageEventSeed {
  /** Minutes before now. */
  minutesAgo: number;
  type: string;
  level?: number;
  cycle?: number;
  user?: string;
  channel?: string;
  detail?: string;
}

interface PageSeed {
  systemKey: string;
  title: string;
  severity: "critical" | "high" | "medium";
  status: "open" | "acknowledged" | "resolved" | "expired";
  source: "problem" | "manual" | "automation";
  policyKey: "payments" | "platform" | "storefront";
  currentLevel: number;
  openedMinutesAgo: number;
  openedBy?: string;
  acknowledged?: { by: string; via: string; minutesAgo: number };
  resolvedMinutesAgo?: number;
  expiredMinutesAgo?: number;
  events: PageEventSeed[];
}

/** The levels' channel results of one person: in-app, email and chat. */
function chat({
  minutesAgo,
  level,
  user,
  channels = ["In app", "Email", "Slack"],
}: {
  minutesAgo: number;
  level: number;
  user: string;
  channels?: string[];
}): PageEventSeed[] {
  return [
    { minutesAgo, type: "notified", level, cycle: 0, user },
    ...channels.map((channel) => ({
      minutesAgo,
      type: "delivered",
      level,
      cycle: 0,
      user,
      channel,
    })),
  ];
}

const PAGES: readonly PageSeed[] = [
  // Triggered and escalated: the primary did not answer, the phone calls started.
  {
    systemKey: "checkout-api",
    title: "Checkout API: 5xx error rate above 5%",
    severity: "critical",
    status: "open",
    source: "problem",
    policyKey: "payments",
    currentLevel: 1,
    openedMinutesAgo: 7,
    events: [
      { minutesAgo: 7.02, type: "opened", detail: "A problem opened on the system" },
      ...chat({ minutesAgo: 7, level: 0, user: "alex" }),
      {
        minutesAgo: 2,
        type: "escalated",
        level: 1,
        cycle: 0,
        detail: "Nobody answered; escalated to level 2",
      },
      ...chat({
        minutesAgo: 2,
        level: 1,
        user: "alex",
        channels: ["In app", "Phone call"],
      }),
      ...chat({
        minutesAgo: 2,
        level: 1,
        user: "marcus",
        channels: ["In app", "Slack", "Phone call"],
      }),
    ],
  },
  // Triggered just now, still on the first level.
  {
    systemKey: "web-storefront",
    title: "Storefront homepage returning 502 from the edge",
    severity: "high",
    status: "open",
    source: "problem",
    policyKey: "storefront",
    currentLevel: 0,
    openedMinutesAgo: 2,
    events: [
      { minutesAgo: 2 + 0.02, type: "opened", detail: "A problem opened on the system" },
      ...chat({
        minutesAgo: 2,
        level: 0,
        user: "mei",
        channels: ["In app", "Email"],
      }),
    ],
  },
  // Acknowledged on a phone call: the lead pressed 1.
  {
    systemKey: "postgres-primary",
    title: "Postgres primary: connections at 92% of the limit",
    severity: "high",
    status: "acknowledged",
    source: "problem",
    policyKey: "platform",
    currentLevel: 1,
    openedMinutesAgo: 52,
    acknowledged: { by: "hannah", via: "voice", minutesAgo: 41 },
    events: [
      { minutesAgo: 52 + 0.02, type: "opened", detail: "A problem opened on the system" },
      ...chat({
        minutesAgo: 52,
        level: 0,
        user: "daniel",
        channels: ["In app", "Slack"],
      }),
      {
        minutesAgo: 42,
        type: "escalated",
        level: 1,
        cycle: 0,
        detail: "Nobody answered; escalated to level 2",
      },
      ...chat({
        minutesAgo: 42,
        level: 1,
        user: "hannah",
        channels: ["In app", "Phone call"],
      }),
      {
        minutesAgo: 41,
        type: "acknowledged",
        level: 1,
        cycle: 0,
        user: "hannah",
        detail: "voice",
      },
    ],
  },
  // Acknowledged from the chat notification.
  {
    systemKey: "payments-service",
    title: "Payments gRPC: p99 latency above 800 ms",
    severity: "high",
    status: "acknowledged",
    source: "problem",
    policyKey: "payments",
    currentLevel: 0,
    openedMinutesAgo: 26,
    acknowledged: { by: "alex", via: "notification", minutesAgo: 23 },
    events: [
      { minutesAgo: 26 + 0.02, type: "opened", detail: "A problem opened on the system" },
      ...chat({ minutesAgo: 26, level: 0, user: "alex" }),
      {
        minutesAgo: 23,
        type: "acknowledged",
        level: 0,
        cycle: 0,
        user: "alex",
        detail: "notification",
      },
    ],
  },
  // History: resolved yesterday.
  {
    systemKey: "checkout-api",
    title: "Checkout API: 5xx error rate above 5%",
    severity: "critical",
    status: "resolved",
    source: "problem",
    policyKey: "payments",
    currentLevel: 0,
    openedMinutesAgo: 26 * 60,
    acknowledged: { by: "priya", via: "ui", minutesAgo: 26 * 60 - 4 },
    resolvedMinutesAgo: 25 * 60,
    events: [
      { minutesAgo: 26 * 60 + 0.02, type: "opened", detail: "A problem opened on the system" },
      ...chat({ minutesAgo: 26 * 60, level: 0, user: "priya" }),
      {
        minutesAgo: 26 * 60 - 4,
        type: "acknowledged",
        level: 0,
        cycle: 0,
        user: "priya",
        detail: "ui",
      },
      { minutesAgo: 25 * 60, type: "resolved", detail: "The problem recovered" },
    ],
  },
  // History: a manual page, answered by phone, closed by hand.
  {
    systemKey: "web-storefront",
    title: "Wrong price shown in the checkout banner",
    severity: "medium",
    status: "resolved",
    source: "manual",
    policyKey: "storefront",
    currentLevel: 0,
    openedMinutesAgo: 2 * 24 * 60 + 90,
    openedBy: "alex",
    acknowledged: { by: "mei", via: "voice", minutesAgo: 2 * 24 * 60 + 87 },
    resolvedMinutesAgo: 2 * 24 * 60 + 20,
    events: [
      { minutesAgo: 2 * 24 * 60 + 90 + 0.02, type: "opened", user: "alex", detail: "Paged manually" },
      ...chat({
        minutesAgo: 2 * 24 * 60 + 90,
        level: 0,
        user: "mei",
        channels: ["In app", "Email", "Phone call"],
      }),
      {
        minutesAgo: 2 * 24 * 60 + 87,
        type: "acknowledged",
        level: 0,
        cycle: 0,
        user: "mei",
        detail: "voice",
      },
      { minutesAgo: 2 * 24 * 60 + 20, type: "resolved", detail: "Closed by Alex Rivera" },
    ],
  },
  // History: nobody answered, the page expired.
  {
    systemKey: "search-service",
    title: "Search API: indexer queue stalled",
    severity: "medium",
    status: "expired",
    source: "problem",
    policyKey: "storefront",
    currentLevel: 1,
    openedMinutesAgo: 3 * 24 * 60,
    expiredMinutesAgo: 3 * 24 * 60 - 45,
    events: [
      { minutesAgo: 3 * 24 * 60 + 0.02, type: "opened", detail: "A problem opened on the system" },
      ...chat({
        minutesAgo: 3 * 24 * 60,
        level: 0,
        user: "lucas",
        channels: ["In app", "Email"],
      }),
      {
        minutesAgo: 3 * 24 * 60 - 15,
        type: "escalated",
        level: 1,
        cycle: 0,
        detail: "Nobody answered; escalated to level 2",
      },
      ...["mei", "lucas", "amara"].flatMap((user) =>
        chat({
          minutesAgo: 3 * 24 * 60 - 15,
          level: 1,
          user,
          channels: ["In app", "Email"],
        }),
      ),
      { minutesAgo: 3 * 24 * 60 - 45, type: "expired" },
    ],
  },
];

export async function seedOncallPages({
  databaseUrl,
  client,
  users,
  systemIds,
  policyIds,
  scheduleIds,
}: {
  databaseUrl: string;
  client: CheckstackClient;
  users: Record<string, string>;
  systemIds: Record<string, string>;
  policyIds: Record<"payments" | "platform" | "storefront", string>;
  scheduleIds: Record<"payments" | "platform" | "storefront", string>;
}): Promise<void> {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 2,
    options: `-c search_path=${SEARCH_PATH}`,
  });
  const db = drizzle({ client: pool, schema: oncallSchema });
  const now = Date.now();
  const at = (minutesAgo: number): Date => new Date(now - Math.round(minutesAgo * MINUTE));
  const userId = (key: string): string => {
    const id = users[key];
    if (!id) throw new Error(`Seed person ${key} is missing`);
    return id;
  };

  // Link a page to the real problem of its system when the demo world has one.
  const problems = await client.problems.listProblems({});
  const problemOf = (systemId: string) =>
    problems.problems.find((p) => p.systemId === systemId);

  try {
    for (const page of PAGES) {
      const systemId = systemIds[page.systemKey];
      if (!systemId) throw new Error(`Seed system ${page.systemKey} is missing`);
      const pageId = crypto.randomUUID();
      const active = page.status === "open" || page.status === "acknowledged";
      const problem =
        page.source === "problem" && active ? problemOf(systemId) : undefined;
      await db.insert(oncallSchema.pages).values({
        id: pageId,
        systemId,
        problemId: problem?.id ?? null,
        incidentId: null,
        dedupeKey: `${systemId}:${problem?.id ?? pageId}`,
        title: page.title,
        severity: page.severity,
        status: page.status,
        source: page.source,
        policyId: policyIds[page.policyKey],
        scheduleId: scheduleIds[page.policyKey],
        currentLevel: page.currentLevel,
        cycle: 0,
        // Far out on purpose; see the module comment.
        nextEscalationAt: page.status === "open" ? at(-6 * 60) : null,
        openedByUserId: page.openedBy ? userId(page.openedBy) : null,
        openedAt: at(page.openedMinutesAgo),
        acknowledgedAt: page.acknowledged ? at(page.acknowledged.minutesAgo) : null,
        acknowledgedByUserId: page.acknowledged ? userId(page.acknowledged.by) : null,
        acknowledgedVia: page.acknowledged?.via ?? null,
        resolvedAt:
          page.resolvedMinutesAgo === undefined ? null : at(page.resolvedMinutesAgo),
        expiredAt:
          page.expiredMinutesAgo === undefined ? null : at(page.expiredMinutesAgo),
        externalAlertId: null,
        updatedAt: at(0),
      });
      await db.insert(oncallSchema.pageEvents).values(
        page.events.map((event) => ({
          id: crypto.randomUUID(),
          pageId,
          at: at(event.minutesAgo),
          type: event.type,
          level: event.level ?? null,
          cycle: event.cycle ?? null,
          userId: event.user ? userId(event.user) : null,
          channel: event.channel ?? null,
          detail: event.detail ?? null,
        })),
      );
    }
  } finally {
    await pool.end();
  }
}

import type { StatusOrNeutral } from "@checkstack/common";
import { minutesText } from "./onCallView.logic";
import {
  ESCALATION_REASON_REQUESTED,
  EXPIRY_REASON_UNREACHED,
  SKIP_REASON_UNREADABLE,
  type EscalationPolicy,
  type Page,
  type PageAckVia,
  type PageStatus,
  type PageSyncLink,
  type PageTimelineEvent,
} from "@checkstack/oncall-common";

export interface StatusPresentation {
  label: string;
  /** The platform status glyph kind to draw it with. */
  glyph: StatusOrNeutral;
}

/** What the status of an on-call alert is called and how loudly it is shown. */
export function statusPresentation({
  status,
}: {
  status: PageStatus;
}): StatusPresentation {
  switch (status) {
    case "open": {
      return { label: "Open", glyph: "down" };
    }
    case "acknowledged": {
      // Somebody works on it. It is not over, so it is not green.
      return { label: "Being handled", glyph: "degraded" };
    }
    case "resolved": {
      return { label: "Resolved", glyph: "neutral" };
    }
    case "expired": {
      return { label: "Nobody answered", glyph: "down" };
    }
  }
}

/** Open alerts first (they wait for somebody), then as they came: newest first. */
export function openFirst({ pages }: { pages: readonly Page[] }): Page[] {
  return pages.toSorted(
    (a, b) => Number(b.status === "open") - Number(a.status === "open"),
  );
}

const VIA_LABELS: Record<PageAckVia, string> = {
  ui: "in Checkstack",
  notification: "from a notification",
  voice: "on a phone call",
  triage: "from Home",
  automation: "by an automation",
  external: "in the other tool",
};

export function viaLabel({ via }: { via: string | null }): string | null {
  if (!via) return null;
  return knownViaLabel({ via }) ?? `via ${via}`;
}

/** The wording for a known acknowledgement source; null for anything else. */
export function knownViaLabel({ via }: { via: string }): string | null {
  return Object.hasOwn(VIA_LABELS, via) ? VIA_LABELS[via as PageAckVia] : null;
}

const nameOf = ({
  user,
}: {
  user: { userId: string | null; name: string | null } | null;
}): string | null => user?.name ?? user?.userId ?? null;

/** "Alice, on a phone call": who took the alert and how, or null when nobody did. */
export function handledBy({ page }: { page: Page }): string | null {
  if (!page.acknowledgedBy && !page.acknowledgedAt) return null;
  const who = nameOf({ user: page.acknowledgedBy }) ?? "Somebody";
  const via = viaLabel({ via: page.acknowledgedVia });
  return `${who}${via ? `, ${via}` : ""}`;
}

/** What the escalation policy of an alert says about its length. */
export type StepPlan = { steps: number; repeatCount: number };

/** The step plan of every policy the caller may read, by policy id. */
export function stepPlans({
  policies,
}: {
  policies: readonly Pick<EscalationPolicy, "id" | "levels" | "repeatCount">[];
}): Map<string, StepPlan> {
  return new Map(
    policies.map((policy) => [
      policy.id,
      { steps: policy.levels.length, repeatCount: policy.repeatCount },
    ]),
  );
}

/**
 * The step plan of an alert: its policy's, one step for a schedule without a
 * policy, unknown when the policy cannot be read. A policy that lost steps
 * since the alert opened answers unknown too: never "Step 3 of 2".
 */
export function stepPlanOf({
  page,
  plans,
}: {
  page: Pick<Page, "policyId" | "currentLevel">;
  plans: ReadonlyMap<string, StepPlan>;
}): StepPlan | undefined {
  const plan = page.policyId
    ? plans.get(page.policyId)
    : { steps: 1, repeatCount: 0 };
  return plan && page.currentLevel < plan.steps ? plan : undefined;
}

/** "Step 2 of 3" / "Step 1 of 3, repeat 2": where the escalation is. Steps count from one. */
export function positionLabel({
  page,
  plan,
}: {
  page: Pick<Page, "currentLevel" | "cycle">;
  plan?: StepPlan;
}): string {
  const step = `Step ${page.currentLevel + 1}${plan ? ` of ${plan.steps}` : ""}`;
  return page.cycle > 0 ? `${step}, repeat ${page.cycle}` : step;
}

/** "Next step in 4 min" for an open alert; null otherwise. */
export function escalationCountdown({
  page,
  now,
  plan,
}: {
  page: Pick<
    Page,
    "status" | "nextEscalationAt" | "currentLevel" | "cycle"
  >;
  now: Date;
  plan?: StepPlan;
}): string | null {
  if (page.status !== "open" || !page.nextEscalationAt) return null;
  const atLastStep = plan !== undefined && page.currentLevel === plan.steps - 1;
  const what = atLastStep
    ? page.cycle >= plan.repeatCount
      ? "Last step, ends"
      : "Starts over"
    : "Next step";
  const ms = page.nextEscalationAt.getTime() - now.getTime();
  if (ms <= 0) return `${what} now`;
  return `${what} in ${minutesText({ minutes: Math.ceil(ms / 60_000) })}`;
}

/** Where an alert stands, in one line: "Step 2 of 3. Next step in 4 min". */
export function escalationLine(args: {
  page: Pick<
    Page,
    "status" | "nextEscalationAt" | "currentLevel" | "cycle"
  >;
  now: Date;
  plan?: StepPlan;
}): string {
  const countdown = escalationCountdown(args);
  return `${positionLabel(args)}${countdown ? `. ${countdown}` : ""}`;
}

export type PagesView = "active" | "history";

export const PAGES_VIEW_OPTIONS: ReadonlyArray<{
  value: PagesView;
  label: string;
}> = [
  { value: "active", label: "Open" },
  { value: "history", label: "History" },
];

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

export type TimelineEntry =
  | { kind: "event"; key: string; event: PageTimelineEvent; text: string }
  | {
      kind: "level";
      key: string;
      level: number;
      cycle: number;
      title: string;
      at: Date;
      /** Everyone the level notified, with how each channel went. */
      people: Array<{
        name: string;
        deliveries: Array<{
          channel: string;
          ok: boolean;
          detail: string | null;
        }>;
      }>;
    };

/** Details the server stores as a fixed text, in the words of the page. */
const STORED_DETAILS: Record<string, string> = {
  "Paged manually": "Somebody alerted the people on call",
  "Paged by an automation": "An automation alerted the people on call",
};

/** One line of plain words for an event that stands on its own. */
export function describeEvent({ event }: { event: PageTimelineEvent }): string {
  const who = nameOf({ user: event.user });
  switch (event.type) {
    case "opened": {
      if (event.detail === null) return "On-call alert opened";
      if (event.detail === "Paged manually" && who) {
        return `${who} alerted the people on call`;
      }
      return Object.hasOwn(STORED_DETAILS, event.detail)
        ? STORED_DETAILS[event.detail]!
        : event.detail;
    }
    case "escalated": {
      if (event.level === null) return "Escalated";
      const where = `Escalated to step ${event.level + 1}${event.cycle ? `, repeat ${event.cycle}` : ""}`;
      // The backend marks an escalation somebody asked for in a phone call; the timer's wording is not shown.
      return event.detail === ESCALATION_REASON_REQUESTED
        ? `${where}: ${who ?? "Someone"} asked on a phone call`
        : where;
    }
    case "declined": {
      return `${who ?? "Someone"} declined on a phone call`;
    }
    case "escalate_requested": {
      return `${who ?? "Someone"} asked for the next step on a phone call`;
    }
    case "skipped_level": {
      const step = `Step ${(event.level ?? 0) + 1}`;
      return event.detail === SKIP_REASON_UNREADABLE
        ? `${step} passed over for now: its schedule could not be read`
        : `${step} skipped: nobody is on call there`;
    }
    case "acknowledged": {
      // The backend stores the raw `via` as the event detail; word it exactly
      // like the list of on-call alerts and drop anything we do not recognize.
      const via = event.detail ? knownViaLabel({ via: event.detail }) : null;
      return `${who ?? "Someone"} acknowledged${via ? ` ${via}` : ""}`;
    }
    case "resolved": {
      return event.detail ?? "Resolved";
    }
    case "expired": {
      if (event.detail === EXPIRY_REASON_UNREACHED)
        return "Nobody could be alerted: the alert ended";
      return event.detail === ESCALATION_REASON_REQUESTED
        ? `${who ?? "Someone"} asked for the next step at the last one: the alert ended`
        : "Nobody answered after the last step: the alert ended";
    }
    case "responder_assigned": {
      return `${who ?? "Someone"} became the responder`;
    }
    case "notified": {
      return `${who ?? "Someone"} was notified`;
    }
    case "delivered": {
      return `Delivered${event.channel ? ` via ${event.channel}` : ""}${who ? ` to ${who}` : ""}`;
    }
    case "delivery_failed": {
      return `Delivery failed${event.channel ? ` via ${event.channel}` : ""}${who ? ` to ${who}` : ""}${event.detail ? `: ${event.detail}` : ""}`;
    }
    case "note": {
      return event.detail ?? "Note";
    }
    case "sync_failed": {
      return event.detail ?? "Could not send the alert to the other tool";
    }
  }
}

/** How sending an on-call alert to another tool is going, in words. */
export function describeSyncLink({ link }: { link: PageSyncLink }): string {
  switch (link.state) {
    case "synced": {
      return link.externalId ? `In sync (${link.externalId})` : "In sync";
    }
    case "pending": {
      return link.lastError
        ? `Waiting to retry: ${link.lastError}`
        : "Waiting to be delivered";
    }
    case "failed": {
      return `Gave up${link.lastError ? `: ${link.lastError}` : ""}`;
    }
  }
}

const rank = (type: string): number => (type === "escalated" ? 0 : 1);

const LEVEL_EVENTS = new Set(["notified", "delivered", "delivery_failed"]);

/**
 * Group the timeline for display: oldest first, with every notified / delivered
 * / failed event of one step and pass folded under one "Alerted step N"
 * entry (people, each with their channel results). Other events stand alone.
 */
export function groupTimeline({
  events,
}: {
  events: readonly PageTimelineEvent[];
}): TimelineEntry[] {
  // Oldest first. At the same instant the escalation that starts a level comes
  // before the people it notified, so the story reads in cause-then-effect order.
  const sorted = events.toSorted(
    (a, b) => a.at.getTime() - b.at.getTime() || rank(a.type) - rank(b.type),
  );
  const entries: TimelineEntry[] = [];
  const groups = new Map<string, Extract<TimelineEntry, { kind: "level" }>>();
  for (const event of sorted) {
    if (LEVEL_EVENTS.has(event.type) && event.level !== null) {
      const cycle = event.cycle ?? 0;
      const key = `level:${cycle}:${event.level}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          kind: "level",
          key,
          level: event.level,
          cycle,
          title: `Alerted step ${event.level + 1}${cycle > 0 ? `, repeat ${cycle}` : ""}`,
          at: event.at,
          people: [],
        };
        groups.set(key, group);
        entries.push(group);
      }
      const name = nameOf({ user: event.user }) ?? "Unknown person";
      let person = group.people.find((p) => p.name === name);
      if (!person) {
        person = { name, deliveries: [] };
        group.people.push(person);
      }
      if (event.type !== "notified") {
        person.deliveries.push({
          channel: event.channel ?? "Unknown channel",
          ok: event.type === "delivered",
          detail: event.detail,
        });
      }
      continue;
    }
    entries.push({
      kind: "event",
      key: event.id,
      event,
      text: describeEvent({ event }),
    });
  }
  // Channels in one stable order: failed deliveries first, then by name.
  for (const entry of entries) {
    if (entry.kind !== "level") continue;
    for (const person of entry.people) {
      person.deliveries.sort(
        (a, b) =>
          Number(a.ok) - Number(b.ok) || a.channel.localeCompare(b.channel),
      );
    }
  }
  return entries;
}

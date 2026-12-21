import type { StatusOrNeutral } from "@checkstack/common";
import {
  ESCALATION_REASON_REQUESTED,
  type Page,
  type PageAckVia,
  type PageStatus,
  type PageSyncLink,
  type PageTimelineEvent,
} from "@checkstack/oncall-common";

export type PageTone = "attention" | "ok" | "neutral" | "bad";

export interface StatusPresentation {
  label: string;
  /** The platform status glyph kind to draw it with. */
  glyph: StatusOrNeutral;
  tone: PageTone;
}

/** What a page status is called and how loudly it is shown. */
export function statusPresentation({
  status,
}: {
  status: PageStatus;
}): StatusPresentation {
  switch (status) {
    case "open": {
      return {
        label: "Needs acknowledgement",
        glyph: "down",
        tone: "attention",
      };
    }
    case "acknowledged": {
      return { label: "Acknowledged", glyph: "up", tone: "ok" };
    }
    case "resolved": {
      return { label: "Resolved", glyph: "neutral", tone: "neutral" };
    }
    case "expired": {
      return { label: "Expired, nobody answered", glyph: "down", tone: "bad" };
    }
  }
}

const VIA_LABELS: Record<PageAckVia, string> = {
  ui: "in Checkstack",
  notification: "from a notification",
  voice: "on a phone call",
  triage: "from Home",
  automation: "by an automation",
  external: "from the external incident tool",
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

/** "Acknowledged by Alice in Checkstack", or null when nobody did. */
export function acknowledgementLine({ page }: { page: Page }): string | null {
  if (!page.acknowledgedBy && !page.acknowledgedAt) return null;
  const who = nameOf({ user: page.acknowledgedBy }) ?? "someone";
  const via = viaLabel({ via: page.acknowledgedVia });
  return `Acknowledged by ${who}${via ? ` ${via}` : ""}`;
}

/** "Level 2" / "Level 1, repeat 2": where the escalation is. Levels are shown one based. */
export function positionLabel({
  page,
}: {
  page: Pick<Page, "currentLevel" | "cycle">;
}): string {
  const level = `Level ${page.currentLevel + 1}`;
  return page.cycle > 0 ? `${level}, repeat ${page.cycle}` : level;
}

/** "Escalates in 4 min" for an open page; null otherwise. */
export function escalationCountdown({
  page,
  now,
}: {
  page: Pick<Page, "status" | "nextEscalationAt">;
  now: Date;
}): string | null {
  if (page.status !== "open" || !page.nextEscalationAt) return null;
  const ms = page.nextEscalationAt.getTime() - now.getTime();
  if (ms <= 0) return "Escalating now";
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 60) return `Escalates in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `Escalates in ${hours} h${rest > 0 ? ` ${rest} min` : ""}`;
}

export type PagesView = "active" | "history";

export const PAGES_VIEW_OPTIONS: ReadonlyArray<{
  value: PagesView;
  label: string;
}> = [
  { value: "active", label: "Active" },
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

/** One line of plain words for an event that stands on its own. */
export function describeEvent({ event }: { event: PageTimelineEvent }): string {
  const who = nameOf({ user: event.user });
  switch (event.type) {
    case "opened": {
      return event.detail ?? "Page opened";
    }
    case "escalated": {
      if (event.level === null) return "Escalated";
      const where = `Escalated to level ${event.level + 1}${event.cycle ? `, repeat ${event.cycle}` : ""}`;
      // The backend marks an escalation somebody asked for in a phone call; the timer's wording is not shown.
      return event.detail === ESCALATION_REASON_REQUESTED
        ? `${where}: ${who ?? "Someone"} asked on a phone call`
        : where;
    }
    case "declined": {
      return `${who ?? "Someone"} declined on a phone call`;
    }
    case "escalate_requested": {
      return `${who ?? "Someone"} asked to escalate on a phone call`;
    }
    case "skipped_level": {
      return `Level ${(event.level ?? 0) + 1} skipped: nobody is on call there`;
    }
    case "acknowledged": {
      // The backend stores the raw `via` as the event detail; word it exactly
      // like the pages list and drop anything we do not recognise.
      const via = event.detail ? knownViaLabel({ via: event.detail }) : null;
      return `${who ?? "Someone"} acknowledged${via ? ` ${via}` : ""}`;
    }
    case "resolved": {
      return event.detail ?? "Page resolved";
    }
    case "expired": {
      return event.detail === ESCALATION_REASON_REQUESTED
        ? `${who ?? "Someone"} asked to escalate at the last level: the page expired`
        : "Nobody answered after the last level: the page expired";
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
      return event.detail ?? "Mirroring the page to an external system failed";
    }
  }
}

/** How a page's delivery to one external incident system is going, in words. */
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

const LEVEL_EVENTS = new Set(["notified", "delivered", "delivery_failed"]);

/**
 * Group the timeline for display: oldest first, with every notified / delivered
 * / failed event of one level and pass folded under one "Notified level N"
 * entry (people, each with their channel results). Other events stand alone.
 */
export function groupTimeline({
  events,
}: {
  events: readonly PageTimelineEvent[];
}): TimelineEntry[] {
  // Oldest first. At the same instant the escalation that starts a level comes
  // before the people it notified, so the story reads in cause-then-effect order.
  const rank = (type: string): number => (type === "escalated" ? 0 : 1);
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
          title: `Notified level ${event.level + 1}${cycle > 0 ? `, repeat ${cycle}` : ""}`,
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

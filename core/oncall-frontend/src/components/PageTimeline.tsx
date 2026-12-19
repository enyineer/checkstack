import React from "react";
import { AlertTriangle, Check } from "lucide-react";
import type { PageTimelineEvent } from "@checkstack/oncall-common";
import { formatRelativeTime } from "@checkstack/ui";
import { groupTimeline } from "../pages.logic";

const time = (at: Date): string =>
  new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(at);

const When: React.FC<{ at: Date }> = ({ at }) => (
  <time
    dateTime={at.toISOString()}
    title={formatRelativeTime(at)}
    className="shrink-0 text-xs tabular-nums text-muted-foreground"
  >
    {time(at)}
  </time>
);

/** The page timeline, oldest first, deliveries grouped under the level they belong to. */
export const PageTimeline: React.FC<{
  events: readonly PageTimelineEvent[];
}> = ({ events }) => {
  const entries = groupTimeline({ events });
  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>
    );
  }
  return (
    <ol className="space-y-3" data-testid="page-timeline">
      {entries.map((entry) =>
        entry.kind === "event" ? (
          <li
            key={entry.key}
            className="flex gap-3 text-sm"
            data-event={entry.event.type}
          >
            <When at={entry.event.at} />
            <span>{entry.text}</span>
          </li>
        ) : (
          <li
            key={entry.key}
            className="flex gap-3 text-sm"
            data-event="notified-level"
          >
            <When at={entry.at} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="font-medium">{entry.title}</div>
              <ul className="space-y-1 border-l border-border pl-3">
                {entry.people.map((person) => (
                  <li key={person.name}>
                    <span>{person.name}</span>
                    {person.deliveries.length === 0 ? (
                      <span className="text-muted-foreground">
                        {" "}
                        · waiting for delivery results
                      </span>
                    ) : (
                      <ul className="mt-0.5 space-y-0.5">
                        {person.deliveries.map((d, index) => (
                          <li
                            key={`${d.channel}-${index}`}
                            className="flex items-start gap-1.5 text-xs text-muted-foreground"
                          >
                            {d.ok ? (
                              <Check
                                className="mt-0.5 h-3 w-3 shrink-0"
                                aria-label="Delivered"
                              />
                            ) : (
                              <AlertTriangle
                                className="mt-0.5 h-3 w-3 shrink-0 text-status-down-text"
                                aria-label="Failed"
                              />
                            )}
                            <span>
                              {d.channel}
                              {d.ok
                                ? " delivered"
                                : ` failed${d.detail ? `: ${d.detail}` : ""}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ),
      )}
    </ol>
  );
};

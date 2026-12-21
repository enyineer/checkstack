import React from "react";
import { CheckCircle2 } from "lucide-react";
import { StatusPill } from "@checkstack/ui";
import {
  type StatusWidgetRendererProps,
  type IncidentsDto,
} from "@checkstack/status-page-common";
import {
  ActiveEventCard,
  MaybeLink,
  PastHeader,
  PastRow,
  Section,
  UpdatesTimeline,
} from "@checkstack/status-page-frontend/public-kit";
import {
  INCIDENT_DETAIL_KIND,
  INCIDENT_STATUS_PRESENTER,
  incidentStatusLabel,
  severityStatus,
} from "./public-status";

/**
 * The PUBLIC renderer of the status-page `incidents` widget this plugin owns.
 * PURE: it draws the resolver's already-allow-listed DTO and has no data
 * access. The host hands over `resolveMention` (mentions in update messages
 * link only to items the page publishes) and `buildDetailHref` (the incident
 * detail page, contributed below) as props.
 */

type RendererProps<TDto> = StatusWidgetRendererProps<TDto>;

export const IncidentsRenderer: React.FC<RendererProps<IncidentsDto>> = ({
  data,
  label,
  resolveMention,
  buildDetailHref: buildHref,
}) => {
  const active = data.incidents.filter((i) => i.status !== "resolved");
  const past = data.incidents.filter((i) => i.status === "resolved");
  const hrefFor = (id: string) =>
    buildHref ? buildHref({ kind: INCIDENT_DETAIL_KIND, id }) : undefined;
  return (
    <Section label={label ?? "Incidents"}>
      <div className="space-y-5">
        {active.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-status-ok" />
            No active incidents.
          </p>
        ) : (
          active.map((inc) => (
            <ActiveEventCard key={inc.id}>
              <div className="flex flex-wrap items-center gap-2">
                <MaybeLink
                  href={hrefFor(inc.id)}
                  className="font-semibold hover:text-link hover:underline"
                >
                  <h4 className="font-semibold">{inc.title}</h4>
                </MaybeLink>
                {/* Severity carries the hue; the lifecycle is neutral - one
                    coloured dimension per row (see `StatusPill`). */}
                <StatusPill
                  status={severityStatus(inc.severity)}
                  size="sm"
                  className="capitalize"
                >
                  {inc.severityLabel ?? inc.severity}
                </StatusPill>
                <StatusPill status="neutral" size="sm">
                  {incidentStatusLabel(inc.status)}
                </StatusPill>
              </div>
              {inc.systems.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Affected: {inc.systems.join(", ")}
                </p>
              )}
              <UpdatesTimeline
                updates={inc.updates}
                status={INCIDENT_STATUS_PRESENTER}
                fallbackStatus={severityStatus(inc.severity)}
                className="mt-3"
                {...(resolveMention ? { resolveMention } : {})}
              />
            </ActiveEventCard>
          ))
        )}
        {past.length > 0 && (
          <div className="space-y-1">
            <PastHeader>Recently resolved</PastHeader>
            {past.map((inc) => (
              <PastRow
                key={inc.id}
                title={inc.title}
                at={inc.resolvedAt}
                href={hrefFor(inc.id)}
              />
            ))}
          </div>
        )}
      </div>
    </Section>
  );
};

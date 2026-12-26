import React from "react";
import { CalendarCheck } from "lucide-react";
import {
  StatusBadge,
  EmptyHint,
} from "@checkstack/ui";
import {
  type StatusWidgetRendererProps,
  type MaintenanceDto,
} from "@checkstack/status-page-common";
import {
  ActiveEventCard,
  AffectedSystems,
  EventHeading,
  PastHeader,
  PastRow,
  Section,
  UpdatesTimeline,
  formatAtRange,
} from "@checkstack/status-page-frontend/public-kit";
import {
  MAINTENANCE_DETAIL_KIND,
  MAINTENANCE_STATUS_PRESENTER,
  maintenanceStatusKind,
  maintenanceStatusLabel,
} from "./public-status";

/**
 * The PUBLIC renderer of the status-page `maintenance` widget this plugin owns.
 * PURE: it draws the resolver's already-allow-listed DTO and has no data
 * access. The host hands over `resolveMention` and `buildDetailHref` as props.
 */

type RendererProps<TDto> = StatusWidgetRendererProps<TDto>;

export const MaintenanceRenderer: React.FC<RendererProps<MaintenanceDto>> = ({
  data,
  label,
  resolveMention,
  buildDetailHref: buildHref,
}) => {
  const active = data.maintenances.filter((m) => m.status !== "completed");
  const past = data.maintenances.filter((m) => m.status === "completed");
  const hrefFor = (id: string) =>
    buildHref ? buildHref({ kind: MAINTENANCE_DETAIL_KIND, id }) : undefined;
  return (
    <Section label={label ?? "Scheduled maintenance"}>
      <div className="space-y-4">
        {active.length === 0 ? (
          <EmptyHint icon={<CalendarCheck />}>No scheduled maintenance.</EmptyHint>
        ) : (
          active.map((m) => (
            <ActiveEventCard key={m.id}>
              <EventHeading
                title={m.title}
                href={hrefFor(m.id)}
                badges={
                  // Maintenance carries no severity, so its LIFECYCLE gets the
                  // hue - one colored dimension per row (see `StatusBadge`).
                  <StatusBadge
                    status={maintenanceStatusKind(m.status)}
                    size="sm"
                    label={maintenanceStatusLabel(m.status)}
                  />
                }
              />
              <p className="text-sm tabular-nums text-muted-foreground">
                {formatAtRange({ from: m.startAt, to: m.endAt })}
              </p>
              <AffectedSystems systems={m.systems} />
              <UpdatesTimeline
                updates={m.updates}
                status={MAINTENANCE_STATUS_PRESENTER}
                fallbackStatus={maintenanceStatusKind(m.status)}
                className="!mt-4"
                {...(resolveMention ? { resolveMention } : {})}
              />
            </ActiveEventCard>
          ))
        )}
        {past.length > 0 && (
          <div className="space-y-1">
            <PastHeader>Past maintenance</PastHeader>
            {past.map((m) => (
              <PastRow
                key={m.id}
                title={m.title}
                at={m.endAt}
                href={hrefFor(m.id)}
              />
            ))}
          </div>
        )}
      </div>
    </Section>
  );
};

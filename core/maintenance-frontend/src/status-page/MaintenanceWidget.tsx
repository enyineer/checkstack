import React from "react";
import { CalendarCheck, Wrench } from "lucide-react";
import {
  StatusPill,
  statusKindStyles,
  Subheading,
} from "@checkstack/ui";
import {
  type StatusWidgetRendererProps,
  type MaintenanceDto,
} from "@checkstack/status-page-common";
import {
  ActiveEventCard,
  MaybeLink,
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
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarCheck className="size-4 text-muted-foreground" />
            No scheduled maintenance.
          </p>
        ) : (
          active.map((m) => (
            <ActiveEventCard key={m.id}>
              <div className="flex flex-wrap items-center gap-2">
                <Wrench
                  className={`size-4 ${statusKindStyles[maintenanceStatusKind(m.status)].text}`}
                />
                <MaybeLink
                  href={hrefFor(m.id)}
                  className="font-semibold hover:text-link hover:underline"
                >
                  <Subheading level={4}>{m.title}</Subheading>
                </MaybeLink>
                {/* Maintenance carries no severity, so its LIFECYCLE gets the
                    hue - one coloured dimension per row (see `StatusPill`). */}
                <StatusPill status={maintenanceStatusKind(m.status)} size="sm">
                  {maintenanceStatusLabel(m.status)}
                </StatusPill>
              </div>
              <p className="mt-1.5 text-xs tabular-nums text-muted-foreground">
                {formatAtRange({ from: m.startAt, to: m.endAt })}
              </p>
              {m.systems.length > 0 && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Affecting: {m.systems.join(", ")}
                </p>
              )}
              <UpdatesTimeline
                updates={m.updates}
                status={MAINTENANCE_STATUS_PRESENTER}
                fallbackStatus={maintenanceStatusKind(m.status)}
                className="mt-3"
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

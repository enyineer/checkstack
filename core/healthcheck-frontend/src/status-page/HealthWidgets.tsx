import React, { useMemo } from "react";
import { Button, formatPercent, Panel, StatusGlyph, statusKindStyles } from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import {
  publicStatusToKind,
  type StatusWidgetRendererProps,
  type BannerDto,
  type SystemHealthDto,
  type GroupStatusDto,
  type UptimeDto,
  type PublicStatus,
} from "@checkstack/status-page-common";
import { Section, shortDate } from "@checkstack/status-page-frontend/public-kit";
import { STATUS, PublicStatusPill } from "./public-status";

/**
 * The PUBLIC renderers of the health widgets this plugin owns (banner, system
 * health, group status, uptime). PURE: each draws the resolver's
 * already-allow-listed DTO and has no data access.
 */

type RendererProps<TDto> = StatusWidgetRendererProps<TDto>;

/** The hero status banner: glyph plus word on a plain bordered surface. */
export const BannerRenderer: React.FC<RendererProps<BannerDto>> = ({ data }) => {
  const kind = publicStatusToKind({ status: data.status });
  return (
    <Panel padding="none" className="flex items-center gap-4 px-6 py-5">
      <StatusGlyph status={kind} size={16} />
      <span
        className={`text-lg font-semibold sm:text-xl ${statusKindStyles[kind].text}`}
      >
        {data.title}
      </span>
    </Panel>
  );
};

const StatusRow: React.FC<{
  label: string;
  status: PublicStatus;
  uptimePct?: number;
}> = ({ label, status, uptimePct }) => {
  return (
    <div className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-3 transition-colors hover:bg-surface-inset">
      <div className="flex min-w-0 items-center gap-2.5">
        <StatusGlyph status={publicStatusToKind({ status })} size={10} />
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {label}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        {uptimePct !== undefined && (
          <div className="text-right leading-tight">
            <div className="text-sm font-semibold tabular-nums text-foreground">
              {formatPercent(uptimePct, {
                alreadyPercent: true,
                fractionDigits: 2,
              })}
            </div>
            <div className="text-[11px] text-muted-foreground">uptime</div>
          </div>
        )}
        <PublicStatusPill status={status} />
      </div>
    </div>
  );
};

export const SystemHealthRenderer: React.FC<RendererProps<SystemHealthDto>> = ({ data, label }) => {
  return (
    <Section label={label}>
      <div className="divide-y divide-border/60">
        {data.systems.map((s, i) => (
          <StatusRow key={i} label={s.label} status={s.status} uptimePct={s.uptimePct} />
        ))}
      </div>
    </Section>
  );
};

export const GroupStatusRenderer: React.FC<RendererProps<GroupStatusDto>> = ({ data, label }) => {
  // A member is "an issue" (and forces the group open) when it is not
  // operational - a degraded/outage status OR an active maintenance.
  const anyDegraded = useMemo(
    () => data.systems.some((s) => s.status !== "operational"),
    [data],
  );
  // Collapse only while every member is operational; otherwise stay open. The
  // user can always expand manually via the toggle (accessibility).
  const startCollapsed = data.collapseWhenHealthy && !anyDegraded;
  const [expanded, setExpanded] = React.useState(!startCollapsed);
  const collapsible = data.collapseWhenHealthy && !anyDegraded;
  const showMembers = expanded || !collapsible;
  return (
    <Section
      label={label ?? data.label}
      action={
        <div className="flex items-center gap-2">
          {collapsible && (
            <Button
              variant="ghost"
              size="inline"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="text-[11px] text-muted-foreground hover:text-foreground"
            >
              {expanded ? "Hide" : "Show"} systems
            </Button>
          )}
          <PublicStatusPill status={data.status} />
        </div>
      }
    >
      {showMembers ? (
        <div className="divide-y divide-border/60">
          {data.systems.map((s, i) => (
            <StatusRow key={i} label={s.label} status={s.status} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          All {countLabel({ count: data.systems.length, singular: "system" })} operational.
        </p>
      )}
    </Section>
  );
};

export const UptimeRenderer: React.FC<RendererProps<UptimeDto>> = ({ data, label }) => {
  const { bars } = data;
  // No buckets => no run history in the window. Show "no data" rather than a
  // misleading "0.00%" (a healthy system with no history is not 0% uptime).
  const hasData = bars.length > 0;
  const windowLabel =
    hasData && bars.length > 0
      ? `${shortDate(bars[0].date)} - ${shortDate(bars.at(-1)?.date ?? bars[0].date)}`
      : "";
  return (
    <Section label={label ?? data.label}>
      {hasData ? (
        <>
          {/* Hero readout: the single most important figure leads the card. */}
          <div className="mb-4">
            <div className="text-3xl font-bold tabular-nums text-foreground">
              {formatPercent(data.uptimePct, {
                alreadyPercent: true,
                fractionDigits: 2,
              })}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              uptime over {windowLabel}
            </div>
          </div>
          {/* Bars sit on a faint inset track so they read as inset segments. */}
          <div className="rounded-md bg-surface-inset p-1">
            <div className="flex h-10 items-stretch gap-[3px]">
              {bars.map((bar, i) => (
                <div
                  key={i}
                  role="img"
                  aria-label={`${shortDate(bar.date)}: ${formatPercent(bar.uptimePct, { alreadyPercent: true, fractionDigits: 1 })} uptime`}
                  title={`${shortDate(bar.date)}: ${formatPercent(bar.uptimePct, { alreadyPercent: true, fractionDigits: 1 })}`}
                  className={`flex-1 rounded-[3px] transition-opacity hover:opacity-70 ${STATUS[bar.status].solid}`}
                />
              ))}
            </div>
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-muted-foreground">
            <span>{shortDate(bars[0].date)}</span>
            <span>{shortDate(bars.at(-1)?.date ?? bars[0].date)}</span>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          No uptime data for this period yet.
        </p>
      )}
    </Section>
  );
};


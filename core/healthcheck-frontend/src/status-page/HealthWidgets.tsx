import React from "react";
import { Button, EmptyHint, formatPercent, Panel, StatTile } from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import type {
  StatusWidgetRendererProps,
  BannerDto,
  SystemHealthDto,
  GroupStatusDto,
  UptimeDto,
  PublicStatus,
} from "@checkstack/status-page-common";
import {
  PUBLIC_STATUS_WORD,
  PublicStatusGlyph,
  PublicStatusPill,
  Section,
  publicStatusStyle,
  utcDay,
} from "@checkstack/status-page-frontend/public-kit";

/**
 * The PUBLIC renderers of the health widgets this plugin owns (banner, system
 * health, group status, uptime). PURE: each draws the resolver's
 * already-allow-listed DTO and has no data access.
 */

type RendererProps<TDto> = StatusWidgetRendererProps<TDto>;

/** The hero status banner: glyph plus word on a plain bordered surface. */
export const BannerRenderer: React.FC<RendererProps<BannerDto>> = ({ data }) => (
  <Panel padding="none" className="flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-6 sm:py-5">
    <PublicStatusGlyph status={data.status} size={16} />
    <span
      className={`min-w-0 text-lg font-semibold [overflow-wrap:anywhere] sm:text-xl ${publicStatusStyle({ status: data.status }).text}`}
    >
      {data.title}
    </span>
  </Panel>
);

const percent = (value: number) =>
  formatPercent(value, { alreadyPercent: true, fractionDigits: 2 });

/**
 * One system. Side by side where the block is wide enough, with fixed columns so
 * numbers and words line up from row to row; else the name has its own line. It
 * follows the BLOCK, not the window: the builder draws it in a narrow preview.
 * The status is said once, in the pill.
 */
const StatusRow: React.FC<{
  label: string;
  status: PublicStatus;
  uptimePct?: number;
  /** Another row of the list has an uptime, so the column stays reserved. */
  uptimeColumn?: boolean;
}> = ({ label, status, uptimePct, uptimeColumn = false }) => (
  <li className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0 @lg:flex-nowrap">
    <span className="min-w-0 grow basis-full text-sm font-medium text-foreground [overflow-wrap:anywhere] @lg:basis-0">
      {label}
    </span>
    {uptimeColumn && (
      <span className="order-last text-sm tabular-nums text-muted-foreground @lg:order-none @lg:w-32 @lg:shrink-0 @lg:text-right">
        {uptimePct !== undefined && `${percent(uptimePct)} uptime`}
      </span>
    )}
    <span className="shrink-0 @lg:w-48">
      <PublicStatusPill status={status} />
    </span>
  </li>
);

const NoSystems: React.FC = () => <EmptyHint>There is nothing to show here yet.</EmptyHint>;

export const SystemHealthRenderer: React.FC<RendererProps<SystemHealthDto>> = ({ data, label }) => {
  const hasUptime = data.systems.some((system) => system.uptimePct !== undefined);
  return (
    <Section label={label}>
      {data.systems.length === 0 ? (
        <NoSystems />
      ) : (
        <ul className="divide-y divide-border">
          {data.systems.map((s, i) => (
            <StatusRow
              key={i}
              label={s.label}
              status={s.status}
              uptimePct={s.uptimePct}
              uptimeColumn={hasUptime}
            />
          ))}
        </ul>
      )}
      {hasUptime && data.uptimeDays !== undefined && (
        <p className="mt-4 text-xs text-muted-foreground">
          Uptime in the last {countLabel({ count: data.uptimeDays, singular: "day" })}.
        </p>
      )}
    </Section>
  );
};

export const GroupStatusRenderer: React.FC<RendererProps<GroupStatusDto>> = ({ data, label }) => {
  const [expanded, setExpanded] = React.useState(false);
  // Collapse only while every member is operational; anything else (also a
  // maintenance) keeps the group open.
  const collapsible =
    data.collapseWhenHealthy &&
    data.systems.length > 0 &&
    data.systems.every((s) => s.status === "operational");
  return (
    <Section label={label ?? data.label} action={<PublicStatusPill status={data.status} />}>
      {data.systems.length === 0 && <NoSystems />}
      {collapsible && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="text-sm text-muted-foreground">
            {data.systems.length === 1
              ? "The system is operational."
              : `All ${countLabel({ count: data.systems.length, singular: "system" })} are operational.`}
          </p>
          <Button
            variant="link"
            size="inline"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
          >
            {expanded ? "Hide" : "Show"} systems
          </Button>
        </div>
      )}
      {data.systems.length > 0 && (!collapsible || expanded) && (
        <ul className={`divide-y divide-border ${collapsible ? "mt-4 border-t border-border pt-3" : ""}`}>
          {data.systems.map((s, i) => (
            <StatusRow key={i} label={s.label} status={s.status} />
          ))}
        </ul>
      )}
    </Section>
  );
};

export const UptimeRenderer: React.FC<RendererProps<UptimeDto>> = ({ data, label }) => {
  const { bars } = data;
  const [first] = bars;
  const last = bars.at(-1);
  return (
    <Section
      label={label ?? data.label}
      action={data.currentStatus && <PublicStatusPill status={data.currentStatus} />}
    >
      {/* No bars => nothing was measured in this time. Say so: a system without
          a history does not have 0 % uptime. */}
      {first && last ? (
        <>
          <div className="mb-4">
            <StatTile
              variant="plain"
              label={
                bars.length === 1
                  ? `Uptime on ${utcDay(first.date)}`
                  : `Uptime from ${utcDay(first.date)} to ${utcDay(last.date)}`
              }
              value={percent(data.uptimePct)}
            />
          </div>
          {/* Bars sit on a faint inset track so they read as inset segments. */}
          <div className="rounded-md bg-surface-inset p-1">
            <div className="flex h-10 items-stretch gap-px sm:gap-[3px]">
              {bars.map((bar, i) => {
                const text = `${utcDay(bar.date)}: ${percent(bar.uptimePct)} uptime, ${PUBLIC_STATUS_WORD[bar.status].toLowerCase()}`;
                return (
                  <div
                    key={i}
                    role="img"
                    aria-label={text}
                    title={text}
                    className={`min-w-0 flex-1 rounded-[3px] ${publicStatusStyle({ status: bar.status }).fill}`}
                  />
                );
              })}
            </div>
          </div>
          <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
            <span>{utcDay(first.date)}</span>
            {bars.length > 1 && <span>{utcDay(last.date)}</span>}
          </div>
        </>
      ) : (
        <EmptyHint>There is no uptime to show for this time yet.</EmptyHint>
      )}
    </Section>
  );
};

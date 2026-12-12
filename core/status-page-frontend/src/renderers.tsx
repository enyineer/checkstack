import React, { useMemo } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Wrench,
  HelpCircle,
  CalendarCheck,
} from "lucide-react";
import {
  MarkdownBlock,
  formatPercent,
  StatusPill,
  StatusGlyph,
  statusKindStyles,
  type MentionResolver,
  getDisplayIntlZone,
} from "@checkstack/ui";
import type { StatusOrNeutral } from "@checkstack/common";
import { countLabel } from "@checkstack/common";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  BUILTIN_WIDGET_IDS,
  StatusWidgetRendererSlot,
  statusWidgetRenderer,
  BannerDtoSchema,
  SystemHealthDtoSchema,
  GroupStatusDtoSchema,
  UptimeDtoSchema,
  IncidentsDtoSchema,
  MaintenanceDtoSchema,
  TextDtoSchema,
  HeadingDtoSchema,
  LinksDtoSchema,
  ImageDtoSchema,
  type StatusWidgetRendererProps,
  type BannerDto,
  type SystemHealthDto,
  type GroupStatusDto,
  type UptimeDto,
  type IncidentsDto,
  type MaintenanceDto,
  type TextDto,
  type HeadingDto,
  type LinksDto,
  type ImageDto,
  type PublicStatus,
  type ResolvedBlock,
  publicStatusToKind,
} from "@checkstack/status-page-common";
import {
  mergeWidgetRenderers,
  type WidgetRenderer,
  type WidgetRendererMap,
} from "./renderer-map";
import { severityStatus } from "./utils/severityStatus";
import {
  maintenanceStatusLabel,
  maintenanceStatusKind,
} from "./utils/maintenanceStatusKind";
import { formatAt } from "./utils/formatAt";
import {
  UpdatesTimeline,
  INCIDENT_STATUS_PRESENTER,
  MAINTENANCE_STATUS_PRESENTER,
  type PublicUpdate,
  type StatusChangePresenter,
} from "./components/UpdatesTimeline";

export {
  mergeWidgetRenderers,
  type WidgetRenderer,
  type WidgetRendererMap,
} from "./renderer-map";

/**
 * PURE public widget renderers. The single security rule for this layer: a
 * renderer receives the resolver's already-allow-listed `data` as props and has
 * NO data-fetching ability (no RPC client, no fetch). Both the admin preview and
 * the public page render through this registry.
 */

export interface StatusMeta {
  label: string;
  /** Solid color for dots / uptime bars. */
  solid: string;
  /** Soft pill background + text. */
  soft: string;
  /** Hero banner background + border. */
  hero: string;
  Icon: React.ComponentType<{ className?: string }>;
}

/**
 * Shared status visual tokens (color + icon) keyed by the public status enum.
 * Exported so the page-wide overall-status banner in {@link PublicStatusPage}
 * reuses the exact same semantic tokens as the per-widget renderers.
 */
export const STATUS: Record<PublicStatus, StatusMeta> = {
  operational: {
    label: "Operational",
    solid: "bg-status-ok",
    soft: "bg-status-ok/10 text-status-ok",
    hero: "bg-status-ok/10 text-status-ok ring-status-ok/20",
    Icon: CheckCircle2,
  },
  degraded: {
    label: "Degraded",
    solid: "bg-status-warn",
    soft: "bg-status-warn/10 text-status-warn",
    hero: "bg-status-warn/10 text-status-warn ring-status-warn/20",
    Icon: AlertTriangle,
  },
  partial_outage: {
    label: "Partial outage",
    solid: "bg-status-warn",
    soft: "bg-status-warn/10 text-status-warn",
    hero: "bg-status-warn/10 text-status-warn ring-status-warn/20",
    Icon: AlertTriangle,
  },
  major_outage: {
    label: "Major outage",
    solid: "bg-status-down",
    soft: "bg-status-down/10 text-status-down-text",
    hero: "bg-status-down/10 text-status-down-text ring-status-down/20",
    Icon: AlertOctagon,
  },
  maintenance: {
    label: "Maintenance",
    // Blue `info`, not grey: a system under planned maintenance is neither
    // broken nor in an unknown state - it is a deliberate, announced window.
    // Grey read as "we have no idea", which is the opposite of the message.
    solid: "bg-status-info",
    soft: "bg-status-info/10 text-status-info",
    hero: "bg-status-info/10 text-status-info ring-status-info/20",
    Icon: Wrench,
  },
  unknown: {
    label: "Unknown",
    solid: "bg-status-unknown",
    soft: "bg-status-unknown/10 text-status-unknown",
    hero: "bg-status-unknown/10 text-status-unknown ring-status-unknown/20",
    Icon: HelpCircle,
  },
};

/**
 * The PUBLIC overall-status pill (operational / degraded / outage). Distinct
 * from the shared `StatusPill`: it is keyed by the public status enum and draws
 * from that enum's own visual tokens, not from the internal status table.
 */
const PublicStatusPill: React.FC<{ status: PublicStatus }> = ({ status }) => {
  const kind = publicStatusToKind({ status });
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusKindStyles[kind].text}`}
    >
      <StatusGlyph status={kind} size={10} />
      {STATUS[status].label}
    </span>
  );
};

type RendererProps<TDto> = StatusWidgetRendererProps<TDto>;

/**
 * Builds a public detail-page href for an incident / maintenance item, or null
 * when detail linking is not available (e.g. the builder preview). Provided by
 * {@link PublicStatusPageView}; consumed by the event-feed renderers. Uses plain
 * `<a href>` full navigation (NOT a react-router `Link`) so the routerless
 * custom-domain public bundle never crashes.
 */
export type BuildDetailHref = (args: {
  kind: "incident" | "maintenance";
  id: string;
}) => string;

export const StatusDetailLinkContext =
  React.createContext<BuildDetailHref | null>(null);

/**
 * Resolves `#` mentions inside authored markdown on a public page. Provided by
 * {@link PublicStatusPageView}; consumed wherever a widget renders an update
 * message. Null (the default) means "resolve nothing", so mentions render as
 * plain text - the safe default for any surface that has not opted in, such as
 * the builder preview.
 */
export const StatusMentionContext =
  React.createContext<MentionResolver | null>(null);

/** Wrap children in a plain link when an href is available, else render as-is. */
const MaybeLink: React.FC<{
  href?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ href, className, children }) =>
  href ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <>{children}</>
  );

/**
 * The optional per-block heading ("Block heading" in the builder) for content
 * widgets that are not wrapped in a {@link Section} (which renders the label
 * itself). Matches the Section title styling so headings look consistent down
 * the page.
 */
const BlockLabel: React.FC<{ label?: string }> = ({ label }) =>
  label ? (
    <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
      {label}
    </h3>
  ) : null;

/** A titled card section — the building block for most widgets. */
const Section: React.FC<{
  label?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ label, action, children }) => (
  <section className="overflow-hidden rounded-lg border border-border bg-surface">
    {(label || action) && (
      <div className="flex items-center justify-between gap-3 border-b border-border bg-surface px-5 py-3">
        <h3 className="text-sm font-semibold text-muted-foreground">
          {label}
        </h3>
        {action}
      </div>
    )}
    <div className="p-5">{children}</div>
  </section>
);

/** The hero status banner: glyph plus word on a plain bordered surface. */
const BannerRenderer: React.FC<RendererProps<BannerDto>> = ({ data }) => {
  const kind = publicStatusToKind({ status: data.status });
  return (
    <div className="flex items-center gap-4 rounded-lg border border-border bg-surface px-6 py-5">
      <StatusGlyph status={kind} size={16} />
      <span
        className={`text-lg font-semibold sm:text-xl ${statusKindStyles[kind].text}`}
      >
        {data.title}
      </span>
    </div>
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

const SystemHealthRenderer: React.FC<RendererProps<SystemHealthDto>> = ({ data, label }) => {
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

const GroupStatusRenderer: React.FC<RendererProps<GroupStatusDto>> = ({ data, label }) => {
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
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              {expanded ? "Hide" : "Show"} systems
            </button>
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

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: getDisplayIntlZone(),
  });

const UptimeRenderer: React.FC<RendererProps<UptimeDto>> = ({ data, label }) => {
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

/**
 * Card for an ACTIVE incident / maintenance item: a flat opaque surface. The
 * status pill inside (glyph + word) carries the severity or lifecycle; there
 * is no coloured stripe.
 */
const ActiveEventCard: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => (
  <article className="relative overflow-hidden rounded-lg border border-border/70 bg-card p-[var(--d-pad)]">
    {children}
  </article>
);

/**
 * The event history, shared with the public detail pages. The widget takes the
 * resolver from {@link StatusMentionContext}; the detail pages pass their own.
 */
const WidgetUpdatesTimeline: React.FC<{
  updates: PublicUpdate[];
  status: StatusChangePresenter;
  fallbackStatus: StatusOrNeutral;
}> = ({ updates, status, fallbackStatus }) => {
  const resolveMention = React.useContext(StatusMentionContext);
  return (
    <UpdatesTimeline
      updates={updates}
      status={status}
      fallbackStatus={fallbackStatus}
      className="mt-3"
      {...(resolveMention ? { resolveMention } : {})}
    />
  );
};

/** Section divider label for the "recently resolved / past" subsection. */
const PastHeader: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="border-t border-border pt-4 text-sm font-semibold text-muted-foreground">
    {children}
  </p>
);

/** A compact past (resolved/completed) row: check + title + when. */
const PastRow: React.FC<{ title: string; at?: string; href?: string }> = ({
  title,
  at,
  href,
}) => (
  <div className="flex items-center justify-between gap-2 py-1.5 text-sm">
    <span className="flex min-w-0 items-center gap-2">
      <CheckCircle2 className="size-4 shrink-0 text-status-ok" />
      <MaybeLink
        href={href}
        className="truncate text-muted-foreground hover:text-link hover:underline"
      >
        <span className="truncate text-muted-foreground">{title}</span>
      </MaybeLink>
    </span>
    {at && (
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
        {shortDate(at)}
      </span>
    )}
  </div>
);

const IncidentsRenderer: React.FC<RendererProps<IncidentsDto>> = ({ data, label }) => {
  const buildHref = React.useContext(StatusDetailLinkContext);
  const active = data.incidents.filter((i) => i.status !== "resolved");
  const past = data.incidents.filter((i) => i.status === "resolved");
  const hrefFor = (id: string) =>
    buildHref ? buildHref({ kind: "incident", id }) : undefined;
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
                <StatusPill status="neutral" size="sm" className="capitalize">
                  {inc.status}
                </StatusPill>
              </div>
              {inc.systems.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Affected: {inc.systems.join(", ")}
                </p>
              )}
              <WidgetUpdatesTimeline
                updates={inc.updates}
                status={INCIDENT_STATUS_PRESENTER}
                fallbackStatus={severityStatus(inc.severity)}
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

const MaintenanceRenderer: React.FC<RendererProps<MaintenanceDto>> = ({ data, label }) => {
  const buildHref = React.useContext(StatusDetailLinkContext);
  const active = data.maintenances.filter((m) => m.status !== "completed");
  const past = data.maintenances.filter((m) => m.status === "completed");
  const hrefFor = (id: string) =>
    buildHref ? buildHref({ kind: "maintenance", id }) : undefined;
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
                  <h4 className="font-semibold">{m.title}</h4>
                </MaybeLink>
                {/* Maintenance carries no severity, so its LIFECYCLE gets the
                    hue - one coloured dimension per row (see `StatusPill`). */}
                <StatusPill status={maintenanceStatusKind(m.status)} size="sm">
                  {maintenanceStatusLabel(m.status)}
                </StatusPill>
              </div>
              <p className="mt-1.5 text-xs tabular-nums text-muted-foreground">
                {formatAt(m.startAt)} – {formatAt(m.endAt)}
              </p>
              {m.systems.length > 0 && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Affecting: {m.systems.join(", ")}
                </p>
              )}
              <WidgetUpdatesTimeline
                updates={m.updates}
                status={MAINTENANCE_STATUS_PRESENTER}
                fallbackStatus={maintenanceStatusKind(m.status)}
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

const TextRenderer: React.FC<RendererProps<TextDto>> = ({ data, label }) => {
  // A Text block is operator-authored markdown, so it can carry `#` mentions
  // just like an update can - and they resolve under the same page-scoped rule.
  const resolveMention = React.useContext(StatusMentionContext);
  if (!data.markdown.trim()) return null;
  return (
    <div>
      <BlockLabel label={label} />
      <div className="text-sm leading-relaxed text-muted-foreground">
        <MarkdownBlock {...(resolveMention ? { resolveMention } : {})}>
          {data.markdown}
        </MarkdownBlock>
      </div>
    </div>
  );
};

const HeadingRenderer: React.FC<RendererProps<HeadingDto>> = ({ data, label }) => {
  if (!data.text) return null;
  const size =
    data.level === 1
      ? "text-2xl"
      : data.level === 2
        ? "text-xl"
        : "text-lg";
  return (
    <div>
      <BlockLabel label={label} />
      <h2 className={`pt-2 font-semibold tracking-tight ${size}`}>
        {data.text}
      </h2>
    </div>
  );
};

const LinksRenderer: React.FC<RendererProps<LinksDto>> = ({ data, label }) => {
  if (data.links.length === 0) return null;
  return (
    <div>
      <BlockLabel label={label} />
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {data.links.map((l, i) => (
          <a
            key={i}
            href={l.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-link hover:underline"
          >
            {l.label}
          </a>
        ))}
      </div>
    </div>
  );
};

const ImageRenderer: React.FC<RendererProps<ImageDto>> = ({ data, label }) => {
  return (
    <div>
      <BlockLabel label={label} />
      <img
        src={data.url}
        alt={data.alt ?? ""}
        style={
          data.maxHeight ? { maxHeight: data.maxHeight } : undefined
        }
        className="object-contain"
      />
    </div>
  );
};

const DividerRenderer: React.FC<RendererProps<unknown>> = () => (
  <hr className="border-border" />
);

/** The renderers status-page ships itself, keyed by widget-type id. */
export const BUILTIN_WIDGET_RENDERERS: Record<string, WidgetRenderer> = {
  [BUILTIN_WIDGET_IDS.banner]: statusWidgetRenderer({
    dtoSchema: BannerDtoSchema,
    component: BannerRenderer,
  }),
  [BUILTIN_WIDGET_IDS.systemHealth]: statusWidgetRenderer({
    dtoSchema: SystemHealthDtoSchema,
    component: SystemHealthRenderer,
  }),
  [BUILTIN_WIDGET_IDS.groupStatus]: statusWidgetRenderer({
    dtoSchema: GroupStatusDtoSchema,
    component: GroupStatusRenderer,
  }),
  [BUILTIN_WIDGET_IDS.uptime]: statusWidgetRenderer({
    dtoSchema: UptimeDtoSchema,
    component: UptimeRenderer,
  }),
  [BUILTIN_WIDGET_IDS.incidents]: statusWidgetRenderer({
    dtoSchema: IncidentsDtoSchema,
    component: IncidentsRenderer,
  }),
  [BUILTIN_WIDGET_IDS.maintenance]: statusWidgetRenderer({
    dtoSchema: MaintenanceDtoSchema,
    component: MaintenanceRenderer,
  }),
  [BUILTIN_WIDGET_IDS.text]: statusWidgetRenderer({
    dtoSchema: TextDtoSchema,
    component: TextRenderer,
  }),
  [BUILTIN_WIDGET_IDS.heading]: statusWidgetRenderer({
    dtoSchema: HeadingDtoSchema,
    component: HeadingRenderer,
  }),
  [BUILTIN_WIDGET_IDS.links]: statusWidgetRenderer({
    dtoSchema: LinksDtoSchema,
    component: LinksRenderer,
  }),
  [BUILTIN_WIDGET_IDS.image]: statusWidgetRenderer({
    dtoSchema: ImageDtoSchema,
    component: ImageRenderer,
  }),
  [BUILTIN_WIDGET_IDS.divider]: DividerRenderer,
};

/**
 * Resolve the full renderer map: built-ins plus any renderers contributed by
 * plugins via `StatusWidgetRendererSlot`. Reactive — re-resolves when plugins
 * register/unregister. In the minimal custom-domain public bundle no plugins are
 * loaded, so this is just the built-ins.
 */
export function useStatusWidgetRenderers(): WidgetRendererMap {
  const extensions = useSlotExtensions(StatusWidgetRendererSlot);
  return useMemo(
    () =>
      mergeWidgetRenderers(
        BUILTIN_WIDGET_RENDERERS,
        extensions.flatMap((ext) =>
          ext.component
            ? [{ widgetTypeId: ext.metadata.widgetTypeId, component: ext.component }]
            : [],
        ),
      ),
    [extensions],
  );
}

/** Render one resolved block via a resolved renderer map (skips unknown / null data). */
export const BlockRenderer: React.FC<{
  block: ResolvedBlock;
  renderers: WidgetRendererMap;
}> = ({ block, renderers }) => {
  const Renderer = renderers.get(block.type);
  if (!Renderer || block.data === null || block.data === undefined) return null;
  return <Renderer data={block.data} label={block.label} />;
};

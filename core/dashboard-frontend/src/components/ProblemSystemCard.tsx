import React from "react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import { resolveRoute, type AccessRule } from "@checkstack/common";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import {
  catalogRoutes,
  signalStatusKind,
  type System,
  type SystemSignal,
} from "@checkstack/catalog-common";
import {
  Card,
  CardContent,
  DynamicIcon,
  StatusBadge,
  cn,
  statusKindStyles,
} from "@checkstack/ui";
import { ChevronRight } from "lucide-react";
import type { ProblemSystem } from "../logic/systemSignals";
import {
  resolveProblemToneStyle,
  signalCountCaption,
} from "./problemToneStyles";

/** The icon + label + detail (+ hover chevron when `interactive`) of a signal. */
const SignalInner: React.FC<{
  signal: SystemSignal;
  isLowPower: boolean;
  interactive: boolean;
}> = ({ signal, isLowPower, interactive }) => (
  <>
    <span
      className={cn(
        // Neutral inset well; the icon takes the signal's status text colour
        // (the card's StatusBadge carries the worst status as glyph + word).
        "flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-inset",
        statusKindStyles[signalStatusKind({ signal })].text,
      )}
    >
      <DynamicIcon name={signal.iconName} className="h-3.5 w-3.5" />
    </span>
    <span className="shrink-0 text-sm font-medium text-foreground">
      {signal.label}
    </span>
    {signal.detail && (
      <span className="min-w-0 truncate text-xs text-muted-foreground">
        {signal.detail}
      </span>
    )}
    {interactive && (
      <ChevronRight
        className={cn(
          "ml-auto h-4 w-4 shrink-0 text-muted-foreground/70 opacity-0 group-hover/row:opacity-100",
          !isLowPower && "transition-opacity",
        )}
        aria-hidden="true"
      />
    )}
  </>
);

/** Plain, non-clickable row (no href, or the user can't access the target). */
const SignalTextRow: React.FC<{ signal: SystemSignal; isLowPower: boolean }> = ({
  signal,
  isLowPower,
}) => (
  // Same horizontal box as SignalLinkRow (`-mx-2 px-2`) so text and link rows
  // line up - the link's negative margin would otherwise sit it 0.5rem left.
  <li className="-mx-2 flex items-center gap-2.5 px-2 py-1.5">
    <SignalInner signal={signal} isLowPower={isLowPower} interactive={false} />
  </li>
);

/** Clickable deep-link row. */
const SignalLinkRow: React.FC<{
  signal: SystemSignal;
  href: string;
  isLowPower: boolean;
}> = ({ signal, href, isLowPower }) => (
  <li>
    <Link
      to={href}
      className={cn(
        "group/row -mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !isLowPower && "transition-colors",
      )}
    >
      <SignalInner signal={signal} isLowPower={isLowPower} interactive />
    </Link>
  </li>
);

/**
 * A signal whose target page is permission-gated: render it as a link only when
 * the user satisfies its access rule, otherwise as plain text (so the user is
 * never sent to an "Access Denied" page). Own component so the `useAccess` hook
 * is called in a stable position regardless of the surrounding list.
 */
const GatedSignalRow: React.FC<{
  signal: SystemSignal;
  href: string;
  accessRule: AccessRule;
  isLowPower: boolean;
}> = ({ signal, href, accessRule, isLowPower }) => {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useAccess(accessRule);
  return allowed ? (
    <SignalLinkRow signal={signal} href={href} isLowPower={isLowPower} />
  ) : (
    <SignalTextRow signal={signal} isLowPower={isLowPower} />
  );
};

const SignalRow: React.FC<{ signal: SystemSignal; isLowPower: boolean }> = ({
  signal,
  isLowPower,
}) => {
  // No destination -> plain text.
  if (!signal.href) {
    return <SignalTextRow signal={signal} isLowPower={isLowPower} />;
  }
  // Gated destination -> link only if the user can actually open it.
  if (signal.accessRule) {
    return (
      <GatedSignalRow
        signal={signal}
        href={signal.href}
        accessRule={signal.accessRule}
        isLowPower={isLowPower}
      />
    );
  }
  // Destination needs no specific permission -> always a link.
  return <SignalLinkRow signal={signal} href={signal.href} isLowPower={isLowPower} />;
};

/**
 * One "needs attention" system in the dashboard overview: a flat card whose
 * name links to the system, with a status badge (glyph + word), a "since" hint, and one
 * row per contributed {@link SystemSignal} deep-linking to the page the issue
 * originates from. Signals are pre-sorted worst-first by the aggregator.
 */
export const ProblemSystemCard: React.FC<{
  system: System;
  problem: ProblemSystem;
  isLowPower: boolean;
}> = ({ system, problem, isLowPower }) => {
  const tone = resolveProblemToneStyle(problem.worstTone);
  const signalCount = problem.signals.length;

  return (
    <Card
      className={cn(
        "group/card relative overflow-hidden hover:border-border-strong",
        !isLowPower && "transition-colors",
      )}
    >
      <CardContent className="relative p-4">
        <div className="flex items-start justify-between gap-3">
          {/* Number-led hero: the signal count is the dominant figure. */}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold leading-none tabular-nums text-foreground">
                {signalCount}
              </span>
              <span className="text-xs text-muted-foreground">
                {signalCountCaption(signalCount)}
              </span>
            </div>
            <Link
              to={resolveRoute(catalogRoutes.routes.systemDetail, {
                systemId: system.id,
              })}
              className={cn(
                "mt-1.5 block min-w-0 truncate text-[15px] font-semibold text-foreground",
                !isLowPower && "transition-colors",
                "hover:underline",
              )}
            >
              {system.name}
            </Link>
            {problem.oldestSince && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatDistanceToNow(new Date(problem.oldestSince), {
                  addSuffix: true,
                })}
              </p>
            )}
          </div>
          {/* Status: glyph shape + word, colour only reinforces it. */}
          <StatusBadge
            status={tone.status}
            label={tone.label}
            size="sm"
            bordered
          />
        </div>
        <ul className="mt-3 space-y-0.5">
          {problem.signals.map((signal, index) => (
            <SignalRow
              key={`${signal.source}-${index}`}
              signal={signal}
              isLowPower={isLowPower}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
};

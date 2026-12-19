import { resolveText } from "@checkstack/common";
import React from "react";
import { Link } from "react-router";
import type { StatusKind } from "@checkstack/common";
import type { TriageAcknowledgement } from "@checkstack/triage-common";
import {
  AcknowledgeButton,
  acknowledgementText,
} from "@checkstack/triage-frontend";
import { Button, cn, TightText } from "@checkstack/ui";
import {
  dedupeBannerLinks,
  type BannerFact,
  type OutageBannerModel,
} from "./outageBanner.logic";
import type { ReportedAction } from "./systemActions.logic";

/** Top rule colour per status (literal classes so Tailwind keeps them). */
const TOP_RULE: Partial<Record<StatusKind, string>> = {
  down: "border-t-status-down",
  degraded: "border-t-status-degraded",
  maintenance: "border-t-status-maintenance",
};

const Fact: React.FC<{ fact: BannerFact }> = ({ fact }) => (
  <div className="min-w-0" data-testid={`outage-fact-${fact.id}`}>
    <dt className="text-xs text-muted-foreground">{fact.label}</dt>
    <dd className="text-sm text-foreground">
      {fact.lead && (
        <TightText className="numeric font-mono font-bold" text={fact.lead} />
      )}
      {fact.lead && fact.text ? " · " : null}
      {fact.link && (
        <Link to={fact.link.href} className="text-link hover:underline">
          {fact.link.text}
        </Link>
      )}
      {fact.link && fact.text ? " " : null}
      <span className={cn(fact.lead && "font-bold")}>{fact.text}</span>
    </dd>
  </div>
);

/**
 * The outage banner (down, degraded, maintenance): a bordered box with a 3px
 * status-coloured top rule and a two-column grid of labelled facts (Down for,
 * Failing, Response, Reach) from `catalog.getSystemSituation`, then the shared
 * Acknowledge (triage, managers only) and the view's ONE filled button - the
 * highest-`precedence` `SystemActionsSlot` primary candidate ("Open INC-208",
 * "Declare incident", "Open maintenance"). The status itself is carried by the
 * header badge and the top rule, never by a left stripe.
 */
export const SystemOutageBanner: React.FC<{
  systemId: string;
  banner: OutageBannerModel;
  acknowledgement: TriageAcknowledgement | null | undefined;
  /** Whether triage is readable (Acknowledge needs it). */
  triageAvailable: boolean;
  primary: ReportedAction | undefined;
  onSelectAction: (id: string) => void;
  now: Date;
}> = ({
  systemId,
  banner,
  acknowledgement,
  triageAvailable,
  primary,
  onSelectAction,
  now,
}) => {
  const primaryState = primary?.state;
  return (
    <section
      aria-label="System status"
      data-testid="system-outage-banner"
      data-status={banner.status}
      className={cn(
        "mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-md border border-border border-t-[3px] bg-card px-4 py-3",
        TOP_RULE[banner.status],
      )}
    >
      <div className="min-w-0 flex-[1_1_320px] space-y-2">
        {banner.facts.length > 0 && (
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {dedupeBannerLinks({
              facts: banner.facts,
              primaryHref: primaryState?.href,
            }).map((fact) => (
              <Fact key={fact.id} fact={fact} />
            ))}
          </dl>
        )}
        {acknowledgement && (
          <p className="text-sm text-muted-foreground">
            {acknowledgementText({ acknowledgement, now })}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {triageAvailable && (
          <AcknowledgeButton
            systemId={systemId}
            acknowledged={
              acknowledgement !== null && acknowledgement !== undefined
            }
          />
        )}
        {primary &&
          primaryState &&
          (primaryState.href ? (
            <Button asChild size="sm">
              <Link to={primaryState.href}>{resolveText(primaryState.label)}</Link>
            </Button>
          ) : (
            <Button size="sm" onClick={() => onSelectAction(primary.id)}>
              {resolveText(primaryState.label)}
            </Button>
          ))}
      </div>
    </section>
  );
};

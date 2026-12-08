import React from "react";
import { Link } from "react-router";
import type { StatusKind } from "@checkstack/common";
import type { TriageAcknowledgement } from "@checkstack/triage-common";
import { AcknowledgeButton, acknowledgementText } from "@checkstack/triage-frontend";
import { Button, StatusGlyph, cn } from "@checkstack/ui";
import type { OutageBannerModel } from "./outageBanner.logic";
import type { ReportedAction } from "./systemActions.logic";

/** Left rule in the status colour: structure, not a fill. */
const RULE_CLASSES: Partial<Record<StatusKind, string>> = {
  down: "border-l-status-down",
  degraded: "border-l-status-degraded",
  maintenance: "border-l-status-maintenance",
};

/**
 * The outage banner (down, degraded, maintenance): one headline and up to
 * three fact lines from `catalog.getSystemSituation`, the shared
 * Acknowledge (triage, managers only) and the view's ONE filled button - the
 * highest-priority `SystemActionsSlot` primary candidate ("Open INC-208",
 * "Declare incident", "Open maintenance").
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
  const facts = [banner.failing, banner.response, banner.reach].filter(
    (fact): fact is string => fact !== null,
  );
  const primaryState = primary?.state;
  return (
    <section
      aria-label="System status"
      data-testid="system-outage-banner"
      className={cn(
        "mb-4 flex flex-wrap items-start gap-x-6 gap-y-3 rounded-md border border-l-4 border-border bg-card px-4 py-3",
        RULE_CLASSES[banner.status],
      )}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-center gap-2 text-base font-semibold text-foreground">
          <StatusGlyph status={banner.status} size={10} />
          <span className="numeric">{banner.headline}</span>
        </p>
        {facts.map((fact) => (
          <p key={fact} className="text-sm text-muted-foreground numeric">
            {fact}
          </p>
        ))}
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
            acknowledged={acknowledgement !== null && acknowledgement !== undefined}
          />
        )}
        {primary && primaryState && (
          primaryState.href ? (
            <Button asChild size="sm">
              <Link to={primaryState.href}>{primaryState.label}</Link>
            </Button>
          ) : (
            <Button size="sm" onClick={() => onSelectAction(primary.id)}>
              {primaryState.label}
            </Button>
          )
        )}
      </div>
    </section>
  );
};

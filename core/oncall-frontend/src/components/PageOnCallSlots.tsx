import React from "react";
import type { SlotContext } from "@checkstack/frontend-api";
import { IncidentActionsSlot } from "@checkstack/incident-common";
import { ProblemActionsSlot } from "@checkstack/problems-common";
import { PageOnCallButton } from "./PageOnCallButton";
import { PageOnCallChooser } from "./PageOnCallChooser";

/** "Alert the people on call" in the problem page header (problems with a system only). */
export const ProblemPageOnCallAction: React.FC<
  SlotContext<typeof ProblemActionsSlot>
> = ({ problem }) => {
  if (!problem.systemId) return null;
  return (
    <PageOnCallButton
      systemId={problem.systemId}
      problemId={problem.id}
      message={problem.title}
    />
  );
};

/** "Alert the people on call" on an incident, for any of its affected systems. */
export const IncidentPageOnCallAction: React.FC<
  SlotContext<typeof IncidentActionsSlot>
> = ({ incident }) => {
  if (incident.systemIds.length === 0 || incident.status === "resolved") {
    return null;
  }
  return (
    <PageOnCallChooser
      systemIds={incident.systemIds}
      incidentId={incident.id}
      message={incident.title}
    />
  );
};

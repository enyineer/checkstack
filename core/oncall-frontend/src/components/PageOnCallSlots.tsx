import React from "react";
import type { SlotContext } from "@checkstack/frontend-api";
import { IncidentActionsSlot } from "@checkstack/incident-common";
import { ProblemActionsSlot } from "@checkstack/problems-common";
import { PageOnCallButton } from "./PageOnCallButton";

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

/** "Alert the people on call" on an incident: those of the first affected system. */
export const IncidentPageOnCallAction: React.FC<
  SlotContext<typeof IncidentActionsSlot>
> = ({ incident }) => {
  const [systemId] = incident.systemIds;
  if (!systemId || incident.status === "resolved") return null;
  return (
    <PageOnCallButton
      systemId={systemId}
      incidentId={incident.id}
      message={incident.title}
    />
  );
};

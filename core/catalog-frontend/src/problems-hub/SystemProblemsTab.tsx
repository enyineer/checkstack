import React from "react";
import type { SlotContext } from "@checkstack/frontend-api";
import type { SystemTabsSlot } from "@checkstack/catalog-common";
import { ProblemsList } from "@checkstack/problems-frontend";

type Props = SlotContext<typeof SystemTabsSlot>;

/**
 * The system hub's Problems tab: what is failing on this system right now
 * (open, recovering and flapping problems of every kind the caller may read),
 * each linking to its permalink. Follows the page's environment filter;
 * problems not tied to an environment show under every environment.
 */
export const SystemProblemsTab: React.FC<Props> = ({ system, environmentId }) => (
  <ProblemsList
    systemIds={[system.id]}
    environmentId={environmentId ?? undefined}
    emptyTitle="No open problems"
    emptyDescription="Nothing is failing on this system right now."
  />
);

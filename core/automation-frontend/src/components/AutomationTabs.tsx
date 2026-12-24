import React from "react";
import { useNavigate } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { automationRoutes } from "@checkstack/automation-common";
import { Tabs } from "@checkstack/ui";

type AutomationTab = "edit" | "runs" | "artifacts";

const TABS: ReadonlyArray<{ id: AutomationTab; label: string }> = [
  { id: "edit", label: "Edit" },
  { id: "runs", label: "Runs" },
  { id: "artifacts", label: "Results" },
];

/** The three pages of one automation: its editor, its runs and its results. */
export const AutomationTabs: React.FC<{
  automationId: string;
  value: AutomationTab;
}> = ({ automationId, value }) => {
  const navigate = useNavigate();
  const href = (tab: AutomationTab) => resolveRoute(automationRoutes.routes[tab], { automationId });
  return (
    <Tabs
      items={TABS.map((tab) => ({ ...tab, href: href(tab.id) }))}
      value={value}
      onValueChange={(tab) => void navigate(href(tab))}
    />
  );
};

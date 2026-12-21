import React from "react";
import { Link, useNavigate } from "react-router";
import { Plus } from "lucide-react";
import {
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationAccess,
  automationResourceTypes,
  automationRoutes,
} from "@checkstack/automation-common";
import { resolveRoute } from "@checkstack/common";
import { Button, PageLayout, TabPanel, Tabs } from "@checkstack/ui";
import { AutomationsListPanel } from "./AutomationsListPanel";
import { AllRunsPanel } from "./AllRunsPanel";
import { TemplatesPanel } from "./TemplatesPanel";
import { PlaygroundPanel } from "./PlaygroundPanel";
import {
  AUTOMATION_TAB_LABELS,
  isAutomationTab,
  resolveAutomationTab,
  visibleAutomationTabs,
  type AutomationTab,
} from "./automations-index.logic";

/** The URL each tab lives at. */
const tabHref = (tab: AutomationTab): string => {
  switch (tab) {
    case "automations": {
      return resolveRoute(automationRoutes.routes.list);
    }
    case "runs": {
      return resolveRoute(automationRoutes.routes.allRuns);
    }
    case "templates": {
      return resolveRoute(automationRoutes.routes.create);
    }
    case "playground": {
      return resolveRoute(automationRoutes.routes.playground);
    }
  }
};

/**
 * The Automations page with four tabs, each at its own URL: Automations (every
 * automation the caller can see), Runs (every automation's runs), Templates
 * (start a new automation) and Playground (try templates and conditions).
 */
const AutomationsIndexContent: React.FC<{ routeTab: AutomationTab }> = ({
  routeTab,
}) => {
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();

  // Surface gate: the GLOBAL read rule OR any team-derived grant on the
  // automation type (the list post-filters to the caller's automations).
  const { allowed: canAccessSurface, loading: surfaceLoading } =
    accessApi.useCanAccessType({
      accessRule: automationAccess.read,
      objectType: automationResourceTypes.automation,
    });
  // The cross-automation run list needs the GLOBAL read rule (listRuns without
  // an automation id fails closed for team grants).
  const { allowed: canReadAllRuns, loading: readLoading } =
    accessApi.useAccess(automationAccess.read);
  // Create gate derived from the create procedure's contract (global manage OR
  // a team-derived create grant).
  const { allowed: canCreate, loading: createLoading } =
    accessApi.useProcedureAccess(AutomationApi.contract.createAutomation);

  const visible = visibleAutomationTabs({ canReadAllRuns, canCreate });
  const tab = resolveAutomationTab({ routeTab, visible });
  const changeTab = (next: string) => {
    if (!isAutomationTab(next)) return;
    navigate(tabHref(next));
  };

  return (
    <PageLayout
      title="Automations"
      subtitle="Do things automatically when something happens, like opening an incident or posting to Slack"
      loading={surfaceLoading || readLoading || createLoading}
      allowed={canAccessSurface}
      createAction={
        canCreate && tab !== "templates" ? (
          <Button asChild size="sm">
            <Link to={resolveRoute(automationRoutes.routes.create)}>
              <Plus className="mr-1 h-4 w-4" />
              New automation
            </Link>
          </Button>
        ) : undefined
      }
    >
      <Tabs
        items={visible.map((id) => ({ id, label: AUTOMATION_TAB_LABELS[id] }))}
        activeTab={tab}
        onTabChange={changeTab}
      />
      <TabPanel id="automations" activeTab={tab}>
        <AutomationsListPanel />
      </TabPanel>
      <TabPanel id="runs" activeTab={tab}>
        <AllRunsPanel />
      </TabPanel>
      <TabPanel id="templates" activeTab={tab}>
        <TemplatesPanel />
      </TabPanel>
      <TabPanel id="playground" activeTab={tab}>
        <PlaygroundPanel />
      </TabPanel>
    </PageLayout>
  );
};

const AutomationsIndex = wrapInSuspense(AutomationsIndexContent);

/** `/automations` - the Automations tab. */
export const AutomationsPage = () => <AutomationsIndex routeTab="automations" />;
/** `/automations/runs` - the Runs tab. */
export const AutomationRunsPage = () => <AutomationsIndex routeTab="runs" />;
/** `/automations/templates` - the Templates tab. */
export const AutomationTemplatesPage = () => (
  <AutomationsIndex routeTab="templates" />
);
/** `/automations/playground` - the Playground tab. */
export const AutomationPlaygroundPage = () => (
  <AutomationsIndex routeTab="playground" />
);

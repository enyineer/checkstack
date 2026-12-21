import React from "react";
import { Link, useNavigate } from "react-router";
import { FilePlus2, ArrowRight, CircleExclamationPoint, CircleCheck } from "lucide-react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationRoutes,
  type AutomationTemplateInfo,
} from "@checkstack/automation-common";
import {
  Button,
  Badge,
  DynamicIcon,
  LoadingSpinner,
  cn,
  focusRing,
  QueryBoundary,
  DefinitionName,
} from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { groupTemplatesByCategory, needsLabel } from "./templates.logic";

/**
 * The Templates tab of the Automations page: "create a new automation".
 * Presents a "Blank automation"
 * option plus a gallery of curated example templates (grouped by category)
 * contributed by core + plugins. Picking a template opens the blank editor
 * pre-seeded from it (`/automations/new/blank?template=<id>`); the operator
 * still chooses a service account and saves.
 *
 * Each card shows what the template needs on this instance ("Needs: Jira
 * connection"), derived by the backend from its actions. Ready-to-use
 * templates come first; one with an unmet requirement stays openable but says
 * what is missing and links to where to set it up.
 */
export const TemplatesPanel: React.FC = () => {
  const client = usePluginClient(AutomationApi);
  const navigate = useNavigate();
  // The page shows this tab only to callers who may create an automation
  // (`useProcedureAccess(createAutomation)`: global manage OR a team-derived
  // create grant), so the panel itself needs no further gate.
  const query = client.listAutomationTemplates.useGatedQuery();

  const startBlank = () =>
    navigate(resolveRoute(automationRoutes.routes.createBlank));

  const openTemplate = (template: AutomationTemplateInfo) =>
    navigate(
      `${resolveRoute(automationRoutes.routes.createBlank)}?template=${encodeURIComponent(
        template.id,
      )}`,
    );

  // Rendered inside the QueryBoundary below (which handles every non-ready
  // state); memoized here so the grouping is not recomputed per render.
  const templates = readyData(query)?.items;
  const grouped = React.useMemo(
    () => groupTemplatesByCategory({ templates: templates ?? [] }),
    [templates],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded border border-border bg-surface-inset">
            <FilePlus2 className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <div className="font-semibold text-foreground">Blank automation</div>
            <div className="text-sm text-muted-foreground">
              Start with an empty editor and add triggers and actions yourself.
            </div>
          </div>
        </div>
        <Button variant="secondary" onClick={startBlank}>
          Start blank
          <ArrowRight className="ml-1 h-4 w-4" />
        </Button>
      </div>

      <QueryBoundary
        query={query}
        resource="templates"
        loading={<div className="p-6">
          <LoadingSpinner />
        </div>}
      >
        {() => (grouped.map(([category, items]) => (
          <section key={category} className="space-y-3">
            <h2 className="text-sm font-semibold text-muted-foreground">
              {category}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  onOpen={() => openTemplate(template)}
                />
              ))}
            </div>
          </section>
        )))}
      </QueryBoundary>
    </div>
  );
};

/**
 * One gallery card. The open action is a button over the card's header and
 * description; the setup links of unmet requirements sit outside it (a link
 * inside a button is not valid HTML).
 */
const TemplateCard: React.FC<{
  template: AutomationTemplateInfo;
  onOpen: () => void;
}> = ({ template, onOpen }) => {
  const needs = needsLabel({ template });
  const unmet = template.requirements.filter((r) => !r.satisfied);
  return (
    <div className="flex h-full flex-col rounded-md border border-border bg-surface hover:border-border-strong">
      <button
        type="button"
        className={cn(
          "group flex flex-1 flex-col rounded-t-md p-4 text-left",
          focusRing,
        )}
        onClick={onOpen}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-border bg-surface-inset text-foreground">
            <DynamicIcon name={template.icon} className="h-5 w-5" />
          </div>
          <h3 className="text-base font-semibold leading-snug text-foreground">
            {template.name}
          </h3>
        </div>
        <p className="mt-3 flex-1 text-sm text-muted-foreground">
          {template.description}
        </p>
        {needs && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            {template.ready ? (
              <CircleCheck className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
            ) : (
              <CircleExclamationPoint className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
            )}
            <span>{needs}</span>
          </p>
        )}
        <div className="mt-3 flex items-center justify-between">
          <Badge variant="secondary" className="font-normal">
            <DefinitionName namespace="plugin" id={template.ownerPluginId} />
          </Badge>
          <span className="flex items-center text-sm font-medium text-link group-hover:underline">
            Use template
            <ArrowRight className="ml-1 h-4 w-4" />
          </span>
        </div>
      </button>
      {unmet.length > 0 && (
        <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted-foreground">
          <p>
            You can open it now, but it only runs once this is set up:
          </p>
          <ul className="space-y-1">
            {unmet.map((requirement) => (
              <li key={`${requirement.kind}:${requirement.id}`}>
                {requirement.setupPath ? (
                  <Link
                    to={requirement.setupPath}
                    className={cn("font-medium text-link hover:underline", focusRing)}
                  >
                    Set up {requirement.label}
                  </Link>
                ) : (
                  <span>Set up {requirement.label}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

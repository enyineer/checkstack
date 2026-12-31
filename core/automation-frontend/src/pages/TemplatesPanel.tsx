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
  DynamicIcon,
  LoadingSkeleton,
  RowButton,
  cn,
  focusRing,
  QueryBoundary,
  Card,
  Panel,
  Subheading,
  standaloneLinkClass,
} from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { groupTemplatesByCategory, needsLabel, templateGalleryRows } from "./templates.logic";

const CARD_GRID = "grid gap-3 sm:grid-cols-2 lg:grid-cols-3";

/**
 * The Templates tab of the Automations page: "create a new automation".
 * Presents a "Blank automation"
 * option plus a gallery of curated example templates (grouped by category)
 * contributed by core + plugins. Picking a template opens the blank editor
 * pre-seeded from it (`/automations/new/blank?template=<id>`); the person
 * still chooses who it runs as and saves.
 *
 * Each card shows what the template needs on this instance ("Needs a Jira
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
  const rows = React.useMemo(
    () =>
      templateGalleryRows({
        categories: groupTemplatesByCategory({ templates: templates ?? [] }),
      }),
    [templates],
  );

  return (
    <div className="space-y-6">
      <Panel
        padding="lg"
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded border border-border bg-surface-inset">
            <FilePlus2 className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <div className="font-semibold text-foreground">Blank automation</div>
            <div className="text-sm text-muted-foreground">
              Start with an empty editor and add each part yourself.
            </div>
          </div>
        </div>
        <Button variant="secondary" onClick={startBlank}>
          Start blank
          <ArrowRight className="ml-1 h-4 w-4" />
        </Button>
      </Panel>

      <QueryBoundary
        query={query}
        resource="templates"
        loading={<LoadingSkeleton kind="cards" />}
      >
        {() =>
          rows.map((row) => {
            const shared = row.length > 1;
            const sections = row.map(([category, items]) => (
              <section
                key={category}
                className={shared ? "flex flex-col gap-3" : "space-y-3"}
              >
                <Subheading headingLevel={2} className="text-muted-foreground">
                  {category}
                </Subheading>
                <div className={shared ? "grid flex-1" : CARD_GRID}>
                  {items.map((template) => (
                    <TemplateCard
                      key={template.id}
                      template={template}
                      onOpen={() => openTemplate(template)}
                    />
                  ))}
                </div>
              </section>
            ));
            return shared ? (
              <div key="shared" className={cn(CARD_GRID, "gap-y-6")}>
                {sections}
              </div>
            ) : (
              sections
            );
          })
        }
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
    <Card className="flex h-full flex-col hover:border-border-strong">
      <RowButton
        className="flex-1 flex-col items-stretch justify-start gap-0 rounded-t-lg p-4"
        onClick={onOpen}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-border bg-surface-inset text-foreground">
            <DynamicIcon name={template.icon} className="h-5 w-5" />
          </div>
          <Subheading className="text-base leading-snug">
            {template.name}
          </Subheading>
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
          <span aria-hidden />
          <span className="flex items-center text-sm font-medium text-foreground">
            Use template
            <ArrowRight className="ml-1 h-4 w-4" />
          </span>
        </div>
      </RowButton>
      {unmet.length > 0 && (
        <div className="space-y-1 border-t border-border px-4 py-3 text-xs text-muted-foreground">
          <ul className="space-y-1">
            {unmet.map((requirement) => (
              <li
                key={`${requirement.kind}:${requirement.id}`}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span>{requirement.label}</span>
                {requirement.setupPath && (
                  <Link
                    to={requirement.setupPath}
                    aria-label={`Set up the ${requirement.label}`}
                    className={cn(standaloneLinkClass, "font-medium", focusRing)}
                  >
                    Set it up
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
};

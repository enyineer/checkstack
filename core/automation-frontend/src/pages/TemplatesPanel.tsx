import React from "react";
import { useNavigate } from "react-router";
import { FilePlus2, ArrowRight } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationRoutes,
  type AutomationTemplate,
} from "@checkstack/automation-common";
import {
  Button,
  Badge,
  DynamicIcon,
  LoadingSpinner,
  QueryErrorState,
  cn,
  focusRing,
} from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";

/**
 * The Templates tab of the Automations page: "create a new automation".
 * Presents a "Blank automation"
 * option plus a gallery of curated example templates (grouped by category)
 * contributed by core + plugins. Picking a template opens the blank editor
 * pre-seeded from it (`/automations/new/blank?template=<id>`); the operator
 * still chooses a service account and saves.
 */
export const TemplatesPanel: React.FC = () => {
  const client = usePluginClient(AutomationApi);
  const navigate = useNavigate();
  // The page shows this tab only to callers who may create an automation
  // (`useProcedureAccess(createAutomation)`: global manage OR a team-derived
  // create grant), so the panel itself needs no further gate.
  const query = client.listAutomationTemplates.useQuery();

  const startBlank = () =>
    navigate(resolveRoute(automationRoutes.routes.createBlank));

  const openTemplate = (template: AutomationTemplate) =>
    navigate(
      `${resolveRoute(automationRoutes.routes.createBlank)}?template=${encodeURIComponent(
        template.id,
      )}`,
    );

  // Group templates by category, preserving first-seen category order.
  const grouped = React.useMemo(() => {
    const byCategory = new Map<string, AutomationTemplate[]>();
    for (const template of query.data?.items ?? []) {
      const list = byCategory.get(template.category) ?? [];
      list.push(template);
      byCategory.set(template.category, list);
    }
    return [...byCategory.entries()];
  }, [query.data]);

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
        <Button variant="outline" onClick={startBlank}>
          Start blank
          <ArrowRight className="ml-1 h-4 w-4" />
        </Button>
      </div>

      {query.isLoading ? (
        <div className="p-6">
          <LoadingSpinner />
        </div>
      ) : query.isError ? (
        <QueryErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        grouped.map(([category, items]) => (
          <section key={category} className="space-y-3">
            <h2 className="text-sm font-semibold text-muted-foreground">
              {category}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((template) => (
                <button
                  type="button"
                  key={template.id}
                  className={cn(
                    "group flex h-full flex-col rounded-md border border-border bg-surface p-4 text-left hover:border-border-strong",
                    focusRing,
                  )}
                  onClick={() => openTemplate(template)}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-border bg-surface-inset text-foreground">
                      <DynamicIcon name={template.icon} className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-semibold leading-snug text-foreground">
                      {template.name}
                    </h3>
                  </div>
                  <div className="mt-3 flex flex-1 flex-col justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      {template.description}
                    </p>
                    <div className="flex items-center justify-between">
                      <Badge variant="secondary" className="font-normal">
                        {template.ownerPluginId}
                      </Badge>
                      <span className="flex items-center text-sm font-medium text-link group-hover:underline">
                        Use template
                        <ArrowRight className="ml-1 h-4 w-4" />
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
};

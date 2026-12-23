import React from "react";
import { Link } from "react-router";
import { FilePlus2, LayoutTemplate, Sparkles, Workflow } from "lucide-react";
import { automationRoutes } from "@checkstack/automation-common";
import { useOpenAssistant } from "@checkstack/ai-frontend";
import { resolveRoute } from "@checkstack/common";
import type { ReadCoverage } from "@checkstack/frontend-api";
import { Button, EmptyState } from "@checkstack/ui";

/** An example request shown to people who have never used the assistant. */
export const ASSISTANT_EXAMPLE_PROMPT =
  "When a critical incident is created, open a Jira issue and notify the on-call channel.";

export interface AutomationsEmptyStateProps {
  /** Viewing the automations that ran for one system. */
  systemFilter: boolean;
  /** The caller may create an automation. */
  canCreate: boolean;
  /**
   * What the empty list covers: `visible` when it was filtered to the
   * caller's team grants (then it is "none you can see", not "none").
   */
  scope?: ReadCoverage;
}

/**
 * Empty state of the automations list. For someone who may create, it teaches
 * the three ways to start (a template, the assistant, a blank editor) instead
 * of pointing at a button, and explains the when / if / then model in one line.
 */
export const AutomationsEmptyState: React.FC<AutomationsEmptyStateProps> = ({
  systemFilter,
  canCreate,
  scope = "all",
}) => {
  const openAssistant = useOpenAssistant();
  if (systemFilter) {
    return (
      <EmptyState
        icon={<Workflow className="h-8 w-8 text-muted-foreground" />}
        title={
          scope === "visible"
            ? "No automations you can see ran for this system"
            : "No automations ran for this system"
        }
        description="Automations show up here once one has run for the system."
      />
    );
  }
  if (!canCreate) {
    return (
      <EmptyState
        icon={<Workflow className="h-8 w-8 text-muted-foreground" />}
        title={scope === "visible" ? "No automations you can see" : "No automations yet"}
        description="Once an admin creates an automation it will appear here."
      />
    );
  }
  return (
    <EmptyState
      icon={<Workflow className="h-8 w-8 text-muted-foreground" />}
      ownsCreateAction
      title="Automate your first response"
      description={
        <>
          An automation reacts to something that happens (the trigger), checks
          it is worth acting on (conditions) and then does the work (actions).
          The quickest start is a template. Or ask the assistant, for example:{" "}
          <em>{ASSISTANT_EXAMPLE_PROMPT}</em>
        </>
      }
      actions={
        <>
          <Button asChild size="sm">
            <Link to={resolveRoute(automationRoutes.routes.create)}>
              <LayoutTemplate className="mr-1 h-4 w-4" />
              Start from a template
            </Link>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openAssistant({ prompt: ASSISTANT_EXAMPLE_PROMPT })}
          >
            <Sparkles className="mr-1 h-4 w-4" />
            Describe it to the assistant
          </Button>
          <Button asChild size="sm" variant="ghost">
            <Link to={resolveRoute(automationRoutes.routes.createBlank)}>
              <FilePlus2 className="mr-1 h-4 w-4" />
              Start blank
            </Link>
          </Button>
        </>
      }
    />
  );
};

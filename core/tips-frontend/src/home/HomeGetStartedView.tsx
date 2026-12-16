import React from "react";
import { Link } from "react-router";
import { Check, Circle } from "lucide-react";
import { Button, CollapsedSectionRow, cn } from "@checkstack/ui";
import type { GetStartedView } from "./get-started.logic";

export const GET_STARTED_TITLE = "Get started";
export const ASK_ADMIN_TEXT = "Ask your admin to add you to a team.";

/**
 * The Get started section for a visible {@link GetStartedView}: the checklist
 * with progress and "Not now", or its one-line row when the shell collapsed
 * it. Presentational; the container decides whether to render it at all.
 */
export const HomeGetStartedView: React.FC<{
  view: GetStartedView;
  collapsed: boolean;
  onExpand: () => void;
  onDismiss: () => void;
}> = ({ view, collapsed, onExpand, onDismiss }) => {
  if (collapsed) {
    return (
      <CollapsedSectionRow
        title={GET_STARTED_TITLE}
        summary={view.total > 0 ? view.progress : ASK_ADMIN_TEXT}
        onExpand={onExpand}
      />
    );
  }

  return (
    <section
      aria-labelledby="home-get-started-title"
      data-testid="home-get-started"
      className="rounded-lg border border-border bg-card"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 id="home-get-started-title" className="text-sm font-semibold text-foreground">
          {GET_STARTED_TITLE}
          {view.total > 0 && (
            <span className="ml-2 text-xs font-normal tabular-nums text-muted-foreground">
              {view.progress}
            </span>
          )}
        </h2>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Not now
        </Button>
      </header>
      <ul className="divide-y divide-border">
        {view.steps.map((step) => (
          <li key={step.id} className="flex items-center gap-2.5 px-4 py-2 text-sm">
            {step.done === true ? (
              <Check aria-label="Done" role="img" className="size-4 shrink-0 text-status-ok" />
            ) : (
              <Circle aria-label="Not done yet" role="img" className="size-4 shrink-0 text-muted-foreground" />
            )}
            {step.href ? (
              <Link
                to={step.href}
                className={cn(
                  "min-w-0 flex-1 truncate no-underline hover:underline",
                  step.done === true ? "text-muted-foreground" : "text-foreground",
                )}
              >
                {step.title}
              </Link>
            ) : (
              <span className="min-w-0 flex-1 truncate text-foreground">{step.title}</span>
            )}
          </li>
        ))}
        {view.askAdmin && (
          <li className="px-4 py-2 text-sm text-muted-foreground">{ASK_ADMIN_TEXT}</li>
        )}
      </ul>
    </section>
  );
};

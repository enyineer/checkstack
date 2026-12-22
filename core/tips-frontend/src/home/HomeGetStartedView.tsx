import React from "react";
import { Check, Circle } from "lucide-react";
import {
  SectionCard,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
} from "@checkstack/ui";
import type { GetStartedView } from "./get-started.logic";

export const GET_STARTED_TITLE = "Get started";
export const ASK_ADMIN_TEXT = "Ask your admin to add you to a team.";

/**
 * The Get started section for a visible {@link GetStartedView}: the checklist
 * with progress and "Not now", or just its header (with the progress as the
 * summary) while folded. Presentational; the container decides whether to
 * render it at all.
 */
export const HomeGetStartedView: React.FC<{
  view: GetStartedView;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onDismiss: () => void;
  /** Opens the full tour (the welcome card steps aside while this shows). */
  onTakeTour?: () => void;
}> = ({ view, collapsed, onCollapsedChange, onDismiss, onTakeTour }) => {
  return (
    <SectionCard
      title={GET_STARTED_TITLE}
      data-testid="home-get-started"
      collapsible
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      summary={view.total > 0 ? view.progress : ASK_ADMIN_TEXT}
      meta={view.total > 0 ? view.progress : undefined}
      action={<SectionCardAction onClick={onDismiss}>Not now</SectionCardAction>}
      footer={
        onTakeTour ? (
          <SectionCardAction onClick={onTakeTour}>Take the tour</SectionCardAction>
        ) : undefined
      }
    >
      <SectionCardList>
        {view.steps.map((step) => (
          <SectionCardRow
            key={step.id}
            to={step.href ?? undefined}
            leading={
              step.done === true ? (
                <Check aria-label="Done" role="img" className="size-4 shrink-0 text-status-ok-text" />
              ) : (
                <Circle aria-label="Not done yet" role="img" className="size-4 shrink-0 text-muted-foreground" />
              )
            }
            title={
              <span className={step.done === true ? "font-normal text-muted-foreground" : "font-normal"}>
                {step.title}
              </span>
            }
          />
        ))}
      </SectionCardList>
      {view.askAdmin && <SectionCardMessage>{ASK_ADMIN_TEXT}</SectionCardMessage>}
    </SectionCard>
  );
};

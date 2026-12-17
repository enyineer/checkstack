import React from "react";
import { Check, Circle } from "lucide-react";
import {
  CollapsedSectionRow,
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
    <SectionCard
      title={GET_STARTED_TITLE}
      data-testid="home-get-started"
      meta={view.total > 0 ? view.progress : undefined}
      action={<SectionCardAction onClick={onDismiss}>Not now</SectionCardAction>}
    >
      <SectionCardList>
        {view.steps.map((step) => (
          <SectionCardRow
            key={step.id}
            to={step.href ?? undefined}
            leading={
              step.done === true ? (
                <Check aria-label="Done" role="img" className="size-4 shrink-0 text-status-ok" />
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

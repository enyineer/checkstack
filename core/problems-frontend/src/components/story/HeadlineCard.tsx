import React from "react";
import { useText } from "@checkstack/frontend-api";
import {
  StatusBadge,
  Panel,
} from "@checkstack/ui";
import type { ProblemStory, StoryDiff } from "@checkstack/problems-common";
import {
  factChangeAria,
  factValueText,
  headlineFacts,
  trendLabel,
} from "../../logic/problem-story.logic";

/**
 * What is wrong, in one sentence: the story headline, how it has developed
 * since it opened, and up to three facts that moved.
 */
export const HeadlineCard: React.FC<{
  story: ProblemStory;
  diff: StoryDiff | null;
  closed: boolean;
}> = ({ story, diff, closed }) => {
  const t = useText();
  const facts = diff ? headlineFacts({ diff }) : [];
  const trend = diff?.trend;
  return (
    <Panel
      as="section"
      padding="lg"
      aria-label="What is wrong"
      data-testid="problem-headline"
    >
      <h2 className="text-base font-semibold leading-snug text-foreground [overflow-wrap:anywhere] sm:text-lg">
        {t(story.headline)}
      </h2>
      {trend && diff && diff.failingThen > 0 && (
        <p className="mt-2">
          <StatusBadge
            status={trend === "worse" ? "down" : trend === "better" ? "up" : "neutral"}
            size="sm"
            label={trendLabel({ trend, closed })}
          />
        </p>
      )}
      {facts.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm" data-testid="problem-headline-facts">
          {facts.map(({ itemId, item, fact }) => (
            <li key={itemId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
              <span className="font-medium text-foreground">{t(item.label)}</span>
              <span className="text-muted-foreground">{t(fact.field)}</span>
              <span className="min-w-0 tabular-nums text-foreground" aria-label={factChangeAria({ fact })}>
                {factValueText({ fact })}
              </span>
              {fact.expected !== undefined && (
                <span className="text-xs text-muted-foreground">(expected {fact.expected})</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
};

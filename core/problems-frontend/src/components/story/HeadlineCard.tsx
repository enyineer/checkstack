import React from "react";
import { useText } from "@checkstack/frontend-api";
import {
  DateTimeText,
  FactList,
  Panel,
  StatusBadge,
  Subheading,
} from "@checkstack/ui";
import type { ProblemDetail, StoryDiff } from "@checkstack/problems-common";
import {
  isHeadlineRedundant,
  problemEventText,
  problemOpenedWording,
} from "../../logic/problem-display.logic";
import {
  factValueText,
  headlineFacts,
  trendLabel,
  whatHappened,
} from "../../logic/problem-story.logic";

interface HeadlineCardProps {
  problem: ProblemDetail;
  diff: StoryDiff | null;
}

/**
 * What is wrong, in one sentence, whether it is getting worse, and up to three
 * facts that moved. It never repeats the page title or the only findings group
 * right below it, so it can be nothing at all. A closed problem has an end
 * instead: when it started and when it ended.
 */
export const HeadlineCard: React.FC<HeadlineCardProps> = ({ problem, diff }) =>
  problem.state === "closed" ? (
    <WhatHappenedCard problem={problem} diff={diff} />
  ) : (
    <WhatIsWrongCard problem={problem} diff={diff} />
  );

const WhatIsWrongCard: React.FC<HeadlineCardProps> = ({ problem, diff }) => {
  const t = useText();
  const headline = t(problem.story.headline);
  const showHeadline = !isHeadlineRedundant({ title: problem.title, headline });
  // One group is open below with the same facts.
  const facts = diff && diff.groups.length > 1 ? headlineFacts({ diff }) : [];
  const trend = trendLabel({ trend: diff?.trend, closed: false });
  if (!showHeadline && facts.length === 0 && !trend) return null;
  return (
    <Panel
      as="section"
      padding="lg"
      aria-label="What is wrong"
      data-testid="problem-headline"
      className="space-y-2"
    >
      {showHeadline && (
        <h2 className="text-base font-semibold leading-snug text-foreground [overflow-wrap:anywhere] sm:text-lg">
          {headline}
        </h2>
      )}
      {trend && (
        <StatusBadge status={diff?.trend === "worse" ? "down" : "up"} size="sm" label={trend} />
      )}
      {facts.length > 0 && (
        <ul className="space-y-1.5 pt-1 text-sm" data-testid="problem-headline-facts">
          {facts.map(({ itemId, item, fact }) => (
            <li key={itemId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
              <span className="font-medium text-foreground">{t(item.label)}</span>
              <span className="text-muted-foreground">{t(fact.field)}</span>
              <span className="min-w-0 tabular-nums text-foreground">{factValueText({ fact })}</span>
              {fact.expected !== undefined && (
                <span className="text-xs text-muted-foreground">
                  (expected {fact.expected})
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
};

const Moment: React.FC<{ at: Date; lines: ReadonlyArray<string | undefined> }> = ({ at, lines }) => (
  <span className="[overflow-wrap:anywhere]">
    <DateTimeText value={at} mode="datetime" />
    {lines.flatMap((line) =>
      line ? [<span key={line} className="block text-muted-foreground">{line}</span>] : [],
    )}
  </span>
);

const WhatHappenedCard: React.FC<HeadlineCardProps> = ({ problem, diff }) => {
  const t = useText();
  const { started, ended } = whatHappened({
    title: problem.title,
    story: problem.story,
    storyAtOpen: problem.storyAtOpen,
    failingAtClose: diff?.failingNow ?? 0,
    headlineText: (story) => t(story.headline),
  });
  const closing = problem.events.findLast((event) => event.type === "closed");
  const reason = closing
    ? problemEventText({ event: closing, title: problem.title }).note
    : undefined;
  return (
    <Panel as="section" padding="lg" data-testid="problem-headline">
      <Subheading headingLevel={2} className="mb-2">
        What happened
      </Subheading>
      <FactList
        facts={[
          {
            label: problemOpenedWording({ problem }).verb === "first seen" ? "First seen" : "Started",
            value: <Moment at={problem.openedAt} lines={[started]} />,
          },
          problem.closedAt && {
            label: "Ended",
            value: <Moment at={problem.closedAt} lines={[ended, reason]} />,
          },
        ]}
      />
    </Panel>
  );
};

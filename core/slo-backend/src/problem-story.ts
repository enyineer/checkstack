import { defineMessages, toStoredText, type MeasuredValue } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import type { ProblemStoryInput, StoryFactInput } from "@checkstack/problems-common";
import {
  SLO_STORY_NAMESPACE,
  SLO_STORY_OBJECTIVE_KIND,
  formatAvailability,
  pluginMetadata,
  sloDowntimeLeftPercent,
  sloResourceTypes,
} from "@checkstack/slo-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    breached:
      "SLO missed on {system}: up {availability} of the last {days} days, target {target}",
    breachedNoAvailability:
      "SLO missed on {system}: up less than {target} of the last {days} days",
    recovered: "{system} is on target again: up {target} over {days} days",
    symptom: "Allowed downtime used up",
    symptomRecovered: "Downtime left again",
    objective: "{target} over {days} days",
    onSystem: "on {system}",
    onCheck: "on {system}, measured by {check}",
    factAvailability: "Up",
    factBudget: "Downtime left",
    openObjective: "Open SLO",
  },
});

/** A percentage with at most 3 decimals ("99.823%"). */
function formatPercent(value: number): string {
  return `${Number(value.toFixed(3))}%`;
}

function percent(value: number): MeasuredValue {
  return { type: "number", value: Number(value.toFixed(3)), unit: "%" };
}

/** The plain-language story of one published budget evaluation. Pure. */
export function sloBreachProblemStory({
  objective,
  systemName,
  checkName = null,
  budgetRemainingPercent,
  availability,
}: {
  objective: { id: string; systemId: string; target: number; windowDays: number };
  systemName: string;
  /** What names the one check the SLO measures; null = the whole system. */
  checkName?: string | null;
  budgetRemainingPercent: number;
  availability: number | null;
}): ProblemStoryInput {
  const exhausted = budgetRemainingPercent <= 0;
  const target = formatPercent(objective.target);
  const params = {
    system: systemName,
    target,
    days: objective.windowDays,
    availability: availability === null
        ? ""
        : `${formatAvailability({ value: availability, target: objective.target })}%`,
  };
  const headlineRef = exhausted
    ? availability === null
      ? messages.breachedNoAvailability
      : messages.breached
    : messages.recovered;
  const facts: StoryFactInput[] = [];
  if (availability !== null) {
    facts.push({
      field: toStoredText({ ref: messages.factAvailability }),
      value: percent(Number(formatAvailability({ value: availability, target: objective.target }))),
      expected: `at least ${target}`,
      worseWhen: "lower",
    });
  }
  facts.push({
    field: toStoredText({ ref: messages.factBudget }),
    value: percent(sloDowntimeLeftPercent({ remainingPercent: budgetRemainingPercent })),
    expected: "more than 0%",
    worseWhen: "lower",
  });
  return {
    headline: toStoredText({ ref: headlineRef, params }),
    findings: [
      {
        id: "budget",
        symptom: toStoredText({ ref: exhausted ? messages.symptom : messages.symptomRecovered }),
        items: [
          {
            id: objective.id,
            label: toStoredText({ ref: messages.objective, params: { target, days: objective.windowDays } }),
            context: checkName
              ? toStoredText({
                  ref: messages.onCheck,
                  params: { system: systemName, check: checkName },
                })
              : toStoredText({ ref: messages.onSystem, params: { system: systemName } }),
            state: exhausted ? "failing" : "ok",
            facts,
          },
        ],
      },
    ],
    links: [
      catalogSystemStoryLink({ systemId: objective.systemId, role: "subject" }),
      {
        namespace: SLO_STORY_NAMESPACE,
        kindId: SLO_STORY_OBJECTIVE_KIND,
        label: toStoredText({ ref: messages.openObjective }),
        resourceType: sloResourceTypes.slo,
        resourceId: objective.id,
        role: "primary",
      },
    ],
  };
}

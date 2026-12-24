import { defineMessages, toStoredText, type MeasuredValue } from "@checkstack/common";
import { catalogSystemStoryLink } from "@checkstack/catalog-common";
import type { ProblemStoryInput, StoryFactInput } from "@checkstack/problems-common";
import {
  SLO_STORY_NAMESPACE,
  SLO_STORY_OBJECTIVE_KIND,
  pluginMetadata,
  sloResourceTypes,
} from "@checkstack/slo-common";

const messages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    breached:
      "{system} fell below its {target} availability goal ({availability} over {days} days)",
    breachedNoAvailability:
      "{system} used up the error budget of its {target} availability goal over {days} days",
    recovered: "{system} is back within its {target} availability goal over {days} days",
    symptom: "Error budget used up",
    symptomRecovered: "Downtime left again",
    objective: "{target} availability over {days} days",
    onSystem: "on {system}",
    factAvailability: "Availability",
    factBudget: "Error budget left",
    openObjective: "Open objective",
  },
});

/** A percentage with at most 3 decimals ("99.823%"). */
export function formatPercent(value: number): string {
  return `${Number(value.toFixed(3))}%`;
}

function percent(value: number): MeasuredValue {
  return { type: "number", value: Number(value.toFixed(3)), unit: "%" };
}

/** The plain-language story of one published budget evaluation. Pure. */
export function sloBreachProblemStory({
  objective,
  systemName,
  budgetRemainingPercent,
  availability,
}: {
  objective: { id: string; systemId: string; target: number; windowDays: number };
  systemName: string;
  budgetRemainingPercent: number;
  availability: number | null;
}): ProblemStoryInput {
  const exhausted = budgetRemainingPercent <= 0;
  const target = formatPercent(objective.target);
  const params = {
    system: systemName,
    target,
    days: objective.windowDays,
    availability: availability === null ? "" : formatPercent(availability),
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
      value: percent(availability),
      expected: `at least ${target}`,
      worseWhen: "lower",
    });
  }
  facts.push({
    field: toStoredText({ ref: messages.factBudget }),
    value: percent(budgetRemainingPercent),
    expected: "above 0%",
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
            context: toStoredText({ ref: messages.onSystem, params: { system: systemName } }),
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

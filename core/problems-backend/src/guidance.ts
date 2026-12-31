import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How an agent reads problems: list first, then open the permalink, and
 * explain recovering / flapping in the platform's own words.
 */
export function buildProblemsGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "problems",
      label: "Problems",
      body: [
        "A problem is a durable record of one thing going wrong (a failing health check, an anomaly, a missed SLO, a disconnected satellite, a phone provider that cannot place calls, ...). It keeps the evidence of what happened after the live data is gone, and every notification links to its permalink.",
        "To answer \"what is wrong\" or \"what happened last night\", call {{tool:problems.listProblems}}. Without arguments it returns the problems that are not over (open, recovering, flapping). For the past, pass states [\"closed\"] (or all four) and a since time. Narrow by kindIds from {{tool:problems.listProblemKinds}} and by systemIds (UUIDs from {{tool:catalog.listSystems}}, never names). An environmentId also includes problems not tied to an environment.",
        "Open one with {{tool:problems.getProblem}}: evidenceAtOpen is what was known when it started, evidenceAtClose when it ended, the events are the timeline, previousOccurrences are earlier problems of the same thing, and links are incidents the caller may read.",
        "A problem with backfilled true was already going on when Checkstack first saw it (for example a check that was already failing before the upgrade): its openedAt is when it was first seen, and it really started earlier at an unknown time. Say \"first seen at\" and \"for at least\", never \"opened at\" or \"started at\", for such a problem.",
        "Explain states plainly: Recovering means it passed again and closes after its recovery time unless it fails again (nobody is notified about a relapse). Flapping means it came back soon after closing; people got one flapping message and will get one recovered message once it has stayed healthy for the stable time.",
        "The list only contains problems this user may read; an empty list is not an all-clear for things they cannot see. Say what you checked.",
        "Problems are opened and closed by the plugins that detect them; there is no tool to close one by hand. To stop notifications, change the follow (or mute) instead.",
        "To do something automatically when a problem opens, escalates, flaps, recovers or closes, build an automation on the problem lifecycle triggers (automation.problem_opened, ..._escalated, ..._flapping, ..._recovered, ..._closed); the automation guidance explains their payload and filters.",
      ].join("\n\n"),
      tools: [
        "problems.listProblems",
        "problems.getProblem",
        "problems.listProblemKinds",
        "problems.getProblemCounts",
      ],
    },
  ];
}

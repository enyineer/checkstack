/** The report, the story and the messages of "Phone calls are not working". */
import type {
  ProblemNotifyContext,
  ProblemReportInput,
} from "@checkstack/problems-backend-api";
import {
  resolveStoredText,
  toStoredText,
  type StoredText,
} from "@checkstack/common";
import {
  severityImportance,
  type ProblemEvidenceOf,
  type ProblemKeyOf,
  type ProblemStoryInput,
  STORY_LIMITS,
  problemMessageStage,
} from "@checkstack/problems-common";
import {
  createPhoneProviderSubject,
  phoneProviderAlertType,
  phoneProviderCollapseKey,
  phoneProviderProblemMessages,
  phoneProviderTarget,
  type PhoneCheckStage,
  type phoneProviderProblem,
} from "@checkstack/voice-common";
import type { ProviderHealthState } from "./provider-health";

type Key = ProblemKeyOf<typeof phoneProviderProblem>;
type Evidence = ProblemEvidenceOf<typeof phoneProviderProblem>;

export const PHONE_PROVIDER_STORY_IDS = {
  group: "calls-not-possible",
  item: "phone-provider",
} as const;

/** What it means for the people who rely on it. */
export const PHONE_PROBLEM_IMPACT =
  "On-call alerts can't reach people by phone; other channels still work.";

const headlines: Record<
  PhoneCheckStage,
  keyof typeof phoneProviderProblemMessages
> = {
  setup: "headlineSetup",
  reach: "headlineReach",
  "sign-in": "headlineSignIn",
  call: "headlineCall",
};

/**
 * The sentences of `reason` that fit into a story fact, so the page never cuts
 * one off. The settings page and the technical details show all of it.
 */
export function wholeSentences(reason: string): string {
  let kept = "";
  for (const sentence of reason.split(/(?<=[.!?])\s+/)) {
    const next = kept === "" ? sentence : `${kept} ${sentence}`;
    // A first sentence that is too long on its own is cut by the platform.
    if (kept !== "" && next.length > STORY_LIMITS.factText) break;
    kept = next;
  }
  return kept;
}

export function buildPhoneProviderStory({
  providerId,
  providerName,
  stage,
  reason,
  failedAlertCalls,
}: {
  providerId: string;
  providerName: string;
  stage: PhoneCheckStage;
  reason: string;
  failedAlertCalls: number;
}): ProblemStoryInput {
  const m = phoneProviderProblemMessages;
  const text = (key: keyof typeof phoneProviderProblemMessages): StoredText =>
    toStoredText({ ref: m[key] });
  const link = {
    namespace: "voice",
    kindId: "provider-settings",
    label: text("linkSettings"),
    resourceType: "voice.provider",
    resourceId: providerId,
  };
  return {
    headline: text(headlines[stage]),
    findings: [
      {
        id: PHONE_PROVIDER_STORY_IDS.group,
        symptom: text("symptom"),
        items: [
          {
            id: PHONE_PROVIDER_STORY_IDS.item,
            label: toStoredText({
              ref: m.itemName,
              params: { name: providerName },
            }),
            context: text("itemContext"),
            state: "failing",
            facts: [
              { field: text("factReason"), value: wholeSentences(reason) },
              ...(failedAlertCalls === 0
                ? []
                : [
                    {
                      field: text("factFailedCalls"),
                      value: {
                        type: "number" as const,
                        value: failedAlertCalls,
                        unit: failedAlertCalls === 1 ? "call" : "calls",
                      },
                      worseWhen: "higher" as const,
                    },
                  ]),
            ],
          },
        ],
      },
    ],
    links: [
      { ...link, role: "subject" },
      { ...link, role: "primary" },
    ],
  };
}

/**
 * The report for one step. For a `clear`, `state` is what was known BEFORE it
 * worked again, so the closed problem still says what had gone wrong.
 */
export function buildPhoneProviderReport({
  providerId,
  providerName,
  condition,
  state,
  observedAt,
}: {
  providerId: string;
  providerName: string;
  condition: "bad" | "clear";
  state: ProviderHealthState;
  observedAt: Date;
}): ProblemReportInput<Key, Evidence> {
  const stage = state.stage ?? "setup";
  const reason = state.message ?? "";
  const failedAlertCalls = state.failedAlerts.length;
  const base = {
    key: { providerId },
    title: "Phone calls are not working",
    summary: `**${providerName}**: ${reason} ${PHONE_PROBLEM_IMPACT}`,
    evidence: { providerName, stage, reason, failedAlertCalls },
    observedAt,
  };
  return condition === "clear"
    ? {
        ...base,
        condition,
        summary: `**${providerName}** can place calls again.`,
      }
    : {
        ...base,
        condition,
        severity: "critical",
        story: buildPhoneProviderStory({
          providerId,
          providerName,
          stage,
          reason,
          failedAlertCalls,
        }),
      };
}

/** The `notifyFollowers` input for one message about the phone provider. */
export function buildPhoneProviderDispatch({
  context,
}: {
  context: ProblemNotifyContext<Key, Evidence>;
}) {
  const {
    message,
    problem,
    idempotencyKey,
    flapSummary,
    defaultFollowerUserIds,
  } = context;
  const recovered = message === "recovered";
  const title = recovered
    ? "Phone calls work again"
    : message === "flapping"
      ? "Phone calls keep failing"
      : message === "still-open"
        ? "Phone calls are still not working"
        : "Phone calls are not working";
  const { providerName, reason } = problem.evidenceLatest;
  const body = recovered
    ? `${providerName} can place calls again.${flapSummary ? ` It ${flapSummary}.` : ""}`
    : `${resolveStoredText(problem.story.headline)}. ${providerName}: ${reason} ${PHONE_PROBLEM_IMPACT}`;
  return {
    alertTypeId: phoneProviderAlertType.id,
    stage: problemMessageStage({ message }),
    about: [
      phoneProviderAlertType.about(phoneProviderTarget, problem.key.providerId),
    ],
    subjects: [
      createPhoneProviderSubject({
        id: problem.key.providerId,
        name: providerName,
      }),
    ],
    title,
    body,
    importance: recovered
      ? ("info" as const)
      : severityImportance({ severity: problem.severity }),
    collapseKey: phoneProviderCollapseKey(problem.key.providerId),
    action: { label: "View problem", url: problem.href },
    idempotencyKey,
    ...(defaultFollowerUserIds.length > 0 ? { defaultFollowerUserIds } : {}),
  };
}

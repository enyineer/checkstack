import { and, eq, gt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import { redactSecretsInText } from "@checkstack/automation-backend-api";
import type { ProblemKindHandle } from "@checkstack/problems-backend-api";
import { countLabel, toStoredText } from "@checkstack/common";
import { automationRunStoryLink } from "@checkstack/automation-common";
import type {
  ProblemEvidenceOf,
  ProblemKeyOf,
  ProblemStoryInput,
} from "@checkstack/problems-common";
import {
  WEBHOOK_FAILURE_THRESHOLD,
  webhookEndpointOf,
  webhookProblemMessages,
  type webhookDeliveryProblem,
} from "@checkstack/integration-webhook-common";
import * as schema from "./schema";

type Key = ProblemKeyOf<typeof webhookDeliveryProblem>;
type Evidence = ProblemEvidenceOf<typeof webhookDeliveryProblem>;
export type WebhookDeliveryProblems = ProblemKindHandle<Key, Evidence>;

/** Longest error text kept as evidence. */
const MAX_ERROR_LENGTH = 300;

export interface FailureRecord {
  endpoint: string;
  status: number | null;
  error: string;
  automationId: string;
  runId: string;
  at: Date;
}

/**
 * The consecutive-failure streak per endpoint. Must be SHARED by every pod (a
 * streak spans deliveries run on different pods), so production uses
 * {@link createPostgresEndpointHealthStore}.
 */
export interface EndpointHealthStore {
  /** Count one more failure in a row; returns the streak including it. */
  recordFailure(record: FailureRecord): Promise<{ consecutiveFailures: number }>;
  /** End the streak; `wasFailing` when there was one. */
  recordSuccess(args: { endpoint: string; at: Date }): Promise<{ wasFailing: boolean }>;
}

/**
 * Postgres store: one atomic upsert per failure (`+ 1` in the statement, so
 * concurrent failures on N pods never lose a count) and one conditional reset
 * per success (only a row with a streak is touched, so the common healthy path
 * writes nothing).
 */
export function createPostgresEndpointHealthStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): EndpointHealthStore {
  const table = schema.webhookEndpointHealth;
  return {
    recordFailure: async (record) => {
      const [row] = await failureUpsert({ db, record }).returning({
        consecutiveFailures: table.consecutiveFailures,
      });
      return { consecutiveFailures: row?.consecutiveFailures ?? 1 };
    },
    recordSuccess: async ({ endpoint, at }) => {
      const rows = await successReset({ db, endpoint, at }).returning({ endpoint: table.endpoint });
      return { wasFailing: rows.length > 0 };
    },
  };
}

/** The atomic failure upsert (exported for the statement-shape test). */
export function failureUpsert({
  db,
  record,
}: {
  db: SafeDatabase<typeof schema>;
  record: FailureRecord;
}) {
  const table = schema.webhookEndpointHealth;
  return db
    .insert(table)
    .values({
      endpoint: record.endpoint,
      consecutiveFailures: 1,
      lastStatus: record.status,
      lastError: record.error,
      lastAutomationId: record.automationId,
      lastRunId: record.runId,
      updatedAt: record.at,
    })
    .onConflictDoUpdate({
      target: table.endpoint,
      set: {
        consecutiveFailures: sql`${table.consecutiveFailures} + 1`,
        lastStatus: record.status,
        lastError: record.error,
        lastAutomationId: record.automationId,
        lastRunId: record.runId,
        updatedAt: record.at,
      },
    });
}

/** The conditional success reset (exported for the statement-shape test). */
export function successReset({
  db,
  endpoint,
  at,
}: {
  db: SafeDatabase<typeof schema>;
  endpoint: string;
  at: Date;
}) {
  const table = schema.webhookEndpointHealth;
  return db
    .update(table)
    .set({ consecutiveFailures: 0, updatedAt: at })
    .where(and(eq(table.endpoint, endpoint), gt(table.consecutiveFailures, 0)));
}

/** One delivery's outcome, as the send action saw it. */
export type DeliveryOutcome =
  | { ok: true; status: number }
  | { ok: false; status: number | null; error: string };

/**
 * Error text safe to keep as evidence: the full URL (whose path or query may
 * carry a token) is shortened to its endpoint, credentials are removed, and
 * the text is truncated.
 */
export function evidenceError({
  error,
  url,
  endpoint,
  secrets,
}: {
  error: string;
  url: string;
  endpoint: string;
  secrets: ReadonlyArray<string | undefined>;
}): string {
  const withoutUrl = error.split(url).join(endpoint);
  const redacted = redactSecretsInText({ text: withoutUrl, secrets });
  return redacted.length > MAX_ERROR_LENGTH
    ? `${redacted.slice(0, MAX_ERROR_LENGTH - 1)}…`
    : redacted;
}

/** Stable ids of the "Webhook deliveries failing" story. */
export const WEBHOOK_STORY_GROUP_ID = "deliveries";

/** What the receiver answered, in words (the raw status stays in the evidence). */
export function describeLastResponse({ status }: { status: number | null }): string {
  if (status === null) return "No response (timeout or connection error)";
  if (status >= 500) return `HTTP ${status} (the receiver had an error)`;
  if (status >= 400) return `HTTP ${status} (the receiver rejected the request)`;
  return `HTTP ${status}`;
}

/**
 * The plain-language story of a failing endpoint: the endpoint and the streak
 * in the headline, one finding (the endpoint) with the last response and error,
 * and a link to the last failed run.
 */
export function buildWebhookDeliveryStory({
  endpoint,
  failing,
  consecutiveFailures,
  lastStatus,
  lastError,
  automationId,
  runId,
}: {
  endpoint: string;
  failing: boolean;
  consecutiveFailures: number;
  lastStatus: number | null;
  lastError: string | null;
  automationId: string | null;
  runId: string | null;
}): ProblemStoryInput {
  const m = webhookProblemMessages;
  const quoted = `'${endpoint}'`;
  return {
    headline: failing
      ? toStoredText({
          ref: m.headline,
          params: { endpoint: quoted, times: countLabel({ count: consecutiveFailures, singular: "time" }) },
        })
      : toStoredText({ ref: m.headlineRecovered, params: { endpoint: quoted } }),
    findings: [
      {
        id: WEBHOOK_STORY_GROUP_ID,
        symptom: toStoredText({ ref: failing ? m.symptom : m.symptomRecovered }),
        items: [
          {
            id: endpoint,
            label: toStoredText({ ref: m.itemEndpoint, params: { endpoint } }),
            context: toStoredText({ ref: m.itemContext }),
            state: failing ? "failing" : "ok",
            facts: failing
              ? [
                  {
                    field: toStoredText({ ref: m.factFailedInARow }),
                    value: String(consecutiveFailures),
                  },
                  {
                    field: toStoredText({ ref: m.factLastResponse }),
                    value: describeLastResponse({ status: lastStatus }),
                  },
                  ...(lastError
                    ? [
                        {
                          field: toStoredText({ ref: m.factLastError }),
                          value: lastError.slice(0, 200),
                        },
                      ]
                    : []),
                ]
              : [],
          },
        ],
      },
    ],
    links:
      automationId && runId
        ? [{ ...automationRunStoryLink({ automationId, runId, role: "primary" }), label: toStoredText({ ref: m.linkOpenRun }) }]
        : [],
  };
}

/**
 * Turns delivery outcomes into "Webhook deliveries failing" reports: `bad`
 * from the {@link WEBHOOK_FAILURE_THRESHOLD}th failure in a row on (and for
 * every further failure, so the evidence stays current), `clear` on the first
 * success after a streak. Best-effort: it never throws, so a store or problems
 * outage can never fail a delivery.
 */
export function createDeliveryHealthTracker({
  store,
  problems,
  logger,
}: {
  store: EndpointHealthStore;
  problems: WebhookDeliveryProblems;
  logger: Pick<Logger, "warn">;
}) {
  return {
    observe: async ({
      url,
      outcome,
      automationId,
      runId,
      secrets,
      at = new Date(),
    }: {
      url: string;
      outcome: DeliveryOutcome;
      automationId: string;
      runId: string;
      /** Credentials of the request, removed from any error text. */
      secrets: ReadonlyArray<string | undefined>;
      at?: Date;
    }): Promise<void> => {
      const endpoint = webhookEndpointOf({ url });
      if (!endpoint) return;
      try {
        if (outcome.ok) {
          const { wasFailing } = await store.recordSuccess({ endpoint, at });
          if (!wasFailing) return;
          await problems.report({
            key: { endpoint },
            condition: "clear",
            title: `Webhook deliveries to ${endpoint} are failing`,
            evidence: {
              endpoint,
              lastStatus: outcome.status,
              consecutiveFailures: 0,
              lastError: null,
              automationId,
              runId,
            },
            story: buildWebhookDeliveryStory({
              endpoint,
              failing: false,
              consecutiveFailures: 0,
              lastStatus: outcome.status,
              lastError: null,
              automationId,
              runId,
            }),
            observedAt: at,
          });
          return;
        }
        const error = evidenceError({ error: outcome.error, url, endpoint, secrets });
        const { consecutiveFailures } = await store.recordFailure({
          endpoint,
          status: outcome.status,
          error,
          automationId,
          runId,
          at,
        });
        if (consecutiveFailures < WEBHOOK_FAILURE_THRESHOLD) return;
        await problems.report({
          key: { endpoint },
          condition: "bad",
          severity: "error",
          title: `Webhook deliveries to ${endpoint} are failing`,
          summary:
            `The last ${consecutiveFailures} webhook deliveries to **${endpoint}** failed` +
            (outcome.status === null ? "" : ` (last status ${outcome.status})`) +
            `: ${error}. Automations sending to it are not reaching the receiver.`,
          evidence: {
            endpoint,
            lastStatus: outcome.status,
            consecutiveFailures,
            lastError: error,
            automationId,
            runId,
          },
          story: buildWebhookDeliveryStory({
            endpoint,
            failing: true,
            consecutiveFailures,
            lastStatus: outcome.status,
            lastError: error,
            automationId,
            runId,
          }),
          observedAt: at,
        });
      } catch (error) {
        logger.warn(
          `[integration-webhook] recording the delivery health of ${endpoint} failed: ${extractErrorMessage(error)}`,
        );
      }
    },
  };
}

export type DeliveryHealthTracker = ReturnType<typeof createDeliveryHealthTracker>;

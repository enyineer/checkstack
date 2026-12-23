import { z } from "zod";
import { resolveRoute, Versioned } from "@checkstack/common";
import {
  createAlertTypeFactory,
  createCollapseKeyBuilder,
  createSubjectKindBuilder,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { defineProblemKind } from "@checkstack/problems-common";
import { pluginMetadata } from "./plugin-metadata";
import { automationAccess, automationResourceTypes } from "./access";
import { automationRoutes } from "./routes";

/** Longest user key of an automation problem ("db-latency", "system:<id>:<env>"). */
export const AUTOMATION_PROBLEM_KEY_MAX = 200;

/**
 * "Automation failing": the newest run of an automation failed. Opens on a
 * failed run, closes at the next successful run (cancelled and skipped runs
 * change nothing). Readers of the automation see it; its managers hear about
 * it without a follow.
 */
export const automationRunFailingProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "run-failing",
  label: "Automation failing",
  description: "The latest run of an automation failed.",
  icon: "Workflow",
  key: new Versioned({ version: 1, schema: z.object({ automationId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    automationName: z.string(),
    runId: z.string(),
    /** The run's (masked) error, truncated. */
    error: z.string().nullable(),
    /** The trigger event that started the failing run. */
    triggerEventId: z.string().nullable(),
  }) }),
  gate: {
    by: "resource",
    resourceType: automationResourceTypes.automation,
    rule: automationAccess.read,
  },
  gateId: (key) => key.automationId,
  recovery: { defaultMs: 0 },
});

/**
 * "Automation needs attention": a stored automation refers to something that
 * can never resolve (a field a trigger no longer has, a removed trigger or
 * action), so it never fires or fails every run. Checked at boot and at every
 * save with the validator the editor uses; opens while the definition is
 * broken and closes when it is fixed or deleted.
 */
export const automationDefinitionBrokenProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "definition-broken",
  label: "Automation needs attention",
  description: "A stored automation refers to something that does not exist, so it cannot run as written.",
  icon: "CircleExclamationPoint",
  key: new Versioned({ version: 1, schema: z.object({ automationId: z.string() }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    automationName: z.string(),
    /** One plain sentence per thing that is wrong, with where it is. */
    reasons: z.array(z.string()),
  }) }),
  gate: {
    by: "resource",
    resourceType: automationResourceTypes.automation,
    rule: automationAccess.read,
  },
  gateId: (key) => key.automationId,
  recovery: { defaultMs: 0 },
});

/**
 * Problems an automation opens and closes itself with the "Open problem" and
 * "Close problem" actions. One thread per automation and key; the key is
 * derived from the system and environment when the step leaves it empty, so
 * an "open" run and a later "close" run of the same system meet the same
 * problem. Readers of the automation see it (on the system's page too when a
 * system is set).
 */
export const automationProblem = defineProblemKind({
  plugin: pluginMetadata,
  localId: "problem",
  label: "Automation problem",
  description: "A problem an automation opened with the Open problem action.",
  icon: "CircleExclamationPoint",
  key: new Versioned({ version: 1, schema: z.object({
    automationId: z.string(),
    key: z.string().min(1).max(AUTOMATION_PROBLEM_KEY_MAX),
    systemId: z.string().nullable(),
    environmentId: z.string().nullable(),
  }) }),
  evidence: new Versioned({ version: 1, schema: z.object({
    automationName: z.string(),
    runId: z.string(),
    /** Free-form facts the step attached (rendered as a table). */
    facts: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  }) }),
  gate: {
    by: "resource",
    resourceType: automationResourceTypes.automation,
    rule: automationAccess.read,
  },
  gateId: (key) => key.automationId,
  systemId: (key) => key.systemId,
  recovery: { defaultMs: 0 },
});

/**
 * The user key of an automation problem: the explicit key, else derived from
 * the system and environment (`system:<id>[:<env>]`), else `default`.
 */
export function deriveAutomationProblemKey({
  key,
  systemId,
  environmentId,
}: {
  key?: string | null;
  systemId?: string | null;
  environmentId?: string | null;
}): string {
  const explicit = key?.trim();
  if (explicit) return explicit;
  if (systemId) return environmentId ? `system:${systemId}:${environmentId}` : `system:${systemId}`;
  return "default";
}

/** An automation as a followable notification resource. */
export interface AutomationFollowResource {
  automationId: string;
  name: string;
}

/** Automations as a follow target (problems an automation raises are about it). */
export const automationTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "automation",
  resourceKind: "automation",
  keyOf: ({ automationId }: AutomationFollowResource) => automationId,
  labelOf: ({ name }) => name,
  linkOf: (automationId) => resolveRoute(automationRoutes.routes.edit, { automationId }),
});

const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

/** Messages of both automation problem kinds. */
export const automationProblemsAlertType = defineAlertType({
  localId: "problems",
  about: [automationTarget],
  display: {
    title: "Automation problems",
    description: "An automation failing, and problems automations open and close.",
    iconName: "Workflow",
  },
});

/** Names the automation a notification is about. */
export const createAutomationSubject = createSubjectKindBuilder(pluginMetadata, "automation");

/** One thread per automation problem. */
export const automationProblemCollapseKey = createCollapseKeyBuilder(pluginMetadata, "problem");

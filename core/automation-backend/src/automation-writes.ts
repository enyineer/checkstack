/**
 * The ONE write path for automations.
 *
 * The RPC router (`createAutomation` / `updateAutomation` / `deleteAutomation`)
 * and the GitOps `Automation` kind both call these functions, so the shared
 * validation (action-config validation against the action registry, run-as
 * application existence) and every side effect of the decorated store
 * (action-config secret extraction / pruning, outcome-latch cleanup, problem
 * removal on delete) are identical for both. Caller-specific checks stay with
 * the caller and run through the `authorize` hook: the router's bind authority,
 * secret-reference and target-readability RLAC (they depend on the calling
 * user), GitOps' upgrade warnings and provenance ownership.
 */
import { ZodError } from "zod";
import {
  emitResourceLifecycle,
  type EmitHookFn,
} from "@checkstack/backend-api";
import { isRuleGranted, type AccessRule, type InferClient } from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import {
  automationResourceTypes,
  type Automation,
  type AutomationDefinition,
} from "@checkstack/automation-common";

import type {
  AutomationCreateRecord,
  AutomationStore,
  AutomationUpdateRecord,
} from "./automation-store";
import { ActionSecretError } from "./action-config-secrets";
import {
  collectDefinitionIssues,
  formatDefinitionIssues,
  withoutKnownIssues,
  type DefinitionIssue,
  type ValidateDefinitionDeps,
} from "./validate-definition";
import { collectReferenceIssues, type ReferenceIssues } from "./reference-validation";
import type { TriggerRegistry } from "./trigger-registry";
import type { ActionRegistry } from "./action-registry";
import { providerStepsOf } from "./action-steps";
import { definitionsEqual } from "./write-access";

type AuthClient = Pick<InferClient<typeof AuthApi>, "enrichApplicationPrincipal">;

/** The service account an automation runs as, as the auth plugin reports it. */
export type RunAsApplication = NonNullable<
  Awaited<ReturnType<AuthClient["enrichApplicationPrincipal"]>>
>;

/**
 * A draft the shared write path rejects. Callers map it to their own error
 * surface (the router to `BAD_REQUEST`, GitOps to a failed reconcile).
 */
export class AutomationWriteError extends Error {
  readonly issues: DefinitionIssue[];
  constructor({ message, issues = [] }: { message: string; issues?: DefinitionIssue[] }) {
    super(message);
    this.name = "AutomationWriteError";
    this.issues = issues;
  }
}

/** A stored automation, and what its author should look at. */
export interface AutomationWritten {
  automation: Automation;
  /** Problems the write introduced that do not block it (see reference-validation.ts). */
  warnings: DefinitionIssue[];
}

export interface AutomationWrites {
  /** Every problem the shared validation finds in a draft, without writing. */
  collectIssues(args: {
    definition: AutomationDefinition;
    runAs: string | null;
    /** An automation this draft replaces: an unchanged definition is not re-checked. */
    existingId?: string;
  }): Promise<DefinitionIssue[]>;

  create(args: {
    input: AutomationCreateRecord;
    /** Caller-specific checks, after the shared validation, before the write. */
    authorize?: (args: { runAsApplication: RunAsApplication | undefined }) => Promise<void>;
  }): Promise<AutomationWritten>;

  /** `undefined` when no automation has the id. */
  update(args: {
    input: AutomationUpdateRecord;
    authorize?: (args: {
      existing: Automation;
      definitionChanged: boolean;
      runAsApplication: RunAsApplication | undefined;
    }) => Promise<void>;
  }): Promise<AutomationWritten | undefined>;

  /**
   * Delete an automation. `onlyIfManagedBy` leaves a row alone unless it still
   * carries that origin marker (GitOps never deletes a row an operator took
   * over). Returns whether a row was deleted.
   */
  delete(args: { id: string; onlyIfManagedBy?: string }): Promise<boolean>;

  /**
   * Enable or disable an automation. `undefined` when no automation has the
   * id. Announces an update only when the status actually changed.
   */
  toggle(args: { id: string; enabled: boolean }): Promise<Automation | undefined>;
}

/** The fields of an update a caller set, for the lifecycle announcement. */
const UPDATE_FIELDS = [
  "name",
  "description",
  "group",
  "status",
  "definition",
  "runAs",
  "managedBy",
] as const;

function missingRunAsMessage(runAs: string): string {
  return `Service account "${runAs}" does not exist.`;
}

/**
 * The triggers whose events the service account may not receive, and the steps
 * it may not run. Such a trigger would never start a run and such a step would
 * always fail, so a save does not add one.
 */
function runAsRuleIssues({
  definition,
  runAs,
  triggerRegistry,
  actionRegistry,
}: {
  definition: AutomationDefinition;
  runAs: RunAsApplication | undefined;
  triggerRegistry: Pick<TriggerRegistry, "getTrigger">;
  actionRegistry: Pick<ActionRegistry, "getAction">;
}): DefinitionIssue[] {
  if (!runAs) return [];
  const issueFor = ({
    rules,
    path,
    subject,
  }: {
    rules: ReadonlyArray<AccessRule | string> | undefined;
    path: DefinitionIssue["path"];
    subject: string;
  }): DefinitionIssue[] => {
    const missing = (rules ?? [])
      .map((rule) => (typeof rule === "string" ? rule : rule.qualifiedId))
      .filter((rule) => !isRuleGranted({ granted: runAs.accessRules, rule }));
    if (missing.length === 0) return [];
    return [
      {
        path,
        message: `Service account "${runAs.name}" may not ${subject}: it lacks the permission ${missing.join(", ")}. Add it to a role of the service account, or pick another account to run as.`,
      },
    ];
  };
  return [
    ...definition.triggers.flatMap(({ event }, index) =>
      issueFor({
        rules: triggerRegistry.getTrigger(event)?.requiredAccessRules,
        path: ["triggers", index, "event"],
        subject: `receive "${event}"`,
      }),
    ),
    ...providerStepsOf({ actions: definition.actions }).flatMap(({ actionId, path }) =>
      issueFor({
        rules: actionRegistry.getAction(actionId)?.requiredAccessRules,
        path: [...path, "action"],
        subject: `run "${actionId}"`,
      }),
    ),
  ];
}

/** Store errors that mean "the draft is invalid" become write errors. */
function mapStoreError(error: unknown): unknown {
  if (error instanceof ZodError) {
    return new AutomationWriteError({
      message: `Invalid automation definition: ${error.message}`,
    });
  }
  if (error instanceof ActionSecretError) {
    return new AutomationWriteError({ message: error.message });
  }
  return error;
}

export function createAutomationWrites({
  automationStore,
  registries,
  authClient,
  emitHook,
}: {
  /** The DECORATED store (secrets, latch cleanup, problem removal). */
  automationStore: AutomationStore;
  /** What a definition is checked against (see `collectDefinitionIssues`). */
  registries: Omit<ValidateDefinitionDeps, "connectionLookup">;
  /** Trusted service client, used to check that a run-as application exists. */
  authClient: AuthClient;
  /**
   * Announces each committed write as `core.resource.*`. Every write path
   * (RPC, AI, GitOps, templates) goes through here, so the announcement
   * cannot be forgotten by one of them.
   */
  emitHook: EmitHookFn;
}): AutomationWrites {
  const { triggerRegistry, actionRegistry } = registries;

  // The SAME checks the editor and the AI dry run show (`validateDefinition`),
  // so an API / SDK / GitOps write cannot store what the editor refuses.
  const problemsOf = async ({
    definition,
    stored,
  }: {
    definition: AutomationDefinition;
    stored: AutomationDefinition | undefined;
  }): Promise<ReferenceIssues> => ({
    errors: await collectDefinitionIssues(definition, {
      ...registries,
      storedActions: stored?.actions,
    }),
    warnings: collectReferenceIssues({ definition, ...registries }).warnings,
  });

  /**
   * The problems a write introduces. What the stored definition already has is
   * left out: an automation saved before a check existed (or whose plugin is
   * gone) stays editable, it just cannot gain a new problem.
   */
  const newProblems = async ({
    definition,
    stored,
  }: {
    definition: AutomationDefinition;
    stored: AutomationDefinition | undefined;
  }): Promise<ReferenceIssues> => {
    const next = await problemsOf({ definition, stored });
    if (!stored) return next;
    const before = await problemsOf({ definition: stored, stored });
    return {
      errors: withoutKnownIssues({ issues: next.errors, known: before.errors }),
      warnings: withoutKnownIssues({ issues: next.warnings, known: before.warnings }),
    };
  };

  /**
   * The {@link runAsRuleIssues} a write introduces, by its definition or by
   * its service account. What the stored automation already has is left out.
   */
  const newRuleIssues = async ({
    definition,
    runAs,
    stored,
  }: {
    definition: AutomationDefinition;
    runAs: RunAsApplication | undefined;
    stored: Automation | undefined;
  }): Promise<DefinitionIssue[]> => {
    const issues = runAsRuleIssues({ definition, runAs, triggerRegistry, actionRegistry });
    if (issues.length === 0 || !stored?.runAs) return issues;
    const known = runAsRuleIssues({
      definition: stored.definition,
      runAs:
        stored.runAs === runAs?.id ? runAs : await findRunAs(stored.runAs),
      triggerRegistry,
      actionRegistry,
    });
    return withoutKnownIssues({ issues, known });
  };

  const assertRunAsAllowed = async (
    args: Parameters<typeof newRuleIssues>[0],
  ): Promise<void> => {
    const issues = await newRuleIssues(args);
    if (issues.length === 0) return;
    throw new AutomationWriteError({
      message: formatDefinitionIssues(issues),
      issues,
    });
  };

  /** Throws when the write introduces an error; returns its warnings. */
  const assertDefinitionValid = async (args: {
    definition: AutomationDefinition;
    stored: AutomationDefinition | undefined;
  }): Promise<DefinitionIssue[]> => {
    const { errors, warnings } = await newProblems(args);
    if (errors.length > 0) {
      throw new AutomationWriteError({
        message: `Invalid automation definition: ${formatDefinitionIssues(errors)}`,
        issues: errors,
      });
    }
    return warnings;
  };

  const findRunAs = async (runAs: string): Promise<RunAsApplication | undefined> =>
    (await authClient.enrichApplicationPrincipal({ applicationId: runAs })) ?? undefined;

  const requireRunAs = async (runAs: string): Promise<RunAsApplication> => {
    const application = await findRunAs(runAs);
    if (!application) {
      throw new AutomationWriteError({ message: missingRunAsMessage(runAs) });
    }
    return application;
  };

  return {
    async collectIssues({ definition, runAs, existingId }) {
      const existing = existingId
        ? await automationStore.getById(existingId)
        : undefined;
      const definitionChanged =
        !existing || !definitionsEqual({ a: definition, b: existing.definition });
      const problems = definitionChanged
        ? await newProblems({ definition, stored: existing?.definition })
        : undefined;
      const issues = problems?.errors ?? [];
      if (runAs === null) return issues;
      const application = await findRunAs(runAs);
      if (!application) {
        return [...issues, { path: ["runAs"], message: missingRunAsMessage(runAs) }];
      }
      return [
        ...issues,
        ...(await newRuleIssues({
          definition,
          runAs: application,
          stored: existing,
        })),
      ];
    },

    async create({ input, authorize }) {
      const warnings = await assertDefinitionValid({
        definition: input.definition,
        stored: undefined,
      });
      const runAsApplication =
        input.runAs === null ? undefined : await requireRunAs(input.runAs);
      await assertRunAsAllowed({
        definition: input.definition,
        runAs: runAsApplication,
        stored: undefined,
      });
      await authorize?.({ runAsApplication });
      // The lifecycle event is an outbox hook recorded THROUGH the store's
      // transaction (`onWritten`), so it commits or rolls back with the row.
      try {
        const automation = await automationStore.create(input, {
          onWritten: ({ tx, automation }) =>
            emitResourceLifecycle({
              emitHook,
              event: "created",
              resourceType: automationResourceTypes.automation,
              ids: [automation.id],
              tx,
            }),
        });
        return { automation, warnings };
      } catch (error) {
        throw mapStoreError(error);
      }
    },

    async update({ input, authorize }) {
      const existing = await automationStore.getById(input.id);
      if (!existing) return;
      const definitionChanged =
        input.definition !== undefined &&
        !definitionsEqual({ a: input.definition, b: existing.definition });
      // Only a changed definition is re-checked: a stored config that went
      // stale must not block a rename or a run-as change.
      const warnings =
        input.definition !== undefined && definitionChanged
          ? await assertDefinitionValid({
              definition: input.definition,
              stored: existing.definition,
            })
          : [];
      const runAsApplication =
        typeof input.runAs === "string" ? await requireRunAs(input.runAs) : undefined;
      if (definitionChanged || runAsApplication) {
        await assertRunAsAllowed({
          definition: input.definition ?? existing.definition,
          runAs:
            runAsApplication ??
            (existing.runAs ? await findRunAs(existing.runAs) : undefined),
          stored: existing,
        });
      }
      await authorize?.({ existing, definitionChanged, runAsApplication });
      try {
        const automation = await automationStore.update(input, {
          onWritten: ({ tx, automation }) =>
            emitResourceLifecycle({
              emitHook,
              event: "updated",
              resourceType: automationResourceTypes.automation,
              ids: [automation.id],
              changedFields: UPDATE_FIELDS.filter((field) => input[field] !== undefined),
              tx,
            }),
        });
        return automation ? { automation, warnings } : undefined;
      } catch (error) {
        throw mapStoreError(error);
      }
    },

    async delete({ id, onlyIfManagedBy }) {
      const existing = await automationStore.getById(id);
      if (!existing) return false;
      if (onlyIfManagedBy !== undefined && existing.managedBy !== onlyIfManagedBy) {
        return false;
      }
      await automationStore.delete(id, {
        onRemoved: ({ tx }) =>
          emitResourceLifecycle({
            emitHook,
            event: "deleted",
            resourceType: automationResourceTypes.automation,
            ids: [id],
            tx,
          }),
      });
      return true;
    },

    async toggle({ id, enabled }) {
      const existing = await automationStore.getById(id);
      if (!existing) return;
      return automationStore.toggle(id, enabled, {
        // Announces an update only when the status actually changed.
        onWritten: async ({ tx, automation }) => {
          if (automation.status === existing.status) return;
          await emitResourceLifecycle({
            emitHook,
            event: "updated",
            resourceType: automationResourceTypes.automation,
            ids: [id],
            changedFields: ["status"],
            tx,
          });
        },
      });
    },
  };
}

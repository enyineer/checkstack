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
import type { InferClient } from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import {
  automationResourceTypes,
  type Automation,
  type AutomationDefinition,
} from "@checkstack/automation-common";

import type { ActionRegistry } from "./action-registry";
import type {
  AutomationCreateRecord,
  AutomationStore,
  AutomationUpdateRecord,
} from "./automation-store";
import { ActionSecretError } from "./action-config-secrets";
import {
  collectActionConfigIssues,
  formatDefinitionIssues,
  type DefinitionIssue,
} from "./validate-definition";
import { definitionsEqual } from "./write-access";
import { collectTriggerEventIdAliasIssues } from "./migration/trigger-event-id-alias";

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
  }): Promise<Automation>;

  /** `undefined` when no automation has the id. */
  update(args: {
    input: AutomationUpdateRecord;
    authorize?: (args: {
      existing: Automation;
      definitionChanged: boolean;
      runAsApplication: RunAsApplication | undefined;
    }) => Promise<void>;
  }): Promise<Automation | undefined>;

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
  actionRegistry,
  authClient,
  emitHook,
}: {
  /** The DECORATED store (secrets, latch cleanup, problem removal). */
  automationStore: AutomationStore;
  actionRegistry: Pick<ActionRegistry, "getAction">;
  /** Trusted service client, used to check that a run-as application exists. */
  authClient: AuthClient;
  /**
   * Announces each committed write as `core.resource.*`. Every write path
   * (RPC, AI, GitOps, templates) goes through here, so the announcement
   * cannot be forgotten by one of them.
   */
  emitHook: EmitHookFn;
}): AutomationWrites {

  // The removed `trigger.eventId` scope alias can never be stored again: an
  // API / SDK / MCP write is rejected here, and GitOps upgrades it to
  // `trigger.event` before it reaches this point.
  const actionConfigIssues = async ({
    definition,
    stored,
  }: {
    definition: AutomationDefinition;
    stored?: AutomationDefinition;
  }): Promise<DefinitionIssue[]> => [
    ...collectTriggerEventIdAliasIssues(definition),
    ...(await collectActionConfigIssues({
      actions: definition.actions,
      storedActions: stored?.actions,
      actionRegistry,
    })),
  ];

  const assertActionConfigsValid = async ({
    definition,
    stored,
  }: {
    definition: AutomationDefinition;
    stored?: AutomationDefinition;
  }) => {
    const issues = await actionConfigIssues({ definition, stored });
    if (issues.length > 0) {
      throw new AutomationWriteError({
        message: `Invalid automation definition: ${formatDefinitionIssues(issues)}`,
        issues,
      });
    }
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
      const issues = definitionChanged
        ? await actionConfigIssues({ definition, stored: existing?.definition })
        : [];
      if (runAs !== null && !(await findRunAs(runAs))) {
        issues.push({ path: ["runAs"], message: missingRunAsMessage(runAs) });
      }
      return issues;
    },

    async create({ input, authorize }) {
      await assertActionConfigsValid({ definition: input.definition });
      const runAsApplication =
        input.runAs === null ? undefined : await requireRunAs(input.runAs);
      await authorize?.({ runAsApplication });
      // The lifecycle event is an outbox hook recorded THROUGH the store's
      // transaction (`onWritten`), so it commits or rolls back with the row.
      try {
        return await automationStore.create(input, {
          onWritten: ({ tx, automation }) =>
            emitResourceLifecycle({
              emitHook,
              event: "created",
              resourceType: automationResourceTypes.automation,
              ids: [automation.id],
              tx,
            }),
        });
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
      if (input.definition !== undefined && definitionChanged) {
        await assertActionConfigsValid({
          definition: input.definition,
          stored: existing.definition,
        });
      }
      const runAsApplication =
        typeof input.runAs === "string" ? await requireRunAs(input.runAs) : undefined;
      await authorize?.({ existing, definitionChanged, runAsApplication });
      try {
        return await automationStore.update(input, {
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

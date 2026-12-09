/**
 * oRPC router for the Automation backend.
 *
 * Implements every procedure declared in `automationContract`
 * (`@checkstack/automation-common`). Auth + access checks are wired up via
 * `autoAuthMiddleware` driven by the contract's `meta.userType` /
 * `meta.access`.
 */
import { implement, ORPCError } from "@orpc/server";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { SafeDatabase, Logger, RpcClient } from "@checkstack/backend-api";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  resolveActor,
  type RpcContext,
} from "@checkstack/backend-api";
import { AuthApi, isApplicationBindable } from "@checkstack/auth-common";
import type { SignalService } from "@checkstack/signal-common";
import { extractErrorMessage } from "@checkstack/common";
import {
  AUTOMATION_DEFINITION_CHANGED,
  AUTOMATION_RUN_COMPLETED,
  automationContract,
  type Automation,
  type AutomationArtifact,
  type AutomationRun,
  type AutomationRunStep,
  type RunStatus,
  RunStatusSchema,
  sampleEventPayload,
  type TriggerInfo,
} from "@checkstack/automation-common";
import {
  evaluateBoolean,
  parseCondition,
  parseTemplate,
  render,
  TemplateError,
} from "@checkstack/template-engine";
import { ZodError } from "zod";

import type { ActionRegistry } from "./action-registry";
import type { ArtifactTypeRegistry } from "./artifact-type-registry";
import type { TriggerRegistry } from "./trigger-registry";
import type { AutomationTemplateRegistry } from "./template-registry";
import type { AutomationStore } from "./automation-store";
import { dispatchTrigger } from "./dispatch/engine";
import type { DispatchDeps } from "./dispatch/types";
import { collectDefinitionIssues } from "./validate-definition";
import {
  resolveResolutionRootFromStore,
  resolveScriptPackagesDir,
} from "@checkstack/script-packages-backend";
import { runScriptTest } from "./script-test";
import { runStepTest } from "./step-test";
import { explainRun } from "./explain/explain-run";
import { checkEvent } from "./explain/check-event";
import {
  exampleScopeFromRun,
  exampleScopeFromSample,
} from "./explain/example-scope";
import { deriveTriggerId } from "./dispatch/trigger-subscriber";
import { buildReplayArtifacts, buildReplayContext } from "./script-test-replay";
import * as schema from "./schema";
import {
  collectReadableSystemRuns,
  groupRunsByAutomation,
} from "./system-runs.logic";
import {
  definitionsEqual,
  resolveAutomationSecretReferenceAccess,
  resolveRunAsToRecheck,
} from "./write-access";

interface RouterDeps {
  db: SafeDatabase<typeof schema>;
  automationStore: AutomationStore;
  triggerRegistry: TriggerRegistry;
  actionRegistry: ActionRegistry;
  artifactTypeRegistry: ArtifactTypeRegistry;
  templateRegistry: AutomationTemplateRegistry;
  dispatchDeps: DispatchDeps;
  signalService: SignalService;
  logger: Logger;
  /**
   * Trusted service client, used ONLY to resolve a candidate `runAs`
   * application's live access rules for the bind-authority check below. This
   * is an S2S read of the app's rules, not an automation action.
   */
  rpcClient: RpcClient;
}

/**
 * Map a `automation_runs` row to the wire `AutomationRun`.
 */
function mapRunRow(
  row: typeof schema.automationRuns.$inferSelect,
): AutomationRun {
  return {
    id: row.id,
    automationId: row.automationId,
    triggerId: row.triggerId,
    triggerEventId: row.triggerEventId,
    triggerPayload: row.triggerPayload,
    contextKey: row.contextKey,
    status: row.status as AutomationRun["status"],
    errorMessage: row.errorMessage ?? undefined,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt ?? undefined,
  };
}

/**
 * Map a `automation_run_steps` row to the wire `AutomationRunStep`.
 */
function mapStepRow(
  row: typeof schema.automationRunSteps.$inferSelect,
): AutomationRunStep {
  return {
    id: row.id,
    runId: row.runId,
    actionPath: row.actionPath,
    actionId: row.actionId,
    actionKind: row.actionKind,
    providerActionId: row.providerActionId,
    status: row.status as AutomationRunStep["status"],
    attempts: row.attempts,
    errorMessage: row.errorMessage ?? undefined,
    resultPayload: row.resultPayload ?? undefined,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt ?? undefined,
  };
}

/**
 * Map a `automation_artifacts` row to the wire `AutomationArtifact`.
 */
function mapArtifactRow(
  row: typeof schema.automationArtifacts.$inferSelect,
): AutomationArtifact {
  return {
    id: row.id,
    automationId: row.automationId,
    runId: row.runId,
    stepId: row.stepId,
    actionId: row.actionId,
    artifactType: row.artifactType,
    data: row.data,
    contextKey: row.contextKey,
    closedAt: row.closedAt ?? undefined,
    createdAt: row.createdAt,
  };
}


export function createAutomationRouter(deps: RouterDeps) {
  const {
    db,
    automationStore,
    triggerRegistry,
    actionRegistry,
    artifactTypeRegistry,
    templateRegistry,
    dispatchDeps,
    signalService,
    logger,
  } = deps;

  const os = implement(automationContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  /**
   * Enforce bind authority: the caller may only set an automation's `runAs`
   * to an application whose access rules are a SUBSET of the caller's, so a
   * user can never grant an automation more authority than they hold.
   */
  async function assertCanBindRunAs(
    runAs: string,
    context: RpcContext,
    options: { allowMissing?: boolean } = {},
  ): Promise<void> {
    const callerRules =
      context.user && "accessRules" in context.user
        ? (context.user.accessRules ?? [])
        : [];
    const enriched = await deps.rpcClient
      .forPlugin(AuthApi)
      .enrichApplicationPrincipal({ applicationId: runAs });
    if (!enriched) {
      // Re-checking an automation's EXISTING account that has since been
      // deleted confers no authority (its runs fail anyway), so editing the
      // definition must not be blocked by it.
      if (options.allowMissing) return;
      throw new ORPCError("BAD_REQUEST", {
        message: `Service account "${runAs}" does not exist.`,
      });
    }
    if (
      !isApplicationBindable({
        appAccessRules: enriched.accessRules,
        callerAccessRules: callerRules,
      })
    ) {
      throw new ORPCError("FORBIDDEN", {
        message: `You are not allowed to run an automation as "${enriched.name}": it holds access rules you do not have.`,
      });
    }
  }

  /**
   * Newly referenced `${{ secrets.* }}` (action configs, script `secretEnv`)
   * need global automation manage or `secrets.secret-reference.operate`. See
   * write-access.ts.
   */
  function assertSecretReferencesAllowed({
    context,
    previous,
    next,
  }: {
    context: RpcContext;
    previous: unknown;
    next: unknown;
  }): void {
    const verdict = resolveAutomationSecretReferenceAccess({
      user: context.user,
      previous,
      next,
    });
    if (!verdict.allowed) {
      throw new ORPCError("FORBIDDEN", {
        message: verdict.message,
        data: { secretNames: verdict.secretNames },
      });
    }
  }

  /** One run (scoped to its automation), its steps and artifacts. */
  async function loadRunWithSteps({
    runId,
    automationId,
  }: {
    runId: string;
    automationId: string;
  }) {
    const [runRow] = await db
      .select()
      .from(schema.automationRuns)
      .where(
        and(
          eq(schema.automationRuns.id, runId),
          eq(schema.automationRuns.automationId, automationId),
        ),
      )
      .limit(1);
    if (!runRow) {
      throw new ORPCError("NOT_FOUND", { message: `Run ${runId} not found` });
    }
    const [stepRows, artifactRows] = await Promise.all([
      db
        .select()
        .from(schema.automationRunSteps)
        .where(eq(schema.automationRunSteps.runId, runId))
        .orderBy(asc(schema.automationRunSteps.startedAt)),
      db
        .select()
        .from(schema.automationArtifacts)
        .where(eq(schema.automationArtifacts.runId, runId))
        .orderBy(asc(schema.automationArtifacts.createdAt)),
    ]);
    return {
      run: mapRunRow(runRow),
      steps: stepRows.map((row) => mapStepRow(row)),
      artifactRows,
    };
  }

  function displayNameOf({
    kind,
    id,
  }: {
    kind: "trigger" | "action";
    id: string;
  }): string {
    const name =
      kind === "trigger"
        ? triggerRegistry.getTrigger(id)?.displayName
        : actionRegistry.getAction(id)?.displayName;
    return name ?? id;
  }

  /**
   * The event payload for `checkEvent`: what the caller passed, a given run's
   * payload, the automation's most recent real event, or an example built from
   * the trigger's schema. Always from THIS (already authorized) automation.
   */
  async function pickEventPayload({
    automation,
    triggerId,
    runId,
    payload,
  }: {
    automation: Automation;
    triggerId: string | undefined;
    runId: string | undefined;
    payload: Record<string, unknown> | undefined;
  }): Promise<{
    payload: Record<string, unknown>;
    source: "provided" | "last-run" | "run" | "sample";
    eventAt?: Date;
  }> {
    if (payload) return { payload, source: "provided" };
    if (runId) {
      const [row] = await db
        .select()
        .from(schema.automationRuns)
        .where(
          and(
            eq(schema.automationRuns.id, runId),
            eq(schema.automationRuns.automationId, automation.id),
          ),
        )
        .limit(1);
      if (!row) {
        throw new ORPCError("NOT_FOUND", { message: `Run ${runId} not found` });
      }
      return { payload: row.triggerPayload, source: "run", eventAt: row.startedAt };
    }
    const [last] = await db
      .select()
      .from(schema.automationRuns)
      .where(
        triggerId
          ? and(
              eq(schema.automationRuns.automationId, automation.id),
              eq(schema.automationRuns.triggerId, triggerId),
            )
          : eq(schema.automationRuns.automationId, automation.id),
      )
      .orderBy(desc(schema.automationRuns.startedAt))
      .limit(1);
    if (last) {
      return { payload: last.triggerPayload, source: "last-run", eventAt: last.startedAt };
    }
    const trigger =
      automation.definition.triggers.find(
        (t) => triggerId === undefined || (t.id ?? deriveTriggerId(t)) === triggerId,
      ) ?? automation.definition.triggers[0];
    const registered = trigger ? triggerRegistry.getTrigger(trigger.event) : undefined;
    return {
      payload: sampleEventPayload(registered?.payloadJsonSchema),
      source: "sample",
    };
  }

  return os.router({
    // ─── Automations CRUD ────────────────────────────────────────────────

    listAutomations: os.listAutomations.handler(async ({ input }) => {
      const { limit, offset, status, group, query, systemId } = input;
      // "Automations that ran for this system": the distinct automation ids of
      // its runs (served by the context-key index), narrowed in SQL so paging
      // and `total` stay correct. The `listKey` post-filter still applies.
      const ranForSystem = systemId
        ? await db
            .selectDistinct({ id: schema.automationRuns.automationId })
            .from(schema.automationRuns)
            .where(eq(schema.automationRuns.contextKey, systemId))
        : undefined;
      const ids = ranForSystem?.map((row) => row.id);
      const result = await automationStore.list({
        limit,
        offset,
        status,
        group,
        query,
        ids,
      });
      const lastRuns = await loadLastRuns({
        db,
        automationIds: result.items.map((item) => item.id),
      });
      return {
        items: result.items.map((item) => ({
          ...item,
          lastRun: lastRuns.get(item.id),
        })),
        total: result.total,
        limit,
        offset,
      };
    }),

    listAutomationGroups: os.listAutomationGroups.handler(async () => {
      const groups = await automationStore.listGroups();
      return { groups };
    }),

    listAutomationTemplates: os.listAutomationTemplates.handler(async () => {
      // Serve only templates that passed startup validation against the live
      // registries (set in `afterPluginsReady`).
      return { items: templateRegistry.listValidated() };
    }),

    getAutomation: os.getAutomation.handler(async ({ input }) => {
      const automation = await automationStore.getById(input.id);
      if (!automation) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.id} not found`,
        });
      }
      return automation;
    }),

    createAutomation: os.createAutomation.handler(async ({ input, context }) => {
      // Destructure `teamId` out: it is consumed by `autoAuthMiddleware` for
      // owning-team grant wiring and must NOT be forwarded to the store (the
      // store's `CreateAutomationInput` type does not include it, and passing
      // it would cause a strict-object Drizzle insert to fail or silently
      // insert an unknown column).
      const { teamId: _teamId, ...storeInput } = input;
      await assertCanBindRunAs(storeInput.runAs, context);
      assertSecretReferencesAllowed({
        context,
        previous: undefined,
        next: storeInput.definition,
      });
      let created: Automation;
      try {
        created = await automationStore.create(storeInput);
      } catch (error) {
        if (error instanceof ZodError) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Invalid automation definition: ${error.message}`,
          });
        }
        throw error;
      }
      await signalService.broadcast(AUTOMATION_DEFINITION_CHANGED, {
        action: "created",
        automationId: created.id,
      });
      logger.info(`Created automation "${created.name}" (${created.id})`);
      return created;
    }),

    updateAutomation: os.updateAutomation.handler(async ({ input, context }) => {
      const existing = await automationStore.getById(input.id);
      if (!existing) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.id} not found`,
        });
      }
      // Bind authority: an explicit runAs is always checked; a definition
      // change re-checks the EXISTING runAs so a caller who could not bind
      // that account cannot rewrite what it runs (confused deputy).
      const definitionChanged =
        input.definition !== undefined &&
        !definitionsEqual({ a: input.definition, b: existing.definition });
      const recheck = resolveRunAsToRecheck({
        user: context.user,
        inputRunAs: input.runAs,
        existingRunAs: existing.runAs,
        definitionChanged,
      });
      if (recheck.kind === "explicit") {
        await assertCanBindRunAs(recheck.runAs, context);
      } else if (recheck.kind === "existing") {
        await assertCanBindRunAs(recheck.runAs, context, {
          allowMissing: true,
        });
      }
      if (input.definition !== undefined) {
        assertSecretReferencesAllowed({
          context,
          previous: existing.definition,
          next: input.definition,
        });
      }
      let updated: Automation;
      try {
        updated = await automationStore.update(input);
      } catch (error) {
        if (error instanceof ZodError) {
          throw new ORPCError("BAD_REQUEST", {
            message: `Invalid automation definition: ${error.message}`,
          });
        }
        throw error;
      }
      await signalService.broadcast(AUTOMATION_DEFINITION_CHANGED, {
        action: "updated",
        automationId: updated.id,
      });
      return updated;
    }),

    deleteAutomation: os.deleteAutomation.handler(async ({ input }) => {
      const existing = await automationStore.getById(input.id);
      if (!existing) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.id} not found`,
        });
      }
      await automationStore.delete(input.id);
      await signalService.broadcast(AUTOMATION_DEFINITION_CHANGED, {
        action: "deleted",
        automationId: input.id,
      });
      logger.info(`Deleted automation ${input.id}`);
      return { success: true };
    }),

    toggleAutomation: os.toggleAutomation.handler(async ({ input }) => {
      const existing = await automationStore.getById(input.id);
      if (!existing) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.id} not found`,
        });
      }
      const updated = await automationStore.toggle(input.id, input.enabled);
      await signalService.broadcast(AUTOMATION_DEFINITION_CHANGED, {
        action: "updated",
        automationId: input.id,
      });
      return updated;
    }),

    // ─── Definition validation ───────────────────────────────────────────

    validateDefinition: os.validateDefinition.handler(async ({ input }) => {
      // Deep validation: structural shape PLUS each provider action's
      // config against its registered schema, trigger configs, and
      // unknown trigger/action ids — so the editor surfaces invalid
      // values / keys, not just malformed structure.
      const issues = await collectDefinitionIssues(input.definition, {
        triggerRegistry,
        actionRegistry,
      });
      return {
        valid: issues.length === 0,
        errors: issues,
      };
    }),

    // ─── Manual run ──────────────────────────────────────────────────────

    manualRun: os.manualRun.handler(async ({ input, context }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.automationId} not found`,
        });
      }

      const triggers = automation.definition.triggers;
      const selectedTrigger = input.triggerId
        ? triggers.find((t) => (t.id ?? t.event) === input.triggerId)
        : triggers[0];
      if (!selectedTrigger) {
        throw new ORPCError("BAD_REQUEST", {
          message: input.triggerId
            ? `Trigger ${input.triggerId} not found on automation ${automation.id}`
            : `Automation ${automation.id} has no triggers`,
        });
      }

      const triggerDef = triggerRegistry.getTrigger(selectedTrigger.event);
      const contextKey =
        triggerDef?.contextKey?.(input.payload) ?? null;

      const result = await dispatchTrigger(dispatchDeps, {
        automation: {
          id: automation.id,
          name: automation.name,
          status: automation.status,
          definition: automation.definition,
          runAs: automation.runAs ?? null,
        },
        triggerId: selectedTrigger.id ?? selectedTrigger.event,
        triggerEventId: selectedTrigger.event,
        payload: input.payload,
        // Attribute the manual run to whoever invoked it.
        actor: resolveActor(context.user),
        contextKey,
      });

      await signalService.broadcast(AUTOMATION_RUN_COMPLETED, {
        runId: result.runId,
        automationId: automation.id,
        status: result.status as AutomationRun["status"],
      });

      return { runId: result.runId };
    }),

    // ─── Runs / history ──────────────────────────────────────────────────

    listRuns: os.listRuns.handler(async ({ input }) => {
      const { limit, offset, automationId, status } = input;

      const filters = [];
      if (automationId) {
        filters.push(eq(schema.automationRuns.automationId, automationId));
      }
      if (status) {
        filters.push(eq(schema.automationRuns.status, status));
      }
      const whereClause =
        filters.length > 0 ? and(...filters) : undefined;

      const baseSelect = db.select().from(schema.automationRuns);
      const rows = whereClause
        ? await baseSelect
            .where(whereClause)
            .orderBy(desc(schema.automationRuns.startedAt))
            .limit(limit)
            .offset(offset)
        : await baseSelect
            .orderBy(desc(schema.automationRuns.startedAt))
            .limit(limit)
            .offset(offset);

      const baseCount = db
        .select({ c: sql<number>`count(*)::int` })
        .from(schema.automationRuns);
      const countRows = whereClause
        ? await baseCount.where(whereClause)
        : await baseCount;

      return {
        items: rows.map((row) => mapRunRow(row)),
        total: countRows[0]?.c ?? 0,
        limit,
        offset,
      };
    }),

    listRunsForSystem: os.listRunsForSystem.handler(
      async ({ input, context }) => {
        const { systemId, limit, before, since } = input;
        const filters = [eq(schema.automationRuns.contextKey, systemId)];
        if (before) filters.push(lt(schema.automationRuns.startedAt, before));
        if (since) filters.push(gte(schema.automationRuns.startedAt, since));
        const where = and(...filters);
        // Served by `automation_runs_context_started_idx`
        // (context_key, started_at desc).
        const rows = await collectReadableSystemRuns({
          limit,
          fetchBatch: ({ offset, size }) =>
            db
              .select({
                id: schema.automationRuns.id,
                automationId: schema.automationRuns.automationId,
                triggerId: schema.automationRuns.triggerId,
                triggerEventId: schema.automationRuns.triggerEventId,
                contextKey: schema.automationRuns.contextKey,
                status: schema.automationRuns.status,
                errorMessage: schema.automationRuns.errorMessage,
                startedAt: schema.automationRuns.startedAt,
                finishedAt: schema.automationRuns.finishedAt,
              })
              .from(schema.automationRuns)
              .where(where)
              .orderBy(
                desc(schema.automationRuns.startedAt),
                desc(schema.automationRuns.id),
              )
              .limit(size)
              .offset(offset),
          // Optimization only: the `listKey: "automations"` post-filter still
          // runs on the output, keyed on the same automation ids.
          filterReadableAutomationIds:
            context.listAccess?.automations?.filterReadableIds,
        });
        const automationIds = [...new Set(rows.map((r) => r.automationId))];
        const automationRows =
          automationIds.length === 0
            ? []
            : await db
                .select({
                  id: schema.automations.id,
                  name: schema.automations.name,
                  status: schema.automations.status,
                })
                .from(schema.automations)
                .where(inArray(schema.automations.id, automationIds));
        return groupRunsByAutomation({
          runs: rows.map((row) => ({
            id: row.id,
            automationId: row.automationId,
            triggerId: row.triggerId,
            triggerEventId: row.triggerEventId,
            contextKey: row.contextKey,
            status: row.status as AutomationRun["status"],
            errorMessage: row.errorMessage ?? undefined,
            startedAt: row.startedAt,
            finishedAt: row.finishedAt ?? undefined,
          })),
          automations: automationRows.map((a) => ({
            id: a.id,
            name: a.name,
            enabled: a.status === "enabled",
          })),
        });
      },
    ),

    getRun: os.getRun.handler(async ({ input }) => {
      const runRow = await db
        .select()
        .from(schema.automationRuns)
        // Scope by automationId too: parentScope authorized `input.automationId`,
        // so a run that does not belong to it must not be readable via this call.
        .where(
          and(
            eq(schema.automationRuns.id, input.id),
            eq(schema.automationRuns.automationId, input.automationId),
          ),
        )
        .limit(1);
      const run = runRow[0];
      if (!run) {
        throw new ORPCError("NOT_FOUND", {
          message: `Run ${input.id} not found`,
        });
      }

      const [stepRows, artifactRows] = await Promise.all([
        db
          .select()
          .from(schema.automationRunSteps)
          .where(eq(schema.automationRunSteps.runId, input.id))
          .orderBy(asc(schema.automationRunSteps.startedAt)),
        db
          .select()
          .from(schema.automationArtifacts)
          .where(eq(schema.automationArtifacts.runId, input.id))
          .orderBy(asc(schema.automationArtifacts.createdAt)),
      ]);

      return {
        run: mapRunRow(run),
        steps: stepRows.map((row) => mapStepRow(row)),
        artifacts: artifactRows.map((row) => mapArtifactRow(row)),
      };
    }),

    cancelRun: os.cancelRun.handler(async ({ input }) => {
      const runRow = await db
        .select()
        .from(schema.automationRuns)
        // Scope by automationId too (parentScope authorized `input.automationId`),
        // so a run outside it cannot be cancelled via a foreign automation grant.
        .where(
          and(
            eq(schema.automationRuns.id, input.id),
            eq(schema.automationRuns.automationId, input.automationId),
          ),
        )
        .limit(1);
      const run = runRow[0];
      if (!run) {
        throw new ORPCError("NOT_FOUND", {
          message: `Run ${input.id} not found`,
        });
      }

      // Idempotent: a run already in a terminal state is a no-op.
      const terminal = new Set([
        "success",
        "failed",
        "cancelled",
        "skipped",
      ]);
      if (terminal.has(run.status)) {
        return { success: true };
      }

      const now = new Date();
      // Atomic: marking the run cancelled and tearing down its wait locks +
      // durable state must commit together. Without the transaction a failure
      // after the status update left the wait lock behind, so a later trigger
      // event could resume a run that is already marked cancelled.
      await db.transaction(async (tx) => {
        await tx
          .update(schema.automationRuns)
          .set({
            status: "cancelled",
            errorMessage: "Cancelled by operator",
            finishedAt: now,
          })
          .where(eq(schema.automationRuns.id, input.id));

        // Tear down any pending wait locks so a future trigger event
        // doesn't accidentally resume a cancelled run.
        await tx
          .delete(schema.automationWaitLocks)
          .where(eq(schema.automationWaitLocks.runId, input.id));

        // Drop the per-run durable state — cancellation is terminal.
        await tx
          .delete(schema.automationRunState)
          .where(eq(schema.automationRunState.runId, input.id));
      });

      await signalService.broadcast(AUTOMATION_RUN_COMPLETED, {
        runId: input.id,
        automationId: run.automationId,
        status: "cancelled",
      });

      logger.info(`Cancelled automation run ${input.id}`);
      return { success: true };
    }),

    // ─── Registry introspection ──────────────────────────────────────────

    listTriggers: os.listTriggers.handler(async () => {
      const items: TriggerInfo[] = triggerRegistry
        .getTriggers()
        .map((t) => ({
          qualifiedId: t.qualifiedId,
          displayName: t.displayName,
          description: t.description,
          category: t.category ?? "Uncategorized",
          ownerPluginId: t.ownerPluginId,
          payloadSchema: t.payloadJsonSchema,
          configSchema: t.configJsonSchema,
          contextKeyLabel: t.contextKeyLabel,
          connectionProviderId: t.connectionProviderId,
        }));
      return { items };
    }),

    listActions: os.listActions.handler(async () => {
      const items = actionRegistry.getActions().map((a) => ({
        qualifiedId: a.qualifiedId,
        displayName: a.displayName,
        description: a.description,
        category: a.category ?? "Uncategorized",
        ownerPluginId: a.ownerPluginId,
        configSchema: a.configJsonSchema,
        produces: a.produces,
        consumes: a.consumes ?? [],
        connectionProviderId: a.connectionProviderId,
        requiredAccessRules: a.requiredAccessRules ?? [],
        supportsDryRun: typeof a.dryRun === "function",
      }));
      return { items };
    }),

    listArtifactTypes: os.listArtifactTypes.handler(async () => {
      const items = artifactTypeRegistry.getArtifactTypes().map((t) => ({
        qualifiedId: t.qualifiedId,
        displayName: t.displayName,
        description: t.description,
        ownerPluginId: t.ownerPluginId,
        schema: t.jsonSchema,
      }));
      return { items };
    }),

    // ─── Subscription-migration failures ────────────────────────────────

    listMigrationFailures: os.listMigrationFailures.handler(async () => {
      const rows = await db
        .select()
        .from(schema.automationMigrationFailures)
        .orderBy(desc(schema.automationMigrationFailures.createdAt));
      return {
        items: rows.map((row) => ({
          id: row.id,
          subscriptionId: row.subscriptionId,
          subscriptionName: row.subscriptionName,
          providerId: row.providerId,
          eventId: row.eventId,
          reason: row.reason,
          detail: row.detail ?? undefined,
          providerConfig: row.providerConfig,
          createdAt: row.createdAt,
        })),
      };
    }),

    acknowledgeMigrationFailure: os.acknowledgeMigrationFailure.handler(
      async ({ input }) => {
        const result = await db
          .delete(schema.automationMigrationFailures)
          .where(eq(schema.automationMigrationFailures.id, input.id))
          .returning({ id: schema.automationMigrationFailures.id });
        if (result.length === 0) {
          throw new ORPCError("NOT_FOUND", {
            message: `Migration failure ${input.id} not found`,
          });
        }
        logger.info(`Acknowledged migration failure ${input.id}`);
        return { success: true };
      },
    ),

    // ─── Inline script testing ───────────────────────────────────────────

    testScript: os.testScript.handler(async ({ input }) => {
      // Resolve the managed npm-package root from the local store so a test
      // resolves the same allowlisted packages the real `run_script` action
      // would (plan §4.1). Filesystem-only: ready when a tree is
      // materialized, else unset. Execution safety is the runner's
      // (auto-install disabled).
      const status = await resolveResolutionRootFromStore(
        resolveScriptPackagesDir(),
      );
      const resolutionRoot =
        status.mode === "ready" ? status.root : undefined;
      return runScriptTest({ input, deps: { resolutionRoot } });
    }),

    getRunScopeForReplay: os.getRunScopeForReplay.handler(async ({ input }) => {
      const runRow = await db
        .select()
        .from(schema.automationRuns)
        // Scope by automationId too (parentScope authorized `input.automationId`),
        // so a foreign run's scope cannot be read via a run id it does not own.
        .where(
          and(
            eq(schema.automationRuns.id, input.runId),
            eq(schema.automationRuns.automationId, input.automationId),
          ),
        )
        .limit(1);
      const run = runRow[0];
      if (!run) {
        throw new ORPCError("NOT_FOUND", {
          message: `Run ${input.runId} not found`,
        });
      }

      const [artifactRows, runState] = await Promise.all([
        db
          .select()
          .from(schema.automationArtifacts)
          .where(eq(schema.automationArtifacts.runId, input.runId))
          .orderBy(asc(schema.automationArtifacts.createdAt)),
        dispatchDeps.runStateStore.load(input.runId),
      ]);

      const context = buildReplayContext({
        run: {
          triggerEventId: run.triggerEventId,
          triggerPayload: run.triggerPayload,
        },
        artifacts: artifactRows.map((row) => ({
          artifactType: row.artifactType,
          actionId: row.actionId,
          data: row.data,
        })),
        scopeSnapshot: runState?.scopeSnapshot,
      });

      return { context, scopeSnapshotAvailable: runState !== undefined };
    }),

    // ─── Explain / test ──────────────────────────────────────────────────

    explainRun: os.explainRun.handler(async ({ input }) => {
      const [automation, loaded] = await Promise.all([
        automationStore.getById(input.automationId),
        loadRunWithSteps({ runId: input.runId, automationId: input.automationId }),
      ]);
      if (!automation) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.automationId} not found`,
        });
      }
      return explainRun({
        run: loaded.run,
        steps: loaded.steps,
        definition: automation.definition,
        artifacts: buildReplayArtifacts(loaded.artifactRows),
        filters: dispatchDeps.filters,
        displayName: displayNameOf,
      });
    }),

    checkEvent: os.checkEvent.handler(async ({ input }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.automationId} not found`,
        });
      }
      const picked = await pickEventPayload({
        automation,
        triggerId: input.triggerId,
        runId: input.runId,
        payload: input.payload,
      });
      return checkEvent({
        definition: automation.definition,
        triggerId: input.triggerId,
        payload: picked.payload,
        source: picked.source,
        eventAt: picked.eventAt,
        filters: dispatchDeps.filters,
        getTrigger: (event) => triggerRegistry.getTrigger(event),
      });
    }),

    getExampleScope: os.getExampleScope.handler(async ({ input }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.automationId} not found`,
        });
      }
      const [lastRun] = await db
        .select()
        .from(schema.automationRuns)
        .where(eq(schema.automationRuns.automationId, input.automationId))
        .orderBy(desc(schema.automationRuns.startedAt))
        .limit(1);
      if (lastRun) {
        const artifactRows = await db
          .select()
          .from(schema.automationArtifacts)
          .where(eq(schema.automationArtifacts.runId, lastRun.id))
          .orderBy(asc(schema.automationArtifacts.createdAt));
        return exampleScopeFromRun({
          event: lastRun.triggerEventId,
          payload: lastRun.triggerPayload,
          artifacts: buildReplayArtifacts(artifactRows),
          runAt: lastRun.startedAt,
        });
      }
      const event =
        input.triggerEvent ?? automation.definition.triggers[0]?.event;
      const registered = event ? triggerRegistry.getTrigger(event) : undefined;
      if (!event || !registered) {
        return {
          source: "none" as const,
          trigger: { event: event ?? "", payload: {} },
          artifacts: {},
        };
      }
      return exampleScopeFromSample({
        event,
        payload: sampleEventPayload(registered.payloadJsonSchema),
      });
    }),

    testStep: os.testStep.handler(async ({ input }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw new ORPCError("NOT_FOUND", {
          message: `Automation ${input.automationId} not found`,
        });
      }
      return runStepTest({
        deps: dispatchDeps,
        logger,
        automation: { id: automation.id, runAs: automation.runAs ?? null },
        action: input.action,
        context: input.context,
        mode: input.mode,
        confirm: input.confirm,
      });
    }),

    // ─── Template playground ─────────────────────────────────────────────

    renderTemplate: os.renderTemplate.handler(async ({ input }) => {
      const filters = dispatchDeps.filters;
      try {
        if (input.mode === "condition") {
          const parsed = parseCondition(input.template);
          const booleanResult = evaluateBoolean(parsed, input.context, {
            filters,
          });
          return { success: true, booleanResult };
        }
        const parsed = parseTemplate(input.template);
        const output = render(parsed, input.context, { filters });
        return { success: true, output };
      } catch (error) {
        if (error instanceof TemplateError) {
          return {
            success: false,
            error: {
              message: error.message,
              line: error.range.start.line,
              column: error.range.start.column,
            },
          };
        }
        return {
          success: false,
          error: {
            message: extractErrorMessage(error, "Template error"),
            line: 1,
            column: 1,
          },
        };
      }
    }),
  });
}

export type AutomationRouter = ReturnType<typeof createAutomationRouter>;

/**
 * The most recent run of each given automation, in ONE query (DISTINCT ON over
 * the `(automation_id, started_at)` index) - never one query per row.
 */
async function loadLastRuns({
  db,
  automationIds,
}: {
  db: SafeDatabase<typeof schema>;
  automationIds: ReadonlyArray<string>;
}): Promise<
  Map<string, { status: RunStatus; startedAt: Date; errorMessage?: string }>
> {
  const result = new Map<
    string,
    { status: RunStatus; startedAt: Date; errorMessage?: string }
  >();
  if (automationIds.length === 0) return result;
  const rows = await db
    .selectDistinctOn([schema.automationRuns.automationId], {
      automationId: schema.automationRuns.automationId,
      status: schema.automationRuns.status,
      startedAt: schema.automationRuns.startedAt,
      errorMessage: schema.automationRuns.errorMessage,
    })
    .from(schema.automationRuns)
    .where(inArray(schema.automationRuns.automationId, [...automationIds]))
    .orderBy(
      schema.automationRuns.automationId,
      desc(schema.automationRuns.startedAt),
    );
  for (const row of rows) {
    const status = RunStatusSchema.safeParse(row.status);
    if (!status.success) continue;
    result.set(row.automationId, {
      status: status.data,
      startedAt: row.startedAt,
      errorMessage: row.errorMessage ?? undefined,
    });
  }
  return result;
}

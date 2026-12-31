/**
 * oRPC router for the Automation backend.
 *
 * Implements every procedure declared in `automationContract`
 * (`@checkstack/automation-common`). Auth + access checks are wired up via
 * `autoAuthMiddleware` driven by the contract's `meta.userType` /
 * `meta.access`.
 */
import { ORPCError } from "@orpc/server";
import { and, arrayContains, asc, desc, eq, gte, inArray, lt, not, sql, type SQL } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { InferClient, Logger } from "@checkstack/common";
import {
  readScopeOf,
  readScopeSql,
  resolveActor,
  type RpcContext,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import { AuthApi, isApplicationBindable } from "@checkstack/auth-common";
import type { SignalService } from "@checkstack/signal-common";
import {
  extractErrorMessage,
  resolveOptionalText,
  resolveText,
} from "@checkstack/common";
import {
  AUTOMATION_RUN_COMPLETED,
  automationContract,
  type Automation,
  type AutomationArtifact,
  type AutomationRun,
  type AutomationRunStep,
  type AutomationListItem,
  RunStatusSchema,
  sampleEventPayload,
  findAutomationTemplate,
  AutomationDefinitionSchema,
  StoredAutomationDefinitionSchema,
  normalizeRunSubject,
  type TriggerInfo,
  type SavedAutomation,
} from "@checkstack/automation-common";
import {
  evaluateBoolean,
  parseCondition,
  parseTemplate,
  render,
  TemplateError,
} from "@checkstack/template-engine";

import type { ActionRegistry } from "./action-registry";
import type { ArtifactTypeRegistry } from "./artifact-type-registry";
import type { TriggerRegistry } from "./trigger-registry";
import type { AutomationTemplateRegistry } from "./template-registry";
import {
  deriveTemplateNeeds,
  resolveTemplateInfos,
  type ConnectionDirectory,
} from "./template-requirements";
import type { AutomationStore } from "./automation-store";
import {
  AutomationWriteError,
  type AutomationWrites,
  type RunAsApplication,
} from "./automation-writes";
import { dispatchTrigger } from "./dispatch/engine";
import { ACTIVE_RUN_STATUSES, deleteSuspendedState } from "./dispatch/run-state";
import type { DispatchDeps } from "./dispatch/types";
import { loadAttention, type BrokenHandle } from "./definition-attention";
import {
  collectDefinitionIssues,
  withoutKnownIssues,
  type DefinitionIssue,
} from "./validate-definition";
import { collectReferenceIssues } from "./reference-validation";
import {
  resolveResolutionRootFromStore,
  resolveScriptPackagesDir,
} from "@checkstack/script-packages-backend";
import { runScriptTest } from "./script-test";
import { runStepTest } from "./step-test";
import type { ActionConfigSecrets } from "./action-config-secret-store";
import {
  assertStoredSecretUseAllowed,
  resolveAutomationDestinationSecretAccess,
  resolveStepSecretAccess,
} from "./destination-secret-access";
import { explainRun } from "./explain/explain-run";
import { resolveRunSubject } from "./dispatch/run-subject";
import { collectSubjectWarnings } from "./outcomes/subject-checks";
import { checkEvent } from "./explain/check-event";
import { resolveExplainState } from "./explain/explain-state";
import { resolveExampleScope } from "./example-scope-source";
import {
  entityOfPayload,
  eventReadProblems,
  missingRuleProblems,
  visiblePayloadOf,
  resolveRunAsAccount,
  RUN_AS_DELETED_ERROR,
} from "./dispatch/run-as";
import { deriveTriggerId } from "./dispatch/trigger-subscriber";
import {
  buildReplayArtifacts,
  buildReplayContext,
  redactReplayContext,
} from "./script-test-replay";
import * as schema from "./schema";
import {
  groupRunsByAutomation,
} from "./system-runs.logic";
import { namesById } from "./outcomes/target-resolver";
import { finishEventCheck, finishRunExplanation } from "./explain/draft";
import { explainWithNames } from "./explain/reader-names";
import { hasFailedStep, loadRunProblems, type ActionName, type RunProblem } from "./run-problem";
import {
  resolveAutomationSecretReferenceAccess,
  resolveRunAsToRecheck,
} from "./write-access";
import type { AuthUser } from "@checkstack/backend-api";
import type { OutcomeRegistry } from "./outcomes/outcome-registry";
import type { TargetReader } from "@checkstack/automation-backend-api";
import type { TargetProviderRegistry } from "./outcomes/target-registry";
import {
  previewTarget as previewTargetFor,
  searchTargetOptions as searchTargetOptionsFor,
} from "./outcomes/target-preview";
import {
  assertTargetsReadable,
  buildOutcomeChecks,
  listOutcomeInfos,
} from "./outcomes/router-outcomes";
import {
  collectTargetReadabilityIssues,
  collectTargetWarnings,
} from "./outcomes/target-save-checks";

/** A write's answer: `warnings` only when there is something to look at. */
function withWarnings({
  automation,
  warnings,
}: {
  automation: Automation;
  warnings: DefinitionIssue[];
}): SavedAutomation {
  return warnings.length > 0 ? { ...automation, warnings } : automation;
}

interface RouterDeps {
  db: SafeDatabase<typeof schema>;
  automationStore: AutomationStore;
  /**
   * The shared automation write path (see `automation-writes.ts`), the SAME
   * instance the GitOps `Automation` kind writes through.
   */
  writes: AutomationWrites;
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
  authClient: InferClient<typeof AuthApi>;
  /**
   * What integration connections exist on this instance, for the templates'
   * derived requirements ("Needs: Jira connection").
   */
  connectionDirectory: ConnectionDirectory;
  /**
   * Where the open "needs attention" problems of stored automations are read
   * (the shared problem store). Optional for unit tests: absent means none.
   */
  attention?: Pick<BrokenHandle, "findActiveMany" | "dedupeKeyOf">;
  /**
   * Redacts action-config `secret()` fields on every automation the router
   * returns (see `action-config-secret-store.ts`). Optional for unit tests.
   */
  actionConfigSecrets?: Pick<ActionConfigSecrets, "redactAutomation">;
  /**
   * Outcome + target-provider registries and the caller-bound reader factory
   * behind `searchTargetOptions` / `previewTarget`. Optional for unit tests;
   * absent means "no target providers" (empty results that say so).
   */
  targets?: {
    outcomeRegistry: OutcomeRegistry;
    targetRegistry: TargetProviderRegistry;
    readerFor: (user: AuthUser | undefined) => Promise<TargetReader | undefined>;
  };
}

/**
 * Runs about one system: those that name it (an incident or a maintenance on
 * several systems), and those of a trigger whose context key is the system.
 */
function runIsAboutSystem(systemId: string): SQL {
  return sql`(${arrayContains(schema.automationRuns.systemIds, [systemId])} OR ${eq(schema.automationRuns.contextKey, systemId)})`;
}

/**
 * Map a `automation_runs` row to the wire `AutomationRun`.
 */
function mapRunRow({
  row,
  problem,
}: {
  row: typeof schema.automationRuns.$inferSelect;
  problem: RunProblem;
}): AutomationRun {
  return {
    id: row.id,
    automationId: row.automationId,
    triggerId: row.triggerId,
    triggerEventId: row.triggerEventId,
    triggerPayload: row.triggerPayload,
    contextKey: row.contextKey,
    subject: row.subject === null ? null : normalizeRunSubject(row.subject),
    status: row.status as AutomationRun["status"],
    ...(row.queuedAt ? { queuedAt: row.queuedAt } : {}),
    errorMessage: row.errorMessage ?? undefined,
    ...problem,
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
    key: row.key,
    closedAt: row.closedAt ?? undefined,
    createdAt: row.createdAt,
  };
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

/** Map a shared write-path rejection to the RPC error surface. */
async function rpcWrite<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof AutomationWriteError) {
      throw new ORPCError("BAD_REQUEST", {
        message: error.message,
        ...(error.issues.length > 0 ? { data: { issues: error.issues } } : {}),
      });
    }
    throw error;
  }
}

/**
 * Enforce bind authority: the caller may only set an automation's `runAs`
 * to an application whose access rules and teams are a SUBSET of the caller's,
 * so a user can never grant an automation more authority than they hold.
 */
function assertBindable({
  application,
  context,
}: {
  application: RunAsApplication;
  context: RpcContext;
}): void {
  const callerRules =
    context.user && "accessRules" in context.user
      ? (context.user.accessRules ?? [])
      : [];
  const callerTeamIds =
    context.user && "teamIds" in context.user ? (context.user.teamIds ?? []) : [];
  if (
    !isApplicationBindable({
      appAccessRules: application.accessRules,
      callerAccessRules: callerRules,
      appTeamIds: application.teamIds,
      callerTeamIds,
    })
  ) {
    throw new ORPCError("FORBIDDEN", {
      message: `You are not allowed to run an automation as "${application.name}": it holds access rules you do not have, or is in a team you are not in.`,
    });
  }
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
    connectionDirectory,
    actionConfigSecrets,
    targets,
    writes,
    attention,
  } = deps;
  /** Adds `needsAttention` to automations the problem store has an open problem for. */
  const withAttention = async <T extends { id: string }>(
    items: readonly T[],
  ): Promise<Array<T & { needsAttention?: { reasons: string[] } }>> => {
    if (!attention) return [...items];
    const found = await loadAttention({ ids: items.map((item) => item.id), handle: attention }).catch(
      (error: unknown) => {
        // Never lose the list because the extra information could not be read.
        logger.warn(`could not read the automations that need attention: ${extractErrorMessage(error)}`);
        return new Map<string, { reasons: string[] }>();
      },
    );
    return items.map((item) => {
      const needs = found.get(item.id);
      return needs ? { ...item, needsAttention: needs } : item;
    });
  };
  const redact = <T extends { definition: Automation["definition"] }>(
    automation: T,
  ): Promise<T> =>
    actionConfigSecrets
      ? actionConfigSecrets.redactAutomation(automation)
      : Promise.resolve(automation);

  const os = implementContract(automationContract);

  const getActionSchema = (id: string) =>
    actionRegistry.getAction(id)?.config.schema;

  /** {@link assertBindable} for an account id the write path did not resolve. */
  async function assertCanBindRunAs(
    runAs: string,
    context: RpcContext,
    options: { allowMissing?: boolean } = {},
  ): Promise<void> {
    const enriched = await deps.authClient.enrichApplicationPrincipal({
      applicationId: runAs,
    });
    if (!enriched) {
      // Re-checking an automation's EXISTING account that has since been
      // deleted confers no authority (its runs fail anyway), so editing the
      // definition must not be blocked by it.
      if (options.allowMissing) return;
      throw new ORPCError("BAD_REQUEST", {
        message: `Service account "${runAs}" does not exist.`,
      });
    }
    assertBindable({ application: enriched, context });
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
      throw notFound({ what: "Run", id: runId });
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
    const problemOf = await loadRunProblems({ db, runs: [runRow], displayName: displayNameOf });
    return {
      run: mapRunRow({ row: runRow, problem: problemOf(runRow.id) }),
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
        ? triggerRegistry.getTrigger(id)?.label
        : actionRegistry.getAction(id)?.label;
    return name === undefined ? id : resolveText(name);
  }

  /** Names for an explanation, only of what the caller may see. */
  function readerNames({
    user,
  }: {
    user?: AuthUser;
  }): Parameters<typeof explainWithNames>[0]["loadNames"] {
    return async ({ kind, ids }) => {
      const provider = targets?.targetRegistry.getProvider(
        kind === "system" ? "systems" : "environments",
      );
      const reader = targets ? await targets.readerFor(user) : undefined;
      if (!provider || !reader) return new Map();
      return namesById(await provider.describe({ ids, reader }));
    };
  }

  /** Recent transitions of one entity instance, newest first (checkEvent). */
  async function loadTransitions({
    kind,
    entityId,
  }: {
    kind: string;
    entityId: string;
  }) {
    return db
      .select({
        field: schema.entityTransitions.field,
        fromValue: schema.entityTransitions.fromValue,
        transitionedAt: schema.entityTransitions.transitionedAt,
      })
      .from(schema.entityTransitions)
      .where(
        and(
          eq(schema.entityTransitions.kind, kind),
          eq(schema.entityTransitions.entityId, entityId),
        ),
      )
      .orderBy(desc(schema.entityTransitions.transitionedAt))
      .limit(20);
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
    /** The recorded run the payload came from (run / last-run). */
    fromRun?: { id: string; contextKey: string | null };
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
        throw notFound({ what: "Run", id: runId });
      }
      return {
        payload: row.triggerPayload,
        source: "run",
        eventAt: row.startedAt,
        fromRun: { id: row.id, contextKey: row.contextKey },
      };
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
      return {
        payload: last.triggerPayload,
        source: "last-run",
        eventAt: last.startedAt,
        fromRun: { id: last.id, contextKey: last.contextKey },
      };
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

    listAutomations: os.listAutomations.handler(async ({ input, context }) => {
      const { limit, offset, status, group, query, systemId } = input;
      // "Automations that ran for this system": the distinct automation ids of
      // its runs, narrowed in SQL so paging
      // and `total` stay correct. The caller's read scope is applied in the
      // same query.
      const ranForSystem = systemId
        ? await db
            .selectDistinct({ id: schema.automationRuns.automationId })
            .from(schema.automationRuns)
            .where(runIsAboutSystem(systemId))
        : undefined;
      const ids = ranForSystem?.map((row) => row.id);
      const result = await automationStore.list({
        limit,
        offset,
        status,
        group,
        query,
        ids,
        scope: readScopeOf({ context }),
      });
      const lastRuns = await loadLastRuns({
        db,
        automationIds: result.items.map((item) => item.id),
        displayName: displayNameOf,
      });
      return {
        items: await withAttention(
          await Promise.all(
            result.items.map(async (item) => ({
              ...(await redact(item)),
              lastRun: lastRuns.get(item.id),
            })),
          ),
        ),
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
      // registries (set in `afterPluginsReady`), each with the requirements
      // derived from its actions/triggers and checked against this instance.
      const items = await resolveTemplateInfos({
        templates: await templateRegistry.listValidated(),
        needsOf: (template) =>
          deriveTemplateNeeds({ template, triggerRegistry, actionRegistry }),
        directory: connectionDirectory,
      });
      return { items };
    }),

    getAutomationTemplate: os.getAutomationTemplate.handler(async ({ input }) => {
      const template = findAutomationTemplate({
        templates: await templateRegistry.listValidated(),
        id: input.id,
      });
      if (!template) {
        throw notFound({ what: "Automation template", id: input.id });
      }
      const [info] = await resolveTemplateInfos({
        templates: [template],
        needsOf: (t) =>
          deriveTemplateNeeds({ template: t, triggerRegistry, actionRegistry }),
        directory: connectionDirectory,
      });
      if (!info) throw notFound({ what: "Automation template", id: input.id });
      return info;
    }),

    getAutomation: os.getAutomation.handler(async ({ input }) => {
      const automation = await automationStore.getById(input.id);
      if (!automation) {
        throw notFound({ what: "Automation", id: input.id });
      }
      const [withNeeds] = await withAttention([await redact(automation)]);
      return withNeeds!;
    }),

    // Writes go through the shared write path (also used by the GitOps
    // `Automation` kind): action-config validation, run-as existence and the
    // decorated store's side effects are identical. Only the caller-specific
    // checks (bind authority, secret references, target readability - all
    // relative to the calling user) and the RPC error mapping live here.
    createAutomation: os.createAutomation.handler(async ({ input, context }) => {
      // Destructure `teamId` out: it is consumed by `autoAuthMiddleware` for
      // owning-team grant wiring and must NOT be forwarded to the store.
      const { teamId: _teamId, ...storeInput } = input;
      const created = await rpcWrite(() =>
        writes.create({
          input: storeInput,
          authorize: async ({ runAsApplication }) => {
            if (runAsApplication) assertBindable({ application: runAsApplication, context });
            assertSecretReferencesAllowed({
              context,
              previous: undefined,
              next: storeInput.definition,
            });
            // Save-time target RLAC: every outcome target id must exist and be
            // readable by the caller (handler-enforced, see accessNote).
            await assertTargetsReadable({
              definition: storeInput.definition,
              providers: targets?.targetRegistry,
              reader: targets ? await targets.readerFor(context.user) : undefined,
            });
          },
        }),
      );
      const { automation, warnings } = created;
      logger.info(`Created automation "${automation.name}" (${automation.id})`);
      return withWarnings({ automation: await redact(automation), warnings });
    }),

    updateAutomation: os.updateAutomation.handler(async ({ input, context }) => {
      const updated = await rpcWrite(() =>
        writes.update({
          input,
          authorize: async ({ existing, definitionChanged, runAsApplication }) => {
            // Bind authority: an explicit runAs is always checked; a definition
            // change re-checks the EXISTING runAs so a caller who could not bind
            // that account cannot rewrite what it runs (confused deputy).
            const recheck = resolveRunAsToRecheck({
              user: context.user,
              inputRunAs: input.runAs,
              existingRunAs: existing.runAs,
              definitionChanged,
            });
            if (recheck.kind === "explicit" && runAsApplication) {
              assertBindable({ application: runAsApplication, context });
            } else if (recheck.kind === "existing") {
              await assertCanBindRunAs(recheck.runAs, context, {
                allowMissing: true,
              });
            }
            if (input.definition === undefined) return;
            assertSecretReferencesAllowed({
              context,
              previous: existing.definition,
              next: input.definition,
            });
            // A stored step secret must not reach anywhere new.
            assertStoredSecretUseAllowed(
              resolveAutomationDestinationSecretAccess({
                user: context.user,
                stored: existing.definition,
                incoming: input.definition,
                getActionSchema,
              }),
            );
            // Save-time target RLAC on a changed definition; ids already stored
            // that have since been deleted are tolerated.
            if (definitionChanged) {
              await assertTargetsReadable({
                definition: input.definition,
                previous: existing.definition,
                providers: targets?.targetRegistry,
                reader: targets ? await targets.readerFor(context.user) : undefined,
              });
            }
          },
        }),
      );
      if (!updated) {
        throw notFound({ what: "Automation", id: input.id });
      }
      return withWarnings({
        automation: await redact(updated.automation),
        warnings: updated.warnings,
      });
    }),

    deleteAutomation: os.deleteAutomation.handler(async ({ input }) => {
      const deleted = await writes.delete({ id: input.id });
      if (!deleted) {
        throw notFound({ what: "Automation", id: input.id });
      }
      logger.info(`Deleted automation ${input.id}`);
      return { success: true };
    }),

    toggleAutomation: os.toggleAutomation.handler(async ({ input }) => {
      const updated = await writes.toggle({ id: input.id, enabled: input.enabled });
      if (!updated) {
        throw notFound({ what: "Automation", id: input.id });
      }
      return redact(updated);
    }),

    // ─── Definition validation ───────────────────────────────────────────

    validateDefinition: os.validateDefinition.handler(async ({ input, context }) => {
      // Deep validation: structural shape PLUS each provider action's
      // config against its registered schema, trigger configs, and
      // unknown trigger/action ids — so the editor surfaces invalid
      // values / keys, not just malformed structure.
      // The saved automation the draft replaces: a step field that still holds
      // its saved value may exceed a limit tightened since.
      const baseline = StoredAutomationDefinitionSchema.safeParse(input.baseline);
      const registries = {
        storedActions: baseline.success ? baseline.data.actions : undefined,
        triggerRegistry,
        actionRegistry,
        artifactTypes: artifactTypeRegistry,
        outcomes: targets
          ? { outcomes: targets.outcomeRegistry, targets: targets.targetRegistry }
          : undefined,
      };
      const found = await collectDefinitionIssues(input.definition, registries);
      // Problems the SAVED automation already has do not block editing it (a
      // check may be newer than the automation); they are shown as warnings.
      const issues =
        input.baseline === undefined
          ? found
          : withoutKnownIssues({
              issues: found,
              known: await collectDefinitionIssues(input.baseline, {
                ...registries,
                stored: true,
              }),
            });
      // Target readability (the same gate create / update enforce) and
      // non-blocking target warnings, as the caller sees the targets.
      const warnings: typeof issues = found.filter((issue) => !issues.includes(issue));
      const parsed = AutomationDefinitionSchema.safeParse(input.definition);
      // Conditions on "this run's system" that can never see a system.
      if (parsed.success) {
        warnings.push(
          ...collectReferenceIssues({ definition: parsed.data, ...registries }).warnings,
          ...collectSubjectWarnings({ definition: parsed.data, triggerRegistry }),
        );
      }
      const reader =
        targets && parsed.success ? await targets.readerFor(context.user) : undefined;
      if (targets && parsed.success && reader) {
        issues.push(
          ...(await collectTargetReadabilityIssues({
            definition: parsed.data,
            providers: targets.targetRegistry,
            reader,
          })),
        );
        warnings.push(
          ...(await collectTargetWarnings({
            definition: parsed.data,
            providers: targets.targetRegistry,
            outcomes: targets.outcomeRegistry,
            triggerRegistry,
            reader,
          })),
        );
      }
      return {
        valid: issues.length === 0,
        errors: issues,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    }),

    // ─── Manual run ──────────────────────────────────────────────────────

    manualRun: os.manualRun.handler(async ({ input, context }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw notFound({ what: "Automation", id: input.automationId });
      }

      const triggers = automation.definition.triggers;
      // A trigger without an id runs under one derived from its event. The
      // event itself is accepted too, for callers that only know that.
      const selectedTrigger = input.triggerId
        ? (triggers.find((t) => (t.id ?? deriveTriggerId(t)) === input.triggerId) ??
          triggers.find((t) => t.id === undefined && t.event === input.triggerId))
        : triggers[0];
      if (!selectedTrigger) {
        throw new ORPCError("BAD_REQUEST", {
          message: input.triggerId
            ? `The automation "${automation.name}" has no trigger "${input.triggerId}".`
            : `The automation "${automation.name}" has no triggers.`,
        });
      }

      const triggerDef = triggerRegistry.getTrigger(selectedTrigger.event);
      const contextKey =
        (await triggerDef?.contextKey?.({ payload: input.payload })) ?? null;

      const result = await dispatchTrigger(dispatchDeps, {
        automation: {
          id: automation.id,
          name: automation.name,
          status: automation.status,
          definition: automation.definition,
          runAs: automation.runAs ?? null,
        },
        triggerId: selectedTrigger.id ?? deriveTriggerId(selectedTrigger),
        triggerEventId: selectedTrigger.event,
        payload: input.payload,
        // Attribute the manual run to whoever invoked it.
        actor: resolveActor(context.user),
        contextKey,
      });

      await signalService.broadcast({
        signal: AUTOMATION_RUN_COMPLETED,
        payload: {
          runId: result.runId,
          automationId: automation.id,
        },
      });

      return { runId: result.runId };
    }),

    // ─── Runs / history ──────────────────────────────────────────────────

    listRuns: os.listRuns.handler(async ({ input, context }) => {
      const { limit, offset, automationId, status } = input;

      // The caller's read scope on the PARENT automation is part of the query,
      // so a page and its total only ever cover readable automations.
      const filters = [
        readScopeSql({
          scope: readScopeOf({ context }),
          column: schema.automationRuns.automationId,
        }),
      ];
      if (automationId) {
        filters.push(eq(schema.automationRuns.automationId, automationId));
      }
      if (status) {
        // A run that went on after a failed step is stored as `success`, but
        // nobody looks for it under "Succeeded".
        if (status === "success") {
          filters.push(eq(schema.automationRuns.status, status), not(hasFailedStep({ db })));
        } else if (status === "finished_with_errors") {
          filters.push(eq(schema.automationRuns.status, "success"), hasFailedStep({ db }));
        } else {
          filters.push(eq(schema.automationRuns.status, status));
        }
      }
      const where = and(...filters);

      const rows = await db
        .select()
        .from(schema.automationRuns)
        .where(where)
        .orderBy(desc(schema.automationRuns.startedAt))
        .limit(limit)
        .offset(offset);
      const countRows = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(schema.automationRuns)
        .where(where);

      const problemOf = await loadRunProblems({ db, runs: rows, displayName: displayNameOf });
      return {
        items: rows.map((row) => mapRunRow({ row, problem: problemOf(row.id) })),
        total: countRows[0]?.c ?? 0,
        limit,
        offset,
      };
    }),

    listRunsForSystem: os.listRunsForSystem.handler(
      async ({ input, context }) => {
        const { systemId, limit, before, since } = input;
        const filters = [runIsAboutSystem(systemId)];
        if (before) filters.push(lt(schema.automationRuns.startedAt, before));
        if (since) filters.push(gte(schema.automationRuns.startedAt, since));
        const where = and(...filters);
        // The caller's read scope on the
        // PARENT automation is part of the query, so `limit` only ever counts
        // readable runs.
        const rows = await db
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
          .where(
            and(
              where,
              readScopeSql({
                scope: readScopeOf({ context }),
                column: schema.automationRuns.automationId,
              }),
            ),
          )
          .orderBy(
            desc(schema.automationRuns.startedAt),
            desc(schema.automationRuns.id),
          )
          .limit(limit);
        const problemOf = await loadRunProblems({ db, runs: rows, displayName: displayNameOf });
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
            ...problemOf(row.id),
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

    listArtifacts: os.listArtifacts.handler(async ({ input, context }) => {
      // The caller's read scope on automations is part of the query, so the
      // page and its cursor only ever cover readable automations.
      const page = await dispatchDeps.artifactStore.list({
        scope: readScopeOf({ context }),
        automationId: input.automationId,
        key: input.key,
        type: input.type,
        state: input.state,
        limit: input.limit,
        cursor: input.cursor,
      });
      return {
        items: page.items.map((item) => ({
          id: item.id,
          automationId: item.automationId,
          automationName: item.automationName,
          runId: item.runId,
          stepId: item.stepId,
          actionId: item.actionId,
          artifactType: item.artifactType,
          data: item.data,
          contextKey: item.contextKey,
          key: item.key,
          closedAt: item.closedAt ?? undefined,
          createdAt: item.createdAt,
        })),
        nextCursor: page.nextCursor,
      };
    }),

    getRun: os.getRun.handler(async ({ input }) => {
      const runRow = await db
        .select()
        .from(schema.automationRuns)
        // Scope by automationId too: parent authorized `input.automationId`,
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
        throw notFound({ what: "Run", id: input.id });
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

      const problemOf = await loadRunProblems({ db, runs: [run], displayName: displayNameOf });
      return {
        run: mapRunRow({ row: run, problem: problemOf(run.id) }),
        steps: stepRows.map((row) => mapStepRow(row)),
        artifacts: artifactRows.map((row) => mapArtifactRow(row)),
      };
    }),

    cancelRun: os.cancelRun.handler(async ({ input }) => {
      const runRow = await db
        .select()
        .from(schema.automationRuns)
        // Scope by automationId too (parent authorized `input.automationId`),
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
        throw notFound({ what: "Run", id: input.id });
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

      // Atomic: marking the run cancelled and tearing down its wait locks +
      // durable state must commit together. Without the transaction a failure
      // after the status update left the wait lock behind, so a later trigger
      // event could resume a run that is already marked cancelled. The run may
      // end by itself since it was read; what it ended as then stands.
      const cancelled = await db.transaction(async (tx) => {
        const updated = await tx
          .update(schema.automationRuns)
          .set({
            status: "cancelled",
            errorMessage: "Canceled by an operator",
            finishedAt: new Date(),
          })
          .where(
            and(
              eq(schema.automationRuns.id, input.id),
              inArray(schema.automationRuns.status, [...ACTIVE_RUN_STATUSES]),
            ),
          )
          .returning({ id: schema.automationRuns.id });
        // An execution in progress finds its state row gone before its next
        // step, and stops.
        await deleteSuspendedState({ tx, runIds: updated.map(({ id }) => id) });
        return updated.length > 0;
      });
      if (!cancelled) return { success: true };
      // Runs waiting behind it may start now (`queued` mode).
      await dispatchDeps.requestQueueDrain?.({ automationId: run.automationId });

      await signalService.broadcast({
        signal: AUTOMATION_RUN_COMPLETED,
        payload: {
          runId: input.id,
          automationId: run.automationId,
        },
      });

      logger.info(`Canceled automation run ${input.id}`);
      return { success: true };
    }),

    // ─── Registry introspection ──────────────────────────────────────────

    listTriggers: os.listTriggers.handler(async () => {
      const items: TriggerInfo[] = triggerRegistry
        .getTriggers()
        .map((t) => ({
          qualifiedId: t.qualifiedId,
          displayName: resolveText(t.label),
          description: resolveOptionalText(t.description),
          category: t.category,
          ownerPluginId: t.ownerPluginId,
          payloadSchema: t.payloadJsonSchema,
          configSchema: t.configJsonSchema,
          contextKeyLabel: resolveOptionalText(t.contextKeyLabel),
          connectionProviderId: t.connectionProviderId,
          pickerGroup: t.pickerGroup,
          providesSubject: t.subjectProvision,
          requiredAccessRules: t.requiredAccessRules?.map((rule) => rule.qualifiedId),
          outcome: t.outcome
            ? {
                domain: t.outcome.domain,
                entityKind: t.outcome.entityKind,
                noun: t.outcome.noun,
                shape: t.outcome.shape,
                targetDimensions: t.outcome.targetDimensions,
                conditionLabel: t.outcome.conditionLabel,
                supportsAggregate: t.outcome.supportsAggregate,
                supportsHeldSince: t.outcome.supportsHeldSince ?? false,
              }
            : undefined,
        }));
      return { items };
    }),

    listOutcomes: os.listOutcomes.handler(async () => ({
      items: targets
        ? listOutcomeInfos({
            outcomes: targets.outcomeRegistry,
            hasTrigger: (id) => triggerRegistry.getTrigger(id)?.outcome !== undefined,
          })
        : [],
    })),

    // ─── Targets (outcome triggers / conditions) ────────────────────────

    searchTargetOptions: os.searchTargetOptions.handler(
      async ({ input, context }) => {
        const reader = targets
          ? await targets.readerFor(context.user)
          : undefined;
        if (!targets || !reader) {
          return {
            dimension: input.dimension,
            available: false,
            message: "No installed plugin provides anything to pick.",
            options: [],
          };
        }
        return searchTargetOptionsFor({
          input,
          providers: targets.targetRegistry,
          reader,
        });
      },
    ),

    previewTarget: os.previewTarget.handler(async ({ input, context }) => {
      const reader = targets ? await targets.readerFor(context.user) : undefined;
      if (!targets || !reader) {
        return {
          available: false,
          message:
            "No installed plugin provides systems to pick, so nothing matches.",
          systems: [],
          systemCount: 0,
          truncated: false,
          hiddenCount: 0,
          dimensions: [],
          environmentScope: { exclude: [] },
          issues: [],
        };
      }
      return previewTargetFor({
        input,
        providers: targets.targetRegistry,
        outcomes: targets.outcomeRegistry,
        reader,
        hasProviders: targets.targetRegistry.hasProviders(),
      });
    }),

    listActions: os.listActions.handler(async () => {
      const items = actionRegistry.getActions().map((a) => ({
        qualifiedId: a.qualifiedId,
        displayName: resolveText(a.label),
        description: resolveOptionalText(a.description),
        category: a.category,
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
        displayName: resolveText(t.label),
        description: resolveOptionalText(t.description),
        ownerPluginId: t.ownerPluginId,
        schema: t.jsonSchema,
        ...(t.lifecycle
          ? {
              closesWhen: {
                entityKind: t.lifecycle.entityKind,
                description: resolveText(t.lifecycle.description),
              },
            }
          : {}),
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
          throw notFound({ what: "Migration failure", id: input.id });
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
        // Scope by automationId too (parent authorized `input.automationId`),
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
        throw notFound({ what: "Run", id: input.runId });
      }

      const [artifactRows, runState] = await Promise.all([
        db
          .select()
          .from(schema.automationArtifacts)
          .where(eq(schema.automationArtifacts.runId, input.runId))
          .orderBy(asc(schema.automationArtifacts.createdAt)),
        dispatchDeps.runStateStore.load(input.runId),
      ]);

      // Redacted exactly like getExampleScope, so every editor test tool
      // shows identical values for the same run.
      const context = redactReplayContext({
        context: await buildReplayContext({
          deps: dispatchDeps,
          run: {
            triggerEventId: run.triggerEventId,
            triggerPayload: run.triggerPayload,
          },
          artifacts: artifactRows,
          scopeSnapshot: runState?.scopeSnapshot,
        }),
      });

      return { context, scopeSnapshotAvailable: runState !== undefined };
    }),

    // ─── Explain / test ──────────────────────────────────────────────────

    explainRun: os.explainRun.handler(async ({ input, context }) => {
      const [automation, loaded] = await Promise.all([
        automationStore.getById(input.automationId),
        loadRunWithSteps({ runId: input.runId, automationId: input.automationId }),
      ]);
      if (!automation) {
        throw notFound({ what: "Automation", id: input.automationId });
      }
      // The run's durable scope (kept while it runs or waits) is what its
      // conditions read; without it, read health the way dispatch does.
      const runState = await dispatchDeps.runStateStore.load(input.runId);
      const runAs = await resolveRunAsAccount({
        deps: dispatchDeps,
        runAs: automation.runAs,
      });
      const state = await resolveExplainState({
        snapshot: runState?.scopeSnapshot,
        definition: automation.definition,
        contextKey: loaded.run.contextKey ?? null,
        healthStateProvider: dispatchDeps.healthStateProvider,
        logger,
        outcomes: { deps: dispatchDeps, runAs: automation.runAs },
        runAsAccess: runAs.access,
        subject: loaded.run.subject ?? undefined,
      });
      const artifacts = await buildReplayArtifacts({
        rows: loaded.artifactRows,
        deps: dispatchDeps,
      });
      const draft = await explainWithNames({
        loadNames: readerNames(context),
        explain: (names) =>
          explainRun({
            run: loaded.run,
            steps: loaded.steps,
            definition: automation.definition,
            artifacts,
            filters: dispatchDeps.filters,
            state,
            displayName: displayNameOf,
            names,
          }),
      });
      return finishRunExplanation(draft);
    }),

    checkEvent: os.checkEvent.handler(async ({ input, context }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw notFound({ what: "Automation", id: input.automationId });
      }
      const picked = await pickEventPayload({
        automation,
        triggerId: input.triggerId,
        runId: input.runId,
        payload: input.member ? undefined : input.payload,
      });
      // Outcome triggers: target -> outcome edge -> behavior, read the way
      // the dispatch gate reads them (as the run-as account), with a picked
      // member's realistic change when the editor asked for one.
      const outcomeTriggers = automation.definition.triggers.filter(
        (t) =>
          t.target !== undefined &&
          (input.triggerId === undefined ||
            (t.id ?? deriveTriggerId(t)) === input.triggerId),
      );
      const { checks: outcomeChecks, memberPayload } =
        outcomeTriggers.length > 0
          ? await buildOutcomeChecks({
              deps: dispatchDeps,
              reads: { loadTransitions },
              automation: {
                id: automation.id,
                name: automation.name,
                status: automation.status,
                definition: automation.definition,
                runAs: automation.runAs ?? null,
              },
              triggers: outcomeTriggers,
              payload: picked.payload,
              member: input.member,
            })
          : { checks: undefined, memberPayload: undefined };
      if (memberPayload) {
        picked.payload = memberPayload;
        picked.source = "sample";
        picked.fromRun = undefined;
        picked.eventAt = undefined;
      }
      // Health as dispatch reads it: what the recorded run saw when its
      // saved scope is still kept, else a live read for the trigger's
      // context system (the same `enrichScopeWithState` dispatch calls).
      const runState = picked.fromRun
        ? await dispatchDeps.runStateStore.load(picked.fromRun.id)
        : undefined;
      const firstTrigger = automation.definition.triggers.find(
        (t) =>
          input.triggerId === undefined ||
          (t.id ?? deriveTriggerId(t)) === input.triggerId,
      );
      const contextKey = picked.fromRun
        ? picked.fromRun.contextKey
        : (firstTrigger
            ? await triggerRegistry
                .getTrigger(firstTrigger.event)
                ?.contextKey?.({ payload: picked.payload })
            : undefined) ?? null;
      const runAs = await resolveRunAsAccount({
        deps: dispatchDeps,
        runAs: automation.runAs,
      });
      const readProblems = new Map<string, readonly string[]>();
      const visiblePayloads = new Map<string, Record<string, unknown>>();
      for (const declared of automation.definition.triggers) {
        const triggerId = declared.id ?? deriveTriggerId(declared);
        const trigger = triggerRegistry.getTrigger(declared.event);
        const { payload } = picked;
        if (runAs.state === "deleted") {
          readProblems.set(triggerId, [RUN_AS_DELETED_ERROR]);
          continue;
        }
        // A sample names made-up objects nobody can read, so only what does not
        // depend on them is checked.
        if (picked.source === "sample") {
          if (runAs.access) {
            readProblems.set(
              triggerId,
              missingRuleProblems({ trigger, runAsAccess: runAs.access }),
            );
          }
          continue;
        }
        const problems = await eventReadProblems({
          deps: dispatchDeps,
          trigger,
          payload,
          entity: await entityOfPayload({ deps: dispatchDeps, trigger, payload }),
          runAsAccess: runAs.access,
        });
        readProblems.set(triggerId, problems);
        if (problems.length > 0) continue;
        visiblePayloads.set(
          triggerId,
          await visiblePayloadOf({ trigger, payload, runAsAccess: runAs.access }),
        );
      }
      const state = await resolveExplainState({
        snapshot: runState?.scopeSnapshot,
        definition: automation.definition,
        contextKey,
        healthStateProvider: dispatchDeps.healthStateProvider,
        logger,
        outcomes: { deps: dispatchDeps, runAs: automation.runAs },
        runAsAccess: runAs.access,
        subject: resolveRunSubject({
          trigger: firstTrigger ? triggerRegistry.getTrigger(firstTrigger.event) : undefined,
          payload: picked.payload,
        }),
      });
      const draft = await explainWithNames({
        loadNames: readerNames(context),
        explain: (names) =>
          checkEvent({
            definition: automation.definition,
            triggerId: input.triggerId,
            payload: picked.payload,
            source: picked.source,
            eventAt: picked.eventAt,
            filters: dispatchDeps.filters,
            getTrigger: (event) => triggerRegistry.getTrigger(event),
            state,
            outcomeChecks,
            readProblems,
            visiblePayloads,
            names,
          }),
      });
      return finishEventCheck(draft);
    }),

    getExampleScope: os.getExampleScope.handler(async ({ input }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw notFound({ what: "Automation", id: input.automationId });
      }
      // The requested run (debug from a past run) or the latest one. Always
      // filtered by the authorized automation id, so a run id of another
      // automation finds nothing and falls back to the schema example.
      const [run] = await db
        .select()
        .from(schema.automationRuns)
        .where(
          input.runId
            ? and(
                eq(schema.automationRuns.id, input.runId),
                eq(schema.automationRuns.automationId, input.automationId),
              )
            : eq(schema.automationRuns.automationId, input.automationId),
        )
        .orderBy(desc(schema.automationRuns.startedAt))
        .limit(1);
      const artifactRows = run
        ? await db
            .select()
            .from(schema.automationArtifacts)
            .where(eq(schema.automationArtifacts.runId, run.id))
            .orderBy(asc(schema.automationArtifacts.createdAt))
        : [];
      const event = run
        ? undefined
        : (input.triggerEvent ?? automation.definition.triggers[0]?.event);
      const registered = event ? triggerRegistry.getTrigger(event) : undefined;
      return resolveExampleScope({
        requestedRunId: input.runId,
        run,
        artifacts: await buildReplayArtifacts({
          rows: artifactRows,
          deps: dispatchDeps,
        }),
        sample: {
          event,
          payload: registered
            ? sampleEventPayload(registered.payloadJsonSchema)
            : undefined,
        },
      });
    }),

    testStep: os.testStep.handler(async ({ input, context }) => {
      const automation = await automationStore.getById(input.automationId);
      if (!automation) {
        throw notFound({ what: "Automation", id: input.automationId });
      }
      // The caller hands in the step, and it runs with the service account and
      // the secrets of the automation. So a test asks for what saving the same
      // step would ask for. A preview renders text and touches neither.
      if (input.mode !== "preview") {
        if (automation.runAs) {
          await assertCanBindRunAs(automation.runAs, context, {
            allowMissing: true,
          });
        }
        assertSecretReferencesAllowed({
          context,
          previous: automation.definition,
          next: input.action,
        });
        assertStoredSecretUseAllowed(
          resolveStepSecretAccess({
            user: context.user,
            path: "action.config",
            step: input.action,
            stored: automation.definition,
            getActionSchema,
          }),
        );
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
  displayName,
}: {
  db: SafeDatabase<typeof schema>;
  automationIds: ReadonlyArray<string>;
  displayName: ActionName;
}): Promise<Map<string, NonNullable<AutomationListItem["lastRun"]>>> {
  const result = new Map<string, NonNullable<AutomationListItem["lastRun"]>>();
  if (automationIds.length === 0) return result;
  const rows = await db
    .selectDistinctOn([schema.automationRuns.automationId], {
      id: schema.automationRuns.id,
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
  const problemOf = await loadRunProblems({ db, runs: rows, displayName });
  for (const row of rows) {
    const status = RunStatusSchema.safeParse(row.status);
    if (!status.success) continue;
    result.set(row.automationId, {
      status: status.data,
      startedAt: row.startedAt,
      errorMessage: row.errorMessage ?? undefined,
      ...problemOf(row.id),
    });
  }
  return result;
}

import { z } from "zod";
import {
  createClientDefinition,
  PaginatedResult,
  PaginationInput,
  proc,
  ResourceIdSchema,
  whenInput,
} from "@checkstack/common";
import { automationAccess, automationResourceTypes } from "./access";
import {
  projectAutomationListForModel,
  projectAutomationTemplatesForModel,
  projectMigrationFailuresForModel,
  projectRunForModel,
  projectRunListForModel,
  projectSystemRunsForModel,
} from "./ai-projections";
import { pluginMetadata } from "./plugin-metadata";
import { AutomationTemplateInfoSchema } from "./templates";
import {
  CheckEventInputSchema,
  EventCheckResultSchema,
  ExampleScopeInputSchema,
  ExampleScopeResultSchema,
  ExplainRunInputSchema,
  RunExplanationSchema,
  StepTestInputSchema,
  StepTestResultSchema,
} from "./explain-schemas";
import {
  ReplayScopeInputSchema,
  ReplayScopeResultSchema,
  ScriptTestInputSchema,
  ScriptTestResultSchema,
} from "./script-test-schemas";
import {
  ActionInfoSchema,
  OutcomeInfoSchema,
  ArtifactTypeInfoSchema,
  AutomationArtifactSchema,
  AutomationRunSchema,
  AutomationRunStepSchema,
  AutomationGroupSchema,
  AutomationSchema,
  SavedAutomationSchema,
  AutomationListItemSchema,
  AutomationStatusSchema,
  CreateAutomationInputSchema,
  ListArtifactsInputSchema,
  ListArtifactsResultSchema,
  ListRunsInputSchema,
  ListRunsForSystemInputSchema,
  SystemAutomationRunsSchema,
  ManualRunInputSchema,
  TriggerInfoSchema,
  UpdateAutomationInputSchema,
  ValidateDefinitionInputSchema,
  ValidateDefinitionResultSchema,
} from "./schemas";
import {
  PreviewTargetInputSchema,
  PreviewTargetResultSchema,
  SearchTargetOptionsInputSchema,
  SearchTargetOptionsResultSchema,
} from "./target-schema";
import { emitsSignal } from "@checkstack/signal-common";
import { AUTOMATION_DEFINITION_CHANGED } from "./signals";
import { automationAiTools } from "./ai-tools";
import { runRetentionSettings } from "./retention-settings";

/**
 * Automation RPC contract. Mirrors the integration-common pattern: each
 * procedure is built via `proc()` with `userType`, `operationType`, and
 * `access` metadata so `autoAuthMiddleware` enforces auth + access checks
 * automatically.
 *
 * Read operations require `automationAccess.read`. Anything that mutates
 * state, runs an automation, or returns potentially sensitive registry
 * metadata that gates editor UIs requires `automationAccess.manage`.
 */
export const automationContract = {
  // ─── Automations CRUD ──────────────────────────────────────────────────

  listAutomations: proc({
    ai: {
      label: "List automations",
      effect: "read",
      description:
        "List automations with their status, group, trigger summary and most recent run. Filter by status, group or system (automations that ran for it), or pass query to match name or description text. Use this to find an automation id, or to see which automations are failing.",
      core: true,
      projectResult: projectAutomationListForModel,
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // PaginatedResult wraps items in `{ items: [...], total, limit, offset }`.
    // Each item has a string `.id` equal to the automation id used in grants
    // (resourceType "automation.automation", resourceId = automation.id).
    instanceAccess: { by: "listFilter" },
  })
    .input(
      PaginationInput.extend({
        status: AutomationStatusSchema.optional(),
        group: AutomationGroupSchema.optional(),
        /** Case-insensitive substring match on the automation name or description. */
        query: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe("Match text in the name or description."),
        /** Only automations that have run for this system (a system UUID). */
        systemId: ResourceIdSchema
          .optional()
          .describe("Only automations that ran for this system."),
      }),
    )
    .output(PaginatedResult(AutomationListItemSchema)),

  /**
   * Distinct, non-null group values across all automations, sorted
   * alphabetically. Powers the edit-page group picker's "pick existing"
   * suggestions.
   */
  listAutomationGroups: proc({
    ai: {
      label: "List automation groups",
      effect: "read",
      description:
        "List the distinct group names used to organize automations. Use this to pick a group for {{tool:automation.listAutomations}} or for a new automation.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Utility list — returns distinct group name strings, no automation instance
    // to scope on. Reachable by any team-scoped automation manager editing their
    // automation, so gate by ANY automation grant (type-scoped), not the global rule.
    instanceAccess: { by: "type" },
  }).output(z.object({ groups: z.array(z.string()) })),

  getAutomation: proc({
    ai: {
      label: "Get automation",
      effect: "read",
      description:
        "Get one automation with its full definition (triggers, conditions, actions) and skippedEvents, the events it turned away because it was busy. Find the id with {{tool:automation.listAutomations}}.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Single-resource pre-check: grants are keyed per-automation id.
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the automation."),
      }),
    )
    .output(AutomationSchema),

  /**
   * Curated example-automation templates contributed by core + plugins, for
   * the "create new automation" picker. Read-gated: viewing a starting point
   * is part of authoring and never creates anything on its own.
   */
  listAutomationTemplates: proc({
    ai: {
      label: "List automation templates",
      effect: "read",
      description:
        "List the ready-made automation templates (example automations) on this instance with id, name, description, category, what each needs (requirements: a Jira or AI connection and so on, each with satisfied and a setupPath) and ready (all requirements met). Start a new automation from a fitting template, preferring ready ones; tell the user what an unready one still needs.",
      projectResult: projectAutomationTemplatesForModel,
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Static template catalog — no automation instance to scope on. A team
    // member who may CREATE automations opens the "new automation" picker, so
    // gate by ANY automation grant (creator included) rather than the global rule.
    instanceAccess: { by: "type" },
  }).output(z.object({ items: z.array(AutomationTemplateInfoSchema) })),

  /**
   * One template with its full seedable definition and requirements, so an
   * agent can start a draft from it (the list projects the definition away).
   * Also resolves an id the template was served under before it moved.
   */
  getAutomationTemplate: proc({
    ai: {
      label: "Get automation template",
      effect: "read",
      description:
        "Get one automation template with its full definition (triggers, conditions, actions) and requirements, to start a new automation from it. Find the id with {{tool:automation.listAutomationTemplates}}. Replace every REPLACE_ placeholder with a real value (a user, a connection, a system) before proposing.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Same static catalog as `listAutomationTemplates`.
    instanceAccess: { by: "type" },
  })
    .input(
      z.object({
        id: z
          .string()
          .min(1)
          .max(200)
          .describe("Template id from the template list."),
      }),
    )
    .output(AutomationTemplateInfoSchema),

  createAutomation: proc({
    docs: {
      summary: "Create an automation from a full definition",
      sideEffects: [
        "Stores the automation and writes an owning-team grant for the creator's team.",
      ],
      notes: [
        "Agents create automations through the propose tool, which validates the draft first.",
      ],
      idempotent: false,
    },
    ai: { handTool: automationAiTools.propose },
    emits: emitsSignal({
      signal: AUTOMATION_DEFINITION_CHANGED,
      payload: ({ output }: { input: unknown; output: { id: string } }) => ({
        action: "created",
        automationId: output.id,
      }),
    }),
    operationType: "mutation",
    userType: "authenticated",
    access: [automationAccess.manage],
    // CREATE mode: the middleware reads `input.teamId` to resolve the owning
    // team and, after the handler returns, writes an owning-team grant keyed
    // (resourceType="automation.automation", resourceId=<output.id>).
    // `idField: "id"` points to the top-level `id` on the AutomationSchema
    // output, which is the automation's UUID string.
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
    accessNote: {
      summary:
        "additionally, if you set `runAs`, that service account must not hold " +
        "access rules you lack - you cannot escalate by running an automation as " +
        "a more-privileged principal (`isApplicationBindable`). A " +
        "${{ secrets.NAME }} reference in the definition (e.g. a script " +
        "action's secretEnv) requires global automation manage OR " +
        "secrets.secret-reference.operate (write-access.ts). Every id in an " +
        "outcome trigger or outcome condition target (systems, groups, " +
        "environments, teams, exclude) must exist and be readable by you " +
        "(target-save-checks.ts); a group counts as readable only when every " +
        "system in it is.",
    },
  })
    .input(CreateAutomationInputSchema)
    .output(SavedAutomationSchema),

  updateAutomation: proc({
    docs: {
      summary: "Change an automation's definition, schedule or settings",
      notes: [
        "Changing `runAs` (or the definition of an automation that runs as a service account) requires the account not to hold access rules you lack.",
      ],
      idempotent: true,
    },
    ai: { handTool: automationAiTools.update },
    emits: emitsSignal({
      signal: AUTOMATION_DEFINITION_CHANGED,
      payload: ({ output }: { input: unknown; output: { id: string } }) => ({
        action: "updated",
        automationId: output.id,
      }),
    }),
    operationType: "mutation",
    userType: "authenticated",
    access: [automationAccess.manage],
    // UpdateAutomationInputSchema has `.id` — the automation being updated.
    instanceAccess: { by: "id", idParam: "id" },
    gitops: { kind: "Automation", idParam: "id" },
    accessNote: {
      summary:
        "additionally, if you change `runAs` - or change the definition of an " +
        "automation that already runs as a service account - that account must " +
        "not hold access rules you lack (`isApplicationBindable`), so you cannot " +
        "rewrite what a more-privileged principal runs. A NEWLY added " +
        "${{ secrets.NAME }} reference requires global automation manage OR " +
        "secrets.secret-reference.operate (write-access.ts). Using a stored " +
        "secret in a new way (in another step, with another destination such as " +
        "a webhook URL, or read by a changed script) requires the same " +
        "(destination-secret-access.ts); otherwise re-enter the secret. When " +
        "the definition changes, every outcome target id must be readable by you (target-save-checks.ts); an id that was already " +
        "stored and has since been deleted is tolerated.",
    },
  })
    .route({ method: "PATCH" })
    .input(UpdateAutomationInputSchema)
    .output(SavedAutomationSchema),

  deleteAutomation: proc({
    docs: {
      summary: "Delete an automation",
      sideEffects: [
        "Deletes the automation and removes its team grants.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete automation",
      effect: "destructive",
      id: "automation.delete",
      description: "Delete an automation by id. Destructive and cannot be undone. Find the id with the automation read tools first.",
      preview: {
        summary: "Delete automation \"{current.name}\". This is permanent.",
        current: {
          procedure: "getAutomation",
          args: {
            id: "id",
          },
          notFound: "No automation found with that id. List automations first to get a valid id.",
        },
      },
    },
    emits: emitsSignal({
      signal: AUTOMATION_DEFINITION_CHANGED,
      payload: ({ input }: { input: { id: string }; output: unknown }) => ({
        action: "deleted",
        automationId: input.id,
      }),
    }),
    userType: "authenticated",
    access: [automationAccess.manage],
    // Single-resource pre-check: grants are keyed per-automation id.
    instanceAccess: { by: "id", idParam: "id" },
    gitops: { kind: "Automation", idParam: "id" },
    deletes: { resourceType: automationResourceTypes.automation, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the automation to delete."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  toggleAutomation: proc({
    docs: {
      summary: "Enable or disable an automation",
      sideEffects: [
        "Stores the enabled flag; a disabled automation stops firing on its triggers.",
        "Broadcasts a realtime definition-changed signal.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No automation has this id." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Toggle automation",
      effect: "mutate",
      description:
        "Enable or disable an automation by id. A disabled automation no longer fires on its triggers. Find the id with {{tool:automation.listAutomations}}.",
    },
    emits: emitsSignal({
      signal: AUTOMATION_DEFINITION_CHANGED,
      payload: ({ input }: { input: { id: string }; output: unknown }) => ({
        action: "updated",
        automationId: input.id,
      }),
    }),
    userType: "authenticated",
    access: [automationAccess.manage],
    // Single-resource pre-check: grants are keyed per-automation id.
    instanceAccess: { by: "id", idParam: "id" },
    gitops: { kind: "Automation", idParam: "id" },
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the automation."),
        enabled: z.boolean().describe("true enables the automation, false disables it."),
      }),
    )
    .output(AutomationSchema),

  // ─── Definition validation ─────────────────────────────────────────────

  validateDefinition: proc({
    ai: {
      label: "Validate automation definition",
      effect: "read",
      description:
        "Validate a drafted automation definition against the live trigger, action and artifact registries and return any errors. Persists nothing.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [automationAccess.read],
    // Stateless validation utility — input is definition content, no automation
    // id. A team-scoped automation manager validates a draft in the editor, so
    // gate by ANY automation grant (type-scoped), not the global rule.
    instanceAccess: { by: "type" },
  })
    .input(ValidateDefinitionInputSchema)
    .output(ValidateDefinitionResultSchema),

  // ─── Manual run ────────────────────────────────────────────────────────

  manualRun: proc({
    docs: {
      summary: "Start a run of an automation right now",
      description: "Runs the automation as if one of its triggers had fired, with the payload you provide. The run is attributed to the caller. Inspect it afterwards with `automation.getRun`.",
      sideEffects: [
        "Executes the automation's actions with all of their real side effects.",
        "Creates a run record and broadcasts a realtime run-completed signal.",
      ],
      notes: [
        "Uses the trigger named by `triggerId`, or the first trigger when omitted.",
        "The returned run id identifies the run record; read its status with automation.getRun.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No automation has this id." },
        { code: "BAD_REQUEST", when: "The named trigger does not exist on the automation, or it has no triggers." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Run automation manually",
      effect: "mutate",
      description:
        "Start a run of an automation now, with an optional trigger id and payload. This executes the automation's actions, which can have real side effects. Returns the run id; inspect it with {{tool:automation.getRun}}. Find the automation id with {{tool:automation.listAutomations}}.",
    },
    userType: "authenticated",
    access: [automationAccess.operate],
    // ManualRunInputSchema has `.automationId` — the automation being run.
    // Pre-check ensures the caller may operate (run) this specific automation;
    // a team grant authorizes operate at its manage level.
    instanceAccess: { by: "id", idParam: "automationId" },
  })
    .input(ManualRunInputSchema)
    .output(z.object({ runId: z.string() })),

  // ─── Runs / history ────────────────────────────────────────────────────

  listRuns: proc({
    ai: {
      label: "List automation runs",
      effect: "read",
      description:
        "List automation runs, newest first, optionally for one automation and filtered by result (for example failed or finished_with_errors). Use this to find a run id when debugging. A run with failedSteps above 0 did not fully succeed, even when its status is success; `problem` says why. Status pending is a run that waits for the run before it (mode queued).",
      projectResult: projectRunListForModel,
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // The handler filters by the caller's read scope on the PARENT automation,
    // with or without `automationId`: "all runs" are the runs of every
    // automation the caller may read.
    instanceAccess: { by: "listFilter" },
  })
    .input(ListRunsInputSchema)
    .output(PaginatedResult(AutomationRunSchema)),

  listRunsForSystem: proc({
    ai: {
      label: "List automation runs for system",
      effect: "read",
      description:
        "List the automation runs that were about one system, newest first, grouped by automation, with each run's status and problem. A run started by an incident or a maintenance is listed for every system it affects. Use it to see which automations acted on a system and which of them failed. Get the system id from {{tool:catalog.listSystems}}; open one run with {{tool:automation.getRun}}.",
      projectResult: projectSystemRunsForModel,
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Post-filter by the PARENT automation (each group's `id`): a team-scoped
    // caller sees only automations they can read.
    instanceAccess: { by: "listFilter" },
  })
    .input(ListRunsForSystemInputSchema)
    .output(SystemAutomationRunsSchema),

  listArtifacts: proc({
    docs: {
      summary: "List results of an automation across the automations you can read",
      description:
        "Artifacts are the records automation steps produce (an incident opened, a Jira issue filed, a message sent). Each has a key (what it is about, usually a system id) and is open until its type's lifecycle or a close_artifact step closes it. Newest first, keyset-paged with `cursor`.",
      notes: [
        "Only artifacts of automations the caller can read are returned; the filter runs before the page is cut.",
        "`state` defaults to open.",
      ],
    },
    ai: {
      label: "List results of an automation",
      effect: "read",
      description:
        "List results of an automation (incidents opened, Jira issues filed, messages sent by automation steps), newest first, filtered by automation, key (usually the system id the artifact is about), type and open/closed state. Use it to see what an automation is tracking for a system, or to check what find_artifact would match. Pass nextCursor as cursor for the next page. Automation ids come from {{tool:automation.listAutomations}}; artifact types from {{tool:automation.listCapabilities}}.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // A list over the PARENT automation: the read scope on automations is
    // applied to the artifact query (by `automation_id`) before the page is cut.
    instanceAccess: { by: "listFilter" },
  })
    .input(ListArtifactsInputSchema)
    .output(ListArtifactsResultSchema),

  getRun: proc({
    ai: {
      label: "Get automation run",
      effect: "read",
      description:
        "Get one automation run with every step's status, error and result, plus the artifacts it produced. Use this to find why a run failed. Run ids come from {{tool:automation.listRuns}}; automationId is the owning automation.",
      projectResult: projectRunForModel,
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Scope by the PARENT automation: the caller passes the owning `automationId`
    // (always in the run-detail URL), and the handler additionally filters the
    // run fetch by it, so a caller cannot read another automation's run by
    // pairing its run id with an automationId they happen to hold a grant on.
    instanceAccess: { by: "parent", type: automationResourceTypes.automation, action: "read", idParam: "automationId" },
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the run."),
        automationId: ResourceIdSchema
          .describe("Id of the automation that owns the run."),
      }),
    )
    .output(
      z.object({
        run: AutomationRunSchema,
        steps: z.array(AutomationRunStepSchema),
        artifacts: z.array(AutomationArtifactSchema),
      }),
    ),

  cancelRun: proc({
    docs: {
      summary: "Cancel an in-flight automation run",
      sideEffects: [
        "Marks the run canceled and removes its pending wait locks and durable state in one transaction, so a later trigger event cannot resume it.",
      ],
      notes: [
        "A run already finished (success, failed, cancelled or skipped) is a no-op that returns success.",
        "The run must belong to the given `automationId`.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No run with this id exists on that automation." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Cancel automation run",
      effect: "destructive",
      names: {
        id: { noun: "run", read: { procedure: "getRun", args: { id: "id", automationId: "automationId" }, items: "run", label: "run started {current.startedAt}" } },
      },
      description:
        "Cancel an in-flight automation run, or one that waits for the run before it (status pending). The run stops and its remaining steps do not execute (a waiting run never starts); this cannot be resumed. Run ids come from {{tool:automation.listRuns}}.",
    },
    userType: "authenticated",
    access: [automationAccess.operate],
    // Scope by the PARENT automation at the level that also starts a run: the
    // caller passes the owning `automationId` and the handler filters the run
    // fetch by it, so a caller cannot cancel another automation's run by
    // pairing its run id with an automationId they hold a grant on.
    instanceAccess: { by: "parent", type: automationResourceTypes.automation, action: "operate", idParam: "automationId" },
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the run."),
        automationId: ResourceIdSchema
          .describe("Id of the automation that owns the run."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ─── Registry introspection ────────────────────────────────────────────

  listTriggers: proc({
    docs: {
      summary: "List the trigger types available in the automation editor",
      description: "Registry catalog for the editor. Agents get the same information from `automation.listCapabilities`.",
    },
    ai: { handTool: automationAiTools.listCapabilities },
    operationType: "query",
    userType: "authenticated",
    access: [automationAccess.read],
    // Registry catalog — no automation instance to scope on. Shown in the
    // editor, so gate by ANY automation grant (type-scoped), not the global rule.
    instanceAccess: { by: "type" },
  }).output(z.object({ items: z.array(TriggerInfoSchema) })),

  listActions: proc({
    docs: {
      summary: "List the action types available in the automation editor",
      description: "Registry catalog for the editor. Agents get the same information from `automation.listCapabilities`.",
    },
    ai: { handTool: automationAiTools.listCapabilities },
    operationType: "query",
    userType: "authenticated",
    access: [automationAccess.read],
    // Registry catalog — no automation instance to scope on. Shown in the
    // editor, so gate by ANY automation grant (type-scoped), not the global rule.
    instanceAccess: { by: "type" },
  }).output(z.object({ items: z.array(ActionInfoSchema) })),

  listArtifactTypes: proc({
    docs: {
      summary: "List the artifact types an automation run can produce",
      description: "Registry catalog for the editor. Agents get the same information from `automation.listCapabilities`.",
    },
    ai: { handTool: automationAiTools.listCapabilities },
    operationType: "query",
    userType: "authenticated",
    access: [automationAccess.read],
    // Registry catalog — no automation instance to scope on. Shown in the
    // editor, so gate by ANY automation grant (type-scoped), not the global rule.
    instanceAccess: { by: "type" },
  }).output(z.object({ items: z.array(ArtifactTypeInfoSchema) })),

  listOutcomes: proc({
    docs: {
      summary: "List the outcomes available as automation triggers and conditions",
      description:
        "Registry catalog of purpose-specific outcomes (System goes down, System is in maintenance, ...) for the editor's Outcomes tab, including condition-only outcomes that listTriggers does not have. Agents get the same information from `automation.listCapabilities`.",
    },
    ai: { handTool: automationAiTools.listCapabilities },
    operationType: "query",
    userType: "authenticated",
    access: [automationAccess.read],
    // Registry catalog - no automation instance to scope on. Shown in the
    // editor, so gate by ANY automation grant (type-scoped), not the global rule.
    instanceAccess: { by: "type" },
  }).output(z.object({ items: z.array(OutcomeInfoSchema) })),

  // ─── Targets (outcome triggers / conditions) ─────────────────────────

  searchTargetOptions: proc({
    docs: {
      summary: "Search the systems, groups, environments or teams an automation can target",
      description:
        "Backs the target picker of outcome triggers and conditions. Options come from the target providers registered on this instance; with none registered the result is empty and says so. Only options the caller can see are returned.",
    },
    ai: {
      label: "Search automation target options",
      effect: "read",
      description:
        "Find the ids to put in an automation target: search systems, groups, environments or teams by name (dimension plus query). Use it before {{tool:automation.previewTarget}} to build the target of an outcome trigger or outcome condition, e.g. 'all systems in group payments' or 'systems owned by team SRE'.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Editor helper with no automation instance to scope on. A team-scoped
    // automation manager needs it, so gate by ANY automation grant.
    instanceAccess: { by: "type" },
  })
    .input(SearchTargetOptionsInputSchema)
    .output(SearchTargetOptionsResultSchema),

  previewTarget: proc({
    docs: {
      summary: "Preview which systems an automation target matches",
      description:
        "Resolves a target (systems, groups, environments, teams, exclude) the way dispatch does and lists the matching systems the caller can see, how many are hidden, and what each part contributed. With an outcomeId, only the dimensions that outcome supports are accepted and its instances are counted. Nothing is saved.",
    },
    ai: {
      label: "Preview automation target",
      effect: "read",
      description:
        "Check which systems an automation target matches before proposing it: returns the matching systems by name, how many you cannot see, the instance count for an outcome, and one line per target part (group, environment, team, exclusion), plus any problem that would block saving. Find ids with {{tool:automation.searchTargetOptions}}; propose the automation with {{tool:automation.propose}}.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Editor helper with no automation instance to scope on. A team-scoped
    // automation manager needs it, so gate by ANY automation grant.
    instanceAccess: { by: "type" },
  })
    // The target carries id arrays (up to 200 per dimension): POST, not GET.
    .route({ method: "POST" })
    .input(PreviewTargetInputSchema)
    .output(PreviewTargetResultSchema),

  // ─── Subscription-migration failures ──────────────────────────────────
  //
  // Surfaces every legacy `webhook_subscriptions` row the one-time
  // migration couldn't translate into an automation. Admins see the
  // list on boot, fix each one by hand (recreating it as an
  // automation), then acknowledge it to clear the entry.

  listMigrationFailures: proc({
    ai: {
      label: "List automation migration failures",
      effect: "read",
      description:
        "List legacy webhook subscriptions that could not be migrated into automations, with the reason for each. The raw legacy provider configuration is omitted. Recreate each one as an automation, then clear it with {{tool:automation.acknowledgeMigrationFailure}}.",
      projectResult: projectMigrationFailuresForModel,
    },
    userType: "authenticated",
    access: [automationAccess.manage],
    // Admin utility — output ids are migration-failure record ids, not automation ids.
    instanceAccess: { by: "global" },
  }).output(
    z.object({
      items: z.array(
        z.object({
          id: ResourceIdSchema,
          subscriptionId: ResourceIdSchema,
          subscriptionName: z.string(),
          providerId: ResourceIdSchema,
          eventId: ResourceIdSchema,
          reason: z.string(),
          detail: z.string().optional(),
          providerConfig: z.record(z.string(), z.unknown()),
          createdAt: z.coerce.date(),
        }),
      ),
    }),
  ),

  acknowledgeMigrationFailure: proc({
    ai: {
      label: "Acknowledge automation migration failure",
      effect: "mutate",
      names: {
        id: { noun: "migration failure", read: { procedure: "listMigrationFailures", items: "items", label: "{current.subscriptionName}" } },
      },
      description:
        "Mark a migration failure as handled so it no longer appears in {{tool:automation.listMigrationFailures}}. Use it after recreating the legacy subscription as an automation.",
    },
    userType: "authenticated",
    access: [automationAccess.manage],
    // input.id is a migration-failure record id, not an automation id.
    instanceAccess: { by: "global" },
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the migration failure."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  // ─── Inline script testing ─────────────────────────────────────────────

  /**
   * Run a `run_script` (TypeScript) or `run_shell` (shell) script against
   * an editable sample context, using the same sandboxed runner the real
   * action uses. Lets operators test a script directly in the editor
   * without dispatching a whole automation.
   *
   * Gated by `manage` because authoring + running a script already
   * executes code on the central backend — this is the same privilege.
   * The run is time-bounded and always central (real satellite runs may
   * differ; the UI notes this).
   */
  testScript: proc({
    docs: {
      summary: "Run a script in the sandbox against sample input without saving anything",
      description: "Stateless test used by the editor for script steps and conditions. Authoring a script and testing it need the same privilege.",
      sideEffects: [
        "Executes the script in the sandbox; no automation state is written.",
      ],
      idempotent: false,
    },
    ai: { handTool: automationAiTools.testScript },
    operationType: "mutation",
    userType: "authenticated",
    access: [automationAccess.manage],
    // Stateless sandboxed code execution — not tied to a specific automation id.
    // A team-scoped automation manager tests a script in the editor; authoring +
    // running a script is the same privilege, so gate by MANAGE capability on the
    // automation type (type-scoped manage), not the global rule.
    instanceAccess: { by: "type", action: "manage" },
  })
    .input(ScriptTestInputSchema)
    .output(ScriptTestResultSchema),

  /**
   * Reconstruct an editable test context from a real automation run, so an
   * operator can replay a script against the data that run saw. Reads run
   * data only (trigger + persisted artifacts, plus the durable scope
   * snapshot when the run is still in-flight), so it's gated by `read`.
   */
  getRunScopeForReplay: proc({
    ai: {
      label: "Get automation run scope for replay",
      effect: "read",
      description:
        "Reconstruct the template context (trigger data, artifacts and, while the run is in flight, variables) a past run saw, with fields that look like secrets redacted exactly as in {{tool:automation.getExampleScope}}, so a script can be replayed against it with {{tool:automation.testScript}}. Run ids come from {{tool:automation.listRuns}}.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Scope by the PARENT automation: the caller passes the owning `automationId`
    // (the editor knows it) and the handler filters the run fetch by it, so a
    // caller cannot read another automation's run scope via a run id it does not own.
    instanceAccess: { by: "parent", type: automationResourceTypes.automation, action: "read", idParam: "automationId" },
  })
    .input(ReplayScopeInputSchema)
    .output(ReplayScopeResultSchema),

  // ─── Explain / test ────────────────────────────────────────────────────

  explainRun: proc({
    ai: {
      label: "Explain automation run",
      effect: "read",
      description:
        "Explain in plain language why an automation run succeeded, failed or stopped: which trigger fired and with what data, whether its filter matched (with the actual values), which condition stopped it (text and structured all / any / not / numeric / time / state conditions, part by part with actual versus expected values), and for each failed step the reason and a suggested fix. Prefer this over reading {{tool:automation.getRun}} when asked why a run failed. Run ids come from {{tool:automation.listRuns}}.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    // Scope by the PARENT automation, exactly like getRun: the handler filters
    // the run fetch by the authorized automationId.
    instanceAccess: { by: "parent", type: automationResourceTypes.automation, action: "read", idParam: "automationId" },
  })
    .input(ExplainRunInputSchema)
    .output(RunExplanationSchema),

  checkEvent: proc({
    ai: {
      label: "Check automation event",
      effect: "read",
      description:
        "Check an event against an automation's triggers and conditions and explain why it would or would not start a run (use this for 'why did it not fire?'). Pass a payload, or a run id, or nothing to use the automation's most recent real event (an example built from the trigger's schema if it never ran). Each failing filter or condition part shows the value the event actually had; structured conditions (all / any / not / numeric / time / state) are broken down part by part with actual versus expected values. Nothing is run or changed. Automation ids come from {{tool:automation.listAutomations}}.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    instanceAccess: { by: "parent", type: automationResourceTypes.automation, action: "read", idParam: "automationId" },
  })
    .input(CheckEventInputSchema)
    .output(EventCheckResultSchema),

  getExampleScope: proc({
    ai: {
      label: "Get example automation scope",
      effect: "read",
      description:
        "Get example values for an automation's trigger payload and earlier step outputs, taken from its most recent real run (redacted), from a chosen past run when you pass runId (debug from a past run; run ids come from {{tool:automation.listRuns}}), or built from the trigger's schema when it never ran or the run is no longer stored. Use them to write templates and filters against real-looking data. Automation ids come from {{tool:automation.listAutomations}}.",
    },
    userType: "authenticated",
    access: [automationAccess.read],
    instanceAccess: { by: "parent", type: automationResourceTypes.automation, action: "read", idParam: "automationId" },
  })
    .input(ExampleScopeInputSchema.required({ automationId: true }))
    .output(ExampleScopeResultSchema),

  testStep: proc({
    ai: {
      label: "Test automation step",
      effect: "mutate",
      // Executing runs the action for real, whatever it is.
      destructiveWhen: whenInput({
        schema: z.object({ mode: z.string().optional() }),
        is: ({ mode }) => mode === "execute",
      }),
      description:
        "Test ONE action of an automation against a fake context (trigger payload and earlier step outputs) without running the whole automation. mode preview renders the exact inputs and runs nothing; mode dryRun simulates the action without side effects (only for actions that support it; the reply carries supportsDryRun and an error saying so otherwise; {{tool:automation.listActions}} lists which); mode execute really runs it and needs confirm true. Prefer preview, then dryRun. Automation ids come from {{tool:automation.listAutomations}}.",
    },
    userType: "authenticated",
    // The caller supplies the step, so testing it is the same privilege as
    // saving it (unlike manualRun, which only runs what is stored).
    access: [automationAccess.manage],
    instanceAccess: { by: "id", idParam: "automationId" },
    accessNote: {
      summary:
        "additionally, modes dryRun and execute need what saving the same step " +
        "needs: the automation's service account must not hold access rules you " +
        "lack (`isApplicationBindable`), and a secret the automation does not " +
        "already use in the same way (a new ${{ secrets.NAME }} reference, a " +
        "stored secret with another destination, a changed script that reads " +
        "it) requires global automation manage OR " +
        "secrets.secret-reference.operate (write-access.ts, " +
        "destination-secret-access.ts).",
    },
  })
    .input(StepTestInputSchema)
    .output(StepTestResultSchema),

  // ─── Template playground ───────────────────────────────────────────────

  /**
   * Render a template (or evaluate a condition) against a sample context.
   * Used by the playground page and the inline preview in the editor.
   */
  renderTemplate: proc({
    ai: {
      label: "Render automation template",
      effect: "read",
      description:
        "Render a template string, or evaluate a condition, against a sample context and return the output or the error position. Persists nothing; use it to check expressions before saving an automation.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [automationAccess.read],
    // Stateless template rendering utility — no automation id in input. Used by
    // the editor's inline preview + playground, so gate by ANY automation grant
    // (type-scoped), not the global rule.
    instanceAccess: { by: "type" },
  })
    .input(
      z.object({
        template: z
          .string()
          .max(100_000)
          .describe("Template string or condition expression to evaluate."),
        context: z
          .record(z.string(), z.unknown())
          .default({})
          .describe("Sample context the template is rendered against."),
        mode: z
          .enum(["template", "condition"])
          .default("template")
          .describe("template renders text; condition evaluates a boolean."),
      }),
    )
    .output(
      z.object({
        success: z.boolean(),
        output: z.string().optional(),
        booleanResult: z.boolean().optional(),
        error: z
          .object({
            message: z.string(),
            line: z.number(),
            column: z.number(),
          })
          .optional(),
      }),
    ),

  // ─── Settings ──────────────────────────────────────────────────────────

  // The run-retention get / update procedures come from `runRetentionSettings`.
  ...runRetentionSettings.procedures,
};

/**
 * Client definition for typed `rpcApi.forPlugin(AutomationApi)` calls
 * from the frontend.
 */
export const AutomationApi = createClientDefinition({ plugin: pluginMetadata, contract: automationContract });

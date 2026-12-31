import { describeIssueWithPlace } from "../editor/issue-text";
import React from "react";
import { useAutomationCrumbLabel } from "./automation-crumb";
import { findTemplatePlaceholders } from "../editor/template-placeholders";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  ListChecks,
  MoreVertical,
  Play,
  Redo2,
  Sparkles,
  Undo2,
} from "lucide-react";
import { useOpenAssistant } from "@checkstack/ai-frontend";
import { buildAskAssistantRequest } from "../editor/ask-assistant";
import { EventCheckDialog } from "../components/EventCheckDialog";
import {
  isRefusal,
  usePluginClient,
  readyData,
  mapRead,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationAccess,
  automationRoutes,
  findAutomationTemplate,
  type Automation,
  type AutomationDefinition,
  type AutomationTemplate,
  type Trigger,
} from "@checkstack/automation-common";
import {
  NotFound,
  PageLayout,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  CodeEditor,
  LoadingSkeleton,
  QueryErrorState,
  Alert,
  AlertTitle,
  AlertDescription,
  Toggle,
  useToast,
  useEditorForm,
  useUnsavedChangesGuard,
  Tabs,
  TabPanel,
  Tooltip,
  cn,
  isDeepEqual,
  toastError,
  StepPanelLayout,
  StepPanelProvider,
  SectionCard,
  EditorSaveBar,
  FormRow,
  useSaveShortcut,
  Popover,
  PopoverContent,
  PopoverTrigger,
  MenuList,
  DropdownMenuItem,
} from "@checkstack/ui";
import { resolveRoute, doneText, CHANGES_SAVED, requiredMessage } from "@checkstack/common";
import {
  GitOpsLockBanner,
  useProvenanceLock,
} from "@checkstack/gitops-frontend";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { AutomationDefinitionEditor } from "../editor/AutomationDefinitionEditor";
import type { FillDefinitionDefaults } from "../editor/AutomationDefinitionContext";
import {
  EXAMPLE_RUN_PARAM,
  withExampleRunParam,
} from "../editor/example-data.logic";
import { assignDefaultIds } from "../editor/action-helpers";
import { assignDefaultTriggerIds } from "../editor/trigger-helpers";
import { computeYamlMarkers } from "../editor/yaml-markers";
import {
  parseYamlDefinition,
  runSettingsOf,
  withRunSettings,
  type RunSettings,
} from "../editor/yaml-definition";
import { AutomationGroupCombobox } from "../components/AutomationGroupCombobox";
import { AutomationNameField } from "../components/AutomationNameField";
import { RunAsServiceAccountPicker } from "../components/RunAsServiceAccountPicker";
import { AutomationTabs } from "../components/AutomationTabs";
import { RunNowDialog } from "../components/RunNowDialog";
import { SkippedEventsNotice } from "../components/SkippedEventsNotice";
import {
  blockerAnchor,
  summarizeBlockingIssues,
  type BlockingIssue,
} from "../editor/blocking-issues";
import { FIELD_KEYS } from "../editor/validation-visibility";
import {
  ValidationVisibilityProvider,
  useValidationVisibilityState,
} from "../editor/validation-visibility-context";
import { focusBlocker } from "../editor/focus-blocker";
import { withFieldLabels } from "../editor/config-field-label";
import { useDraftHistory, type DraftHistory } from "../editor/useDraftHistory";
import {
  CONCURRENCY_MODE_LABELS,
  CONCURRENCY_SCOPE_LABELS,
  optionsOf,
  clampMaxRuns,
  usesMaxRuns,
} from "../editor/select-options";

const STARTER_DEFINITION: AutomationDefinition = {
  name: "New automation",
  // Start empty: the operator picks a trigger and adds actions via the Add
  // dialogs (the empty-state hints guide them), rather than starting from a
  // pre-filled trigger + action they then have to replace.
  triggers: [],
  conditions: [],
  actions: [],
  mode: "single",
  concurrency_scope: "automation",
  max_runs: 10,
};

type EditTab = "visual" | "yaml";

/**
 * What undo / redo restores: the whole form, plus the YAML text and the mode
 * while the YAML mode is active (in the visual mode the YAML is derived from
 * the definition, so it is not part of the step).
 */
interface DraftSnapshot {
  form: AutomationFormState;
  yamlText: string | null;
  tab: EditTab;
}

const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** What seeds the editor: a stored automation or a curated template. */
type AutomationSeed =
  | { kind: "automation"; automation: Automation }
  | { kind: "template"; template: AutomationTemplate };

interface AutomationFormState {
  name: string;
  description: string;
  group: string;
  runAsApplicationId: string;
  statusEnabled: boolean;
  definition: AutomationDefinition;
}

const DEFAULT_FORM: AutomationFormState = {
  name: "",
  description: "",
  group: "",
  runAsApplicationId: "",
  statusEnabled: true,
  definition: STARTER_DEFINITION,
};

/**
 * Stored definitions (seeded defaults, GitOps, hand-written YAML) may carry
 * triggers/actions without an `id`. The runtime derives those ids on the fly,
 * but the editor must materialize them eagerly so they show immediately rather
 * than appearing blank until the field is focused. Both helpers preserve
 * existing ids and only fill blanks, so this is idempotent and matches how
 * STARTER_DEFINITION is seeded.
 */
function normalizeDefinition(definition: AutomationDefinition): AutomationDefinition {
  return {
    ...definition,
    triggers: assignDefaultTriggerIds(definition.triggers),
    actions: assignDefaultIds(definition.actions, new Set()),
  };
}

function seedToForm(seed: AutomationSeed): AutomationFormState {
  if (seed.kind === "automation") {
    const a = seed.automation;
    return {
      name: a.name,
      description: a.description ?? "",
      group: a.group ?? "",
      runAsApplicationId: a.runAs ?? "",
      statusEnabled: a.status === "enabled",
      definition: normalizeDefinition(a.definition),
    };
  }
  const { definition } = seed.template;
  return {
    ...DEFAULT_FORM,
    name: definition.name,
    description: definition.description ?? "",
    definition: normalizeDefinition(definition),
  };
}

/**
 * Full editor for an automation. Visual ↔ YAML tab switcher; both tabs
 * read from and write to the same canonical `definition` state object.
 *
 *   - **Visual** tab renders `<AutomationDefinitionEditor>` from
 *     `src/editor/` — triggers + pre-run conditions + drag-to-reorder
 *     actions, each action card backed by the Phase 11 `ActionCard`
 *     primitive and the matching per-kind body (Provider, Choose,
 *     Parallel, Repeat, Variables, ConditionGuard, Stop,
 *     WaitForTrigger, Sequence, Delay). Inline templates use the
 *     Phase 11 `TemplateValueInput` + `VariablePicker`, fed by the
 *     `VariableScopeResolver`-driven `useVariableScope` hook so each
 *     field sees only what's actually in scope at its action position.
 *
 *   - **YAML** tab renders the same definition as a Monaco yaml
 *     editor. Round-trips losslessly via `yaml.parse` / `yaml.stringify`.
 *
 * The save flow is identical regardless of which tab is active: parse
 * → `validateDefinition` RPC → `createAutomation` or `updateAutomation`.
 * Switching tabs first commits the active tab's state into
 * `definition` (parsing YAML on YAML→Visual transitions), so neither
 * side ever wins by accident.
 */
const AutomationEditContent: React.FC = () => {
  const { automationId } = useParams<{ automationId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const isNew = !automationId || automationId === "new";
  const client = usePluginClient(AutomationApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();
  const openAssistant = useOpenAssistant();
  const [eventCheckOpen, setEventCheckOpen] = React.useState(false);
  const navigate = useNavigate();

  // Surface gate: the caller may reach this create/edit page when they hold the
  // GLOBAL read rule OR any team-derived grant on the automation type
  // (create/manage). A team-scoped creator/manager holds no global rule but must
  // still open the full flow; the mutation controls below stay gated on the
  // per-instance manage grant (`canManageThisAutomation`) and the create
  // capability (`canCreate`), and the backend enforces `create`/`idParam`.
  const { allowed: canAccessSurface, loading: accessLoading } =
    accessApi.useSurfaceAccess(AutomationApi.contract.listAutomations);
  // allowGlobal: the GLOBAL manage rule means the caller may create a resource
  // not scoped to any team. This feeds the TeamOwnershipPicker only.
  const { allowed: hasGlobalManageAccess } = accessApi.useAccess(
    automationAccess.manage,
  );
  const allowGlobal = hasGlobalManageAccess;

  // Create + per-instance manage gates are FUSED into the create/update
  // mutations below (`useGatedMutation`), so the controls that call `mutate`
  // read their own authorization from the same object - the gate can't drift
  // from the call. See `createMutation` / `updateMutation`.

  // GitOps provenance lock: when this automation is declaratively managed,
  // disable manual edits + show a banner. `entityId` is the automation id
  // (the GitOps reconciler stores it in provenance). New (unsaved)
  // automations are never locked.
  const { isLocked, provenance } = useProvenanceLock({
    kind: "Automation",
    entityId: isNew ? undefined : automationId,
  });

  // `canManage` is derived from the fused mutation gates below (create for new,
  // update-idParam for existing) AND the GitOps lock - see after the mutations.

  // Template seeding (new automations only): `/automations/new/blank?template=<id>`
  // pre-fills the editor from a curated example template. The template's
  // `definition` seeds the canonical state once; the operator still picks a
  // `runAs` service account and saves. `enabled: false` on the query keeps it
  // off the wire for blank (no-template) and existing-automation editors.
  const templateId = isNew ? searchParams.get("template") : null;
  const templatesQuery = client.listAutomationTemplates.useGatedQuery(undefined, {
    enabled: Boolean(templateId),
    gcTime: 0,
  });
  // Prefill only: an unreadable template list opens the blank editor.
  const templates = readyData(templatesQuery);
  const selectedTemplate = templateId
    ? findAutomationTemplate({
        templates: templates?.items ?? [],
        id: templateId,
      })
    : undefined;

  // The editor form: seeded ONCE per record (or per template), so a background
  // refetch never clobbers in-progress edits. `isFetchedAfterMount` keeps it to
  // genuinely fresh data rather than a stale cache entry served on mount.
  const editor = useEditorForm<AutomationSeed, AutomationFormState>({
    useLoader: (options) => {
      const query = client.getAutomation.useGatedQuery(
        { id: automationId ?? "" },
        { ...options, enabled: !isNew },
      );
      // `gcTime: 0` (the loader options) means no stale cache entry can seed
      // the form; `useEditorForm` never seeds from placeholder data and treats
      // a denied read as an error (an existing automation never opens blank).
      return mapRead(query, (automation): AutomationSeed => ({
        kind: "automation",
        automation,
      }));
    },
    data:
      selectedTemplate
        ? { kind: "template", template: selectedTemplate }
        : undefined,
    key: (seed) =>
      seed.kind === "automation"
        ? seed.automation.id
        : `template:${seed.template.id}`,
    toForm: seedToForm,
    initial: DEFAULT_FORM,
  });
  const loadQuery = {
    data: editor.data?.kind === "automation" ? editor.data.automation : undefined,
    isLoading: editor.isLoading,
    isError: editor.isError,
    error: editor.error,
    refetch: editor.refetch,
  };

  // Top-level form state.
  const { name, description, group, runAsApplicationId, statusEnabled, definition } =
    editor.form;
  useAutomationCrumbLabel({ name: isNew ? undefined : name });
  // Owning team — create mode only. null means global (no team owner).
  const [ownerTeamId, setOwnerTeamId] = React.useState<string | null>(null);
  // Inline error for team-create failures (e.g. OWNER_TEAM_REQUIRED).
  const [ownerTeamError, setOwnerTeamError] = React.useState<string | null>(
    null,
  );

  // Existing group values for the picker's "pick existing" suggestions.
  const groupsQuery = client.listAutomationGroups.useGatedQuery();
  // Suggestions only: without readable groups the field is free text.
  const groupSuggestions = readyData(groupsQuery)?.groups ?? [];
  const [yamlText, setYamlText] = React.useState<string>(() =>
    stringifyYaml(STARTER_DEFINITION),
  );
  const [tab, setTab] = React.useState<EditTab>("visual");

  // Undo / redo over the whole draft. Every change below calls
  // `history.record()` first; typing in one field coalesces into one step.
  const draftSnapshot = React.useMemo<DraftSnapshot>(
    () => ({
      form: editor.form,
      yamlText: tab === "yaml" ? yamlText : null,
      tab,
    }),
    [editor.form, yamlText, tab],
  );
  const { setForm } = editor;
  const history = useDraftHistory<DraftSnapshot>({
    snapshot: draftSnapshot,
    restore: (snapshot) => {
      setForm(snapshot.form);
      setTab(snapshot.tab);
      if (snapshot.yamlText !== null) setYamlText(snapshot.yamlText);
    },
    shortcutsEnabled: true,
  });
  // A fresh load or a save starts a new history.
  const { reset: resetHistory } = history;
  const fillingDefaults = React.useRef(false);
  React.useEffect(() => {
    // Defaults filled into the saved copy are neither: keep the undo steps.
    if (fillingDefaults.current) {
      fillingDefaults.current = false;
      return;
    }
    resetHistory();
  }, [editor.baseline, resetHistory]);
  const { fillDefaults } = editor;
  const baselineDefinition = editor.baseline.definition;
  const fillDefinitionDefaults = React.useCallback<FillDefinitionDefaults>(
    (fill) => {
      fillingDefaults.current = fill(baselineDefinition) !== baselineDefinition;
      fillDefaults((form) => {
        const filled = fill(form.definition);
        return filled === form.definition ? form : { ...form, definition: filled };
      });
    },
    [fillDefaults, baselineDefinition],
  );

  const patchForm = (change: Partial<AutomationFormState>) => {
    // A field re-emitting the value it already has (a controlled editor
    // syncing after undo) is not a change and must not drop the redo steps.
    const unchanged = Object.entries(change).every(([key, next]) =>
      isDeepEqual(editor.form[key as keyof AutomationFormState], next),
    );
    if (unchanged) return;
    history.record();
    editor.patch(change);
  };
  const setName = (value: string) => patchForm({ name: value });
  const setDescription = (value: string) => patchForm({ description: value });
  // Empty string means "Ungrouped" — sent as `null` on save to clear it.
  const setGroup = (value: string) => patchForm({ group: value });
  // Service account (Application id) the automation runs as. Empty means
  // "not chosen yet" — save is blocked until one is selected.
  const setRunAsApplicationId = (value: string) =>
    patchForm({ runAsApplicationId: value });
  const setStatusEnabled = (value: boolean) =>
    patchForm({ statusEnabled: value });
  const setDefinition = (value: AutomationDefinition) =>
    patchForm({ definition: value });
  const [validationErrors, setValidationErrors] = React.useState<
    Array<{ path: Array<string | number>; message: string }>
  >([]);
  // What does not block the save but probably does not work: a payload field no
  // trigger declares, or a problem the saved automation already has.
  const [validationWarnings, setValidationWarnings] = React.useState<
    Array<{ path: Array<string | number>; message: string }>
  >([]);
  // Problems of the SAVED definition never block editing it (a check may be
  // newer than the automation), so the validator is told what was saved.
  const savedDefinition =
    editor.data?.kind === "automation"
      ? editor.data.automation.definition
      : undefined;

  // Edits outside the form value (the owning team on create, raw YAML text)
  // count as unsaved too; they are tracked as a touched flag.
  const [sideDirty, setSideDirty] = React.useState(false);

  // Keep the YAML mirror in sync with definition while the visual editor
  // is active — the YAML tab needs a non-stale starting point when the
  // operator switches over.
  // eslint-disable-next-line checkstack/no-state-seed-in-effect -- deliberate live mirror of the visual editor's `definition` into the YAML tab's starting text; gated on the visual tab so it never overwrites in-progress YAML edits, and `definition` is local state (the actual query seeds already use useInitOnceForKey).
  React.useEffect(() => {
    if (tab === "visual") {
      setYamlText(stringifyYaml(definition));
    }
  }, [definition, tab]);

  // What is on the screen NOW, for code that runs after a server answer: the
  // operator may have typed or changed the tab in the meantime.
  const live = React.useRef({ tab, yamlText });
  live.current = { tab, yamlText };

  /**
   * Change the mode without losing what was written in the one before. False
   * when the YAML cannot be carried over: the mode stays, and a toast says why.
   */
  const switchTab = (next: EditTab): boolean => {
    const from = live.current;
    if (next === from.tab) return true;
    if (from.tab === "yaml") {
      // Commit YAML into definition before switching to Visual.
      // Don't switch tabs while the YAML is unparseable or not shaped like a
      // definition (a half-typed `:` parses to `{ "": null }`, which the
      // visual editor cannot render) - the operator would lose their edits.
      const parsed = parseYamlDefinition({ yamlText: from.yamlText });
      if (!parsed.ok) {
        toastError(toast, "Fix the YAML before you switch", parsed.error);
        return false;
      }
      // Switching modes is one undo step (the parsed YAML included).
      history.record({ coalesceKey: null });
      editor.patch({ definition: parsed.definition });
    } else {
      history.record({ coalesceKey: null });
    }
    setTab(next);
    return true;
  };

  // `definition` is what the visual editor holds; on the YAML tab the text is
  // ahead of it. This is the definition a save would send, from either.
  const parsedYaml = React.useMemo(
    () => (tab === "yaml" ? parseYamlDefinition({ yamlText }) : undefined),
    [tab, yamlText],
  );
  const currentDefinition = parsedYaml?.ok ? parsedYaml.definition : definition;

  // The "Advanced" card is there on both tabs and writes to the active one.
  const runSettings = runSettingsOf(currentDefinition);
  const canChangeRunSettings = parsedYaml?.ok !== false;
  const setRunSettings = (settings: Partial<RunSettings>) => {
    if (tab === "visual") {
      setDefinition({ ...definition, ...settings });
      return;
    }
    history.record();
    setYamlText(withRunSettings({ yamlText, settings }));
    setSideDirty(true);
  };

  // Not gated: a sandboxed validation dry-run (type-scoped), not a resource
  // write - nothing to fuse a per-instance verdict onto.
  // eslint-disable-next-line checkstack/prefer-gated-mutation -- validation dry-run, not a gated write
  const validateMutation = client.validateDefinition.useMutation({
    toast: { fail: "Could not check the automation" },
    onSuccess: (result) => {
      setValidationErrors(result.valid ? [] : result.errors);
      setValidationWarnings(result.warnings ?? []);
    },
  });

  // Live validation — separate mutation instance from the save-path one
  // so its constant background runs don't flicker the Save button's
  // pending state. `mutateAsync` is stable across renders.
  const { mutateAsync: runLiveValidation } =
    // eslint-disable-next-line checkstack/prefer-gated-mutation -- validation dry-run, not a gated write
    client.validateDefinition.useMutation();

  // Re-validate (debounced) on every edit in either tab, so invalid
  // values / keys / ids surface as the operator types — not just on
  // save or tab-switch. A generation counter discards stale async
  // results that resolve after a newer edit.
  const liveValidateGenerationRef = React.useRef(0);
  React.useEffect(() => {
    const generation = ++liveValidateGenerationRef.current;
    const handle = setTimeout(() => {
      let candidate: AutomationDefinition;
      if (tab === "yaml") {
        try {
          candidate = parseYaml(yamlText) as AutomationDefinition;
        } catch {
          // Unparseable YAML — the syntax-error markers come from
          // `computeYamlMarkers` parsing the same text, so just clear
          // the (now-unmappable) semantic issues.
          if (generation === liveValidateGenerationRef.current) {
            setValidationErrors([]);
            setValidationWarnings([]);
          }
          return;
        }
      } else {
        candidate = definition;
      }
      void runLiveValidation({ definition: candidate, baseline: savedDefinition })
        .then((result) => {
          if (generation !== liveValidateGenerationRef.current) return;
          setValidationErrors(result.valid ? [] : result.errors);
          setValidationWarnings(result.warnings ?? []);
        })
        .catch(() => {
          // Transient RPC/permission error — the save path surfaces a
          // toast if it matters; live validation stays quiet.
        });
    }, 400);
    return () => clearTimeout(handle);
  }, [tab, yamlText, definition, savedDefinition, runLiveValidation]);

  // Gate-fused create: `createMutation.allowed` is the create capability derived
  // from `createAutomation`'s own contract - you cannot get `mutate` without it.
  const createMutation = client.createAutomation.useGatedMutation({
    toast: { ok: (data) => doneText({ thing: data.name, done: "created" }), fail: "Could not create the automation" },
    onSuccess: (data) => {
      // Saved: clear the dirty flag and tell the guard, so the post-create
      // navigation is not held behind "Discard changes?".
      editor.markSaved();
      setSideDirty(false);
      guard.markSaved();
      void navigate(
        resolveRoute(automationRoutes.routes.edit, { automationId: data.id }),
      );
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setOwnerTeamError(inline);
        return;
      }
    },
  });

  // Gate-fused update: `updateMutation.allowed` is the per-instance manage grant
  // on THIS automation, derived from `updateAutomation`'s `idParam` contract and
  // the id passed as `gateInput` - the same id `mutate` will send.
  const updateMutation = client.updateAutomation.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the automation" },
    gateInput: !isNew && automationId ? { id: automationId } : undefined,
  });

  // Effective edit permission, derived from the FUSED mutation gates (create for
  // new, per-instance update for existing) AND not GitOps-locked.
  const canManage =
    (isNew ? createMutation.allowed : updateMutation.allowed) && !isLocked;

  // Triggers offered by the open "Run now" dialog (undefined = closed).
  const [runNowTriggers, setRunNowTriggers] = React.useState<
    ReadonlyArray<Trigger> | undefined
  >();

  // Gate-fused run: "Run now" is the operate level, so a responder who may not
  // edit the automation can still run it. The verdict comes from `manualRun`'s
  // own contract (per-instance on this automation id).
  const manualRunMutation = client.manualRun.useGatedMutation({
    toast: { ok: "Run started.", fail: "Could not start the run" },
    gateInput: !isNew && automationId ? { automationId } : undefined,
    onSuccess: (data) => {
      setRunNowTriggers(undefined);
      if (automationId) {
        navigate(
          resolveRoute(automationRoutes.routes.runDetail, {
            automationId,
            runId: data.runId,
          }),
        );
      }
    },
  });

  /**
   * Resolve the canonical definition from whichever tab is active. The
   * Visual tab keeps `definition` live as the operator edits, so it's
   * the trivial case. The YAML tab keeps the parsed object in
   * `definition` only after a successful tab switch; on Save we
   * re-parse the YAML directly so a Save click without first switching
   * tabs still commits the latest YAML edits.
   */
  const commitActiveTab = (): AutomationDefinition | null => {
    if (tab === "visual") return definition;
    const parsed = parseYamlDefinition({ yamlText });
    if (!parsed.ok) {
      toastError(toast, "Fix the YAML before saving", parsed.error);
      return null;
    }
    return parsed.definition;
  };

  const handleSave = async () => {
    setOwnerTeamError(null);
    // A save attempt reveals every error; if something blocks, take the user
    // to the first problem instead of silently doing nothing.
    visibility.markSubmitted();
    const committed = commitActiveTab();
    if (!committed) return;
    // Block here only on what is known fresh: the field errors and the
    // client-side placeholder check. The server's definition issues are
    // debounced and can be stale for a moment after an edit (a trigger was just
    // added but "Add at least one trigger" is still listed), so they are NOT
    // trusted to refuse a save; the authoritative validation below decides.
    const freshBlockers = summarizeBlockingIssues({
      nameError,
      runAsError,
      definitionIssues: findTemplatePlaceholders(committed),
    });
    if (freshBlockers.length > 0) {
      handleResolveBlocker(freshBlockers[0]!);
      return;
    }

    // Exactly what this save sends. The operator may go on editing while it
    // runs; only this becomes the saved state, the rest stays unsaved.
    const sent = { form: { ...editor.form, definition: committed }, yamlText };
    editor.patch({ definition: committed });

    // The top-level form `name`/`description` are the source of truth and
    // overwrite whatever the definition carried (e.g. the starter's "New
    // Automation"). Merge BEFORE validating so we validate exactly what we
    // submit — otherwise an empty name passes definition validation (which
    // sees the starter name) but is rejected at the create RPC's input
    // boundary with a generic toast.
    const merged: AutomationDefinition = {
      ...committed,
      name,
      description: description || undefined,
    };

    const validation = await validateMutation.mutateAsync({
      definition: merged,
      baseline: savedDefinition,
    });
    if (!validation.valid) {
      // The errors are now in `validationErrors` (the onSuccess above), so the
      // summary lists them; take the user to the first one.
      const [first] = summarizeBlockingIssues({
        definitionIssues: validation.errors,
      });
      if (first) handleResolveBlocker(first);
      return;
    }

    // Empty input = Ungrouped. On create we omit it; on update we send `null`
    // so an explicit clear round-trips (undefined would leave it unchanged).
    const trimmedGroup = group.trim();

    if (isNew) {
      createMutation.mutate({
        name,
        description: description || undefined,
        group: trimmedGroup || undefined,
        runAs: runAsApplicationId,
        status: statusEnabled ? "enabled" : "disabled",
        definition: merged,
        teamId: ownerTeamId ?? undefined,
      });
    } else if (automationId) {
      updateMutation.mutate(
        {
          id: automationId,
          name,
          // Null clears it; an absent key would leave the old text in place.
          description: description.trim() || null,
          group: trimmedGroup || null,
          runAs: runAsApplicationId,
          status: statusEnabled ? "enabled" : "disabled",
          definition: merged,
        },
        {
          onSuccess: () => {
            editor.markSaved(sent.form);
            if (live.current.tab === "visual" || live.current.yamlText === sent.yamlText) {
              setSideDirty(false);
            }
          },
        },
      );
    }
  };

  const handleManualRun = () => {
    // A run starts what is SAVED, so the dialog offers those triggers: one that
    // was only just added here does not exist on the server yet.
    const triggers = savedDefinition?.triggers ?? [];
    if (triggers.length === 0) {
      toast.error(
        definition.triggers.length === 0
          ? "Add a trigger before you run it."
          : "Save the automation before you run it.",
      );
      return;
    }
    // Choose the trigger + edit the event payload in a dialog (pre-filled
    // from the trigger's last run) instead of firing with an empty payload.
    setRunNowTriggers(triggers);
  };

  const tabItems = [
    { id: "visual", label: "Visual" },
    { id: "yaml", label: "YAML" },
  ];

  // YAML tab: squiggle the offending nodes (syntax errors + mapped
  // validation issues) inline instead of listing them in a panel.
  const yamlMarkers = React.useMemo(
    () => computeYamlMarkers(yamlText, validationErrors),
    [yamlText, validationErrors],
  );

  // Each problem shows on its card, and in the save bar after a save attempt.
  // Server validation + client-only checks (unfilled template placeholders,
  // which are schema-valid strings the server cannot know are placeholders).
  const actionInfos = readyData(client.listActions.useGatedQuery({}))?.items;
  const triggerInfos = readyData(client.listTriggers.useGatedQuery({}))?.items;
  const allIssues = React.useMemo(
    () =>
      withFieldLabels({
        issues: [...validationErrors, ...findTemplatePlaceholders(currentDefinition)],
        definition: currentDefinition,
        schemaOf: (id) =>
          (actionInfos ?? []).find((info) => info.qualifiedId === id)?.configSchema ??
          (triggerInfos ?? []).find((info) => info.qualifiedId === id)?.configSchema,
      }),
    [validationErrors, currentDefinition, actionInfos, triggerInfos],
  );
  // The top-level `name` lives outside `definition`, so the definition
  // validator never checks it — an empty name slipped through to the create
  // RPC, which rejected it at its input boundary with a generic
  // "Input validation failed" toast. Validate it here so the Name field can
  // surface the error and Save can be disabled instead.
  const nameError = name.trim().length === 0 ? requiredMessage({ field: "name" }) : undefined;
  // A service account is required: the automation runs with its permissions,
  // so the backend rejects a save without one. Block save + hint inline.
  const runAsError =
    runAsApplicationId.trim().length === 0
      ? requiredMessage({ field: "service account", verb: "choose" })
      : undefined;
  const isSaving =
    createMutation.isPending || updateMutation.isPending || validateMutation.isPending;
  // Field-level errors stay quiet until the field was touched or a save was
  // attempted (see `validation-visibility.ts`).
  const visibility = useValidationVisibilityState();
  const showRunAsError = !!runAsError && visibility.isVisible(FIELD_KEYS.runAs);
  const { openCard } = visibility;
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  // Set to bring "If it is already running" into view once the section is open.
  const [showingRunSettings, setShowingRunSettings] = React.useState(false);
  const showRunSettings = () => {
    setAdvancedOpen(true);
    setShowingRunSettings(true);
  };
  React.useEffect(() => {
    if (!showingRunSettings) return;
    const select = document.querySelector<HTMLElement>("#mode");
    select?.scrollIntoView({ block: "center" });
    select?.focus();
    setShowingRunSettings(false);
  }, [showingRunSettings]);

  // What blocks the save, in page order: the save bar links to each.
  const blockers = React.useMemo(
    () =>
      summarizeBlockingIssues({
        nameError,
        runAsError,
        definitionIssues: allIssues,
      }),
    [nameError, runAsError, allIssues],
  );

  // Resolve a blocker: bring its surface into view and focus the field.
  // Definition issues attach to the visual editor (their inline markers live
  // there), so we ensure that tab is active.
  // Focus happens in an effect so the revealed errors have rendered first.
  const [focusRequest, setFocusRequest] = React.useState<
    BlockingIssue | undefined
  >();
  const handleResolveBlocker = (blocker: BlockingIssue) => {
    if (blocker.target.kind === "definition" && !switchTab("visual")) return;
    setFocusRequest(blocker);
  };
  React.useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.target.kind === "field") focusBlocker({ field: focusRequest.target.field });
    else openCard(focusRequest.target.path);
    setFocusRequest(undefined);
  }, [focusRequest, openCard]);

  // Unsaved-changes guard: native prompt on tab close / refresh and an in-app
  // confirm on navigation while there are pending edits.
  const dirty = editor.dirty || sideDirty;
  const guard = useUnsavedChangesGuard({ dirty });
  useSaveShortcut({
    onSave: () => {
      if (dirty || isNew) void handleSave();
    },
    pending: isSaving,
    enabled: canManage,
  });

  // One undo step, so a discard by mistake can be taken back.
  const discard = () => {
    history.record({ coalesceKey: null });
    editor.setForm(editor.baseline);
    setYamlText(stringifyYaml(editor.baseline.definition));
    setSideDirty(false);
  };

  const askAssistant = () => {
    const committed = commitActiveTab() ?? definition;
    openAssistant(
      buildAskAssistantRequest({
        definition: { ...committed, name },
        automationId: isNew ? undefined : automationId,
      }),
    );
  };

  if (!isNew && loadQuery.isError && isRefusal(loadQuery.error)) {
    return (
      <NotFound
        subject="automation"
        backTo={{ label: "automations", to: resolveRoute(automationRoutes.routes.list) }}
      />
    );
  }

  return (
    <ValidationVisibilityProvider controller={visibility} stored={!isNew}>
    <PageLayout
      title={isNew ? "New automation" : name || "Edit automation"}
      subtitle={isNew ? "Say what starts it and what it does then." : undefined}
      loading={accessLoading || (!isNew && loadQuery.isLoading)}
      loadingKind="form"
      allowed={canAccessSurface && (isNew ? canManage : true)}
      actions={
        <>
          <OnOffSwitch
            on={statusEnabled}
            onChange={setStatusEnabled}
            // The page of the new automation replaces this one: no edits meanwhile.
            disabled={!canManage || (isNew && isSaving)}
          />
          {!isNew && manualRunMutation.allowed && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleManualRun}
              disabled={manualRunMutation.isPending}
            >
              <Play className="mr-1 h-4 w-4" aria-hidden />
              Run now
            </Button>
          )}
        </>
      }
      moreActions={
        <MoreActions
          onCheckEvent={isNew ? undefined : () => setEventCheckOpen(true)}
          onAskAssistant={canManage ? askAssistant : undefined}
          isNew={isNew}
        />
      }
    >
      {!isNew && automationId && (
        <AutomationTabs automationId={automationId} value="edit" />
      )}
      {!isNew && loadQuery.isError ? (
        <QueryErrorState
          error={loadQuery.error}
          onRetry={() => loadQuery.refetch()}
        />
      ) : !isNew && loadQuery.isLoading ? (
        <LoadingSkeleton kind="form" />
      ) : (
        <StepPanelProvider>
        <StepPanelLayout>
        {/* A create leaves this page when it is done, so an edit made meanwhile
            would be lost: nothing can be changed until then. */}
        <div className="space-y-4" inert={isNew && isSaving}>
          {isLocked && provenance && (
            <GitOpsLockBanner provenance={provenance} />
          )}
          {/* Metadata on top, the automation below, so the item panel can
              dock beside both without the layout jumping when it opens. */}
          <div className="space-y-4">
            <Card>
              <CardHeader className="border-b">
                <CardTitle className="text-base">General</CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-border p-0">
                <MetadataRow>
                    <AutomationNameField
                      value={name}
                      onChange={(next) => {
                        setName(next);
                      }}
                      error={nameError}
                      showError={visibility.isVisible(FIELD_KEYS.name)}
                      onTouched={() => visibility.markTouched(FIELD_KEYS.name)}
                      disabled={!canManage}
                      autoFocus={isNew}
                    />
                    <FormRow label="Description" htmlFor="description" optional>
                      <Input
                        id="description"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        disabled={!canManage}
                      />
                    </FormRow>
                    <FormRow
                      label="Group"
                      htmlFor="group"
                      optional
                      hint="Sorts the list of automations into sections."
                    >
                      <AutomationGroupCombobox
                        id="group"
                        value={group}
                        onValueChange={setGroup}
                        suggestions={groupSuggestions}
                        disabled={!canManage}
                      />
                    </FormRow>
                    <RunAsServiceAccountPicker
                      value={runAsApplicationId || null}
                      onValueChange={setRunAsApplicationId}
                      disabled={!canManage}
                      showError={showRunAsError}
                      onTouched={() => visibility.markTouched(FIELD_KEYS.runAs)}
                    />
                    {isNew && (
                      <TeamOwnershipPicker
                        value={ownerTeamId}
                        onChange={(id) => {
                          setOwnerTeamId(id);
                          setOwnerTeamError(null);
                          setSideDirty(true);
                        }}
                        allowGlobal={allowGlobal}
                        disabled={!canManage}
                        error={ownerTeamError}
                      />
                    )}
                </MetadataRow>
              </CardContent>
            </Card>

            <div>
              <div className="mb-2 flex items-end justify-between gap-2">
                <Tabs
                  items={tabItems}
                  value={tab}
                  onValueChange={(id) => switchTab(id as EditTab)}
                />
                {canManage && <UndoRedoButtons history={history} />}
              </div>
              {loadQuery.data?.needsAttention && (
                <Alert tone="warning" className="mb-2">
                  <AlertTitle>
                    This automation cannot run as it is written
                  </AlertTitle>
                  <AlertDescription>
                    <ul className="space-y-1">
                      {loadQuery.data.needsAttention.reasons.map((reason, index) => (
                        <li key={index}>{reason}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
              {loadQuery.data?.skippedEvents && (
                <SkippedEventsNotice
                  skippedEvents={loadQuery.data.skippedEvents}
                  onShowSetting={showRunSettings}
                />
              )}
              {validationWarnings.length > 0 && (
                <Alert tone="warning" className="mb-2">
                  <AlertTitle>
                    You can save this, but it may not do what you expect
                  </AlertTitle>
                  <AlertDescription>
                    <ul className="space-y-1">
                      {validationWarnings.map((issue, index) => (
                        <li key={index}>{describeIssueWithPlace(issue)}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
              <TabPanel id="visual" activeTab={tab}>
                {/* `AutomationDefinitionEditor` owns the `ValidationProvider`
                  (inside its registry provider) so it can merge these
                  structural issues with the live inline-script type issues it
                  computes. */}
                <AutomationDefinitionEditor
                  value={definition}
                  onChange={(next) => {
                    setDefinition(next);
                  }}
                  onDefaultsFilled={fillDefinitionDefaults}
                  disabled={!canManage}
                  automationId={isNew ? undefined : automationId}
                  initialExampleRunId={
                    isNew
                      ? undefined
                      : (searchParams.get(EXAMPLE_RUN_PARAM) ?? undefined)
                  }
                  onExampleChoiceChange={(choice) =>
                    setSearchParams(
                      (previous) =>
                        withExampleRunParam({ params: previous, choice }),
                      { replace: true },
                    )
                  }
                  structuralIssues={allIssues}
                />
              </TabPanel>
              <TabPanel id="yaml" activeTab={tab}>
                <Card>
                  <CardContent className="p-0">
                    <CodeEditor
                      value={yamlText}
                      onValueChange={(next) => {
                        // Monaco echoes a value set from outside (undo).
                        if (next === yamlText) return;
                        history.record();
                        setYamlText(next);
                        setSideDirty(true);
                      }}
                      language="yaml"
                      minHeight="520px"
                      readOnly={!canManage}
                      markers={yamlMarkers}
                    />
                  </CardContent>
                </Card>
              </TabPanel>
            </div>

            {/* Nothing in here is required: a closed section never hides what
                blocks the save. */}
            <SectionCard
              title="Advanced"
              meta="What happens when it is already running"
              collapsible
              collapsed={!advancedOpen}
              onCollapsedChange={(collapsed) => setAdvancedOpen(!collapsed)}
            >
              <MetadataRow>
                <FormRow
                  label="If it is already running"
                  htmlFor="mode"
                  hint={CONCURRENCY_MODE_LABELS[runSettings.mode].description}
                >
                  <Select
                    value={runSettings.mode}
                    onValueChange={(value) => {
                      const option = optionsOf(CONCURRENCY_MODE_LABELS).find(
                        (candidate) => candidate.value === value,
                      );
                      if (!option) return;
                      setRunSettings({ mode: option.value });
                    }}
                    disabled={!canManage || !canChangeRunSettings}
                  >
                    <SelectTrigger id="mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {optionsOf(CONCURRENCY_MODE_LABELS).map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormRow>
                <FormRow
                  label="What counts as already running"
                  htmlFor="concurrency_scope"
                  hint={CONCURRENCY_SCOPE_LABELS[runSettings.concurrency_scope].description}
                >
                  <Select
                    value={runSettings.concurrency_scope}
                    onValueChange={(value) => {
                      setRunSettings({
                        concurrency_scope:
                          value === "context_key" ? "context_key" : "automation",
                      });
                    }}
                    disabled={!canManage || !canChangeRunSettings}
                  >
                    <SelectTrigger id="concurrency_scope">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {optionsOf(CONCURRENCY_SCOPE_LABELS).map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormRow>
                {/* Only this choice lets several runs execute at once. */}
                {usesMaxRuns({ mode: runSettings.mode }) && (
                  <FormRow
                    label="Most runs at the same time"
                    htmlFor="max_runs"
                    hint="Between 1 and 1000."
                  >
                    <Input
                      id="max_runs"
                      type="number"
                      min={1}
                      max={1000}
                      value={runSettings.max_runs}
                      onChange={(e) => {
                        setRunSettings({ max_runs: clampMaxRuns({ text: e.target.value }) });
                      }}
                      disabled={!canManage || !canChangeRunSettings}
                    />
                  </FormRow>
                )}
              </MetadataRow>
            </SectionCard>
          </div>
        </div>
        </StepPanelLayout>
        {canManage && (
          <EditorSaveBar
            mode={isNew ? "create" : "edit"}
            createLabel="Create automation"
            summary={[
              statusEnabled
                ? "It is on: it runs each time a trigger fits."
                : "It is off: it does not run until you turn it on.",
            ]}
            issues={blockers.map((blocker) => ({
              section: blocker.target.kind,
              anchor: blockerAnchor(blocker),
              message: blocker.message,
            }))}
            dirty={dirty}
            pending={isSaving}
            onSave={() => void handleSave()}
            onDiscard={isNew ? undefined : discard}
            onJump={(anchor) => {
              const blocker = blockers.find((item) => blockerAnchor(item) === anchor);
              if (blocker) handleResolveBlocker(blocker);
            }}
          />
        )}
        </StepPanelProvider>
      )}
      {automationId && !isNew && (
        <EventCheckDialog
          open={eventCheckOpen}
          onOpenChange={setEventCheckOpen}
          automationId={automationId}
          triggers={definition.triggers}
        />
      )}
      {automationId && runNowTriggers && (
        <RunNowDialog
          open
          onOpenChange={(open) => {
            if (!open) setRunNowTriggers(undefined);
          }}
          automationId={automationId}
          triggers={runNowTriggers}
          pending={manualRunMutation.isPending}
          onRun={({ triggerId, payload }) =>
            manualRunMutation.mutate({ automationId, triggerId, payload })
          }
        />
      )}
    </PageLayout>
    </ValidationVisibilityProvider>
  );
};

/** Undo / redo toolbar for the editor draft. */
const UndoRedoButtons: React.FC<{ history: DraftHistory }> = ({ history }) => {
  const undoHint = IS_MAC ? "Undo (Cmd+Z)" : "Undo (Ctrl+Z)";
  const redoHint = IS_MAC ? "Redo (Cmd+Shift+Z)" : "Redo (Ctrl+Y)";
  return (
    <div className="flex items-center gap-1 pb-1">
      <Tooltip content={undoHint}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn("h-8 w-8", !history.canUndo && "opacity-50")}
          aria-label={undoHint}
          aria-disabled={!history.canUndo}
          onClick={history.undo}
        >
          <Undo2 className="h-4 w-4" />
        </Button>
      </Tooltip>
      <Tooltip content={redoHint}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn("h-8 w-8", !history.canRedo && "opacity-50")}
          aria-label={redoHint}
          aria-disabled={!history.canRedo}
          onClick={history.redo}
        >
          <Redo2 className="h-4 w-4" />
        </Button>
      </Tooltip>
    </div>
  );
};

export const AutomationEditPage = wrapInSuspense(AutomationEditContent);

/** On or off, in the header, so nobody saves an automation without seeing it. */
const OnOffSwitch: React.FC<{
  on: boolean;
  onChange: (on: boolean) => void;
  disabled: boolean;
}> = ({ on, onChange, disabled }) => (
  <Label
    htmlFor="enabled"
    className="flex min-h-8 cursor-pointer items-center gap-2 text-sm font-medium"
  >
    <Toggle
      id="enabled"
      checked={on}
      onCheckedChange={onChange}
      disabled={disabled}
      ariaLabel="On or off"
    />
    {on ? "On" : "Off"}
  </Label>
);

/** What is rarely needed, behind "...". */
const MoreActions: React.FC<{
  onCheckEvent: (() => void) | undefined;
  onAskAssistant: (() => void) | undefined;
  isNew: boolean;
}> = ({ onCheckEvent, onAskAssistant, isNew }) => {
  const [open, setOpen] = React.useState(false);
  if (!onCheckEvent && !onAskAssistant) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="More actions" title="More actions">
          <MoreVertical className="h-4 w-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1">
        <MenuList ariaLabel="More actions" onClose={() => setOpen(false)}>
          {onCheckEvent && (
            <DropdownMenuItem
              onClick={onCheckEvent}
              icon={<ListChecks className="h-4 w-4" />}
              description="Would it have run for something that happened?"
            >
              Check an event
            </DropdownMenuItem>
          )}
          {onAskAssistant && (
            <DropdownMenuItem
              onClick={onAskAssistant}
              icon={<Sparkles className="h-4 w-4" />}
              description={isNew ? "It builds the automation with you." : "It changes the automation with you."}
            >
              Ask the assistant
            </DropdownMenuItem>
          )}
        </MenuList>
      </PopoverContent>
    </Popover>
  );
};

/** One row of settings, up to three side by side. */
const MetadataRow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <section className="p-4">
    <div className="grid grid-cols-1 items-start gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
      {children}
    </div>
  </section>
);

import React from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import {
  isRefusal,
  ExtensionSlot,
  accessApiRef,
  readyData,
  usePluginClient,
  useApi,
  useBreadcrumbLabel,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { formatDuration, userFacingErrorText, resolveRoute, type ResultEnvelope, doneText, CHANGES_SAVED, editorTitle } from "@checkstack/common";
import {
  checkTypeLabel,
  describeHealthCheckDraft,
  describeThresholds,
  draftForTest,
  healthCheckAccess,
  healthCheckNameForm,
  healthCheckResourceTypes,
  healthCheckTarget,
  healthcheckRoutes,
  type AssignmentDefaults,
  type CollectorConfigEntry,
  type CreateHealthCheckConfiguration,
} from "@checkstack/healthcheck-common";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
  environmentToPreviewFields,
} from "@checkstack/catalog-common";
import { SatelliteApi } from "@checkstack/satellite-common";
import {
  MissingAccessNotice,
  TeamAccessEditor,
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { GitOpsLockBanner, useProvenanceLock, useProvenanceLocks } from "@checkstack/gitops-frontend";
import { FollowButton } from "@checkstack/notification-frontend";
import {
  NotFound,
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Disclosure,
  DynamicForm,
  EditorSaveBar,
  EditorSection,
  EditorSectionIndex,
  EditorSectionJump,
  FormHostProvider,
  MarkdownBlock,
  PageLayout,
  Panel,
  QueryErrorState,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Spinner,
  Subheading,
  cn,
  createReferenceCompletionProvider,
  isDeepEqual,
  listSecretFieldKeys,
  scrollToEditorAnchor,
  useActiveSection,
  useConfirm,
  useEditorForm,
  useSaveShortcut,
  useToast,
  useUnsavedChangesGuard,
  type FieldProblem,
  type FormPart,
  type JsonSchema,
  type ResultPick,
} from "@checkstack/ui";
import { BookOpen, FlaskConical, Pause, Play, Plus, ShieldExclamationPoint, Unplug, Users } from "lucide-react";
import type { AssertionItemInput } from "../components/rules/rule-tree.logic";
import { HealthCheckApi } from "../api";
import { HealthCheckConfigDetailsSlot, HealthCheckEditorSectionSlot, type CollectorTestState } from "@checkstack/healthcheck-common";
import { useCollectors } from "../hooks/useCollectors";
import { useCollectorCustomView } from "../components/result-viewers/useCollectorCustomView";
import { RuleEditor } from "../components/rules/RuleEditor";
import { appendRule } from "../components/rules/rule-tree.logic";
import { CollectorPicker } from "../components/editor/CollectorPicker";
import { CheckItemCard } from "../components/editor/CheckItemCard";
import { MoreOptionsDisclosure } from "../components/editor/MoreOptionsDisclosure";
import { moreOptionsState } from "../components/editor/more-options.logic";
import { AlertingSection, RetentionDefault } from "../components/editor/CheckDefaultsSections";
import {
  DockedTestPanel,
  useTestDrawerSize,
  TestDrawer,
  TestPanel,
  useCodeEditorFocused,
  useDockedTestPanel,
} from "../components/editor/TestPanel";
import { describeLastTest, liveTestOutcome } from "../components/editor/live-test.logic";
import { TypeChips } from "../components/editor/TypeChips";
import { useEditorParts } from "../components/editor/editor-parts";
import { WhereItRunsSection } from "../components/assignments/WhereItRunsSection";
import { withSatelliteAvailability } from "../components/assignments/assignment-editor.logic";
import { CheckStatusPanel } from "../components/CheckStatusPanel";
import {
  buildHealthCheckTemplateProperties,
  buildTemplatePreviewContext,
  schemaHasTemplatableFields,
} from "../components/editor/collector-preview-context.logic";
import {
  applyType,
  draftFromConfiguration,
  emptyDraft,
  findTemplate,
  persistedDraft,
  runCost,
  withDerivedName,
  withEditedName,
  type EditorDraft,
} from "../components/editor/editor-draft.logic";
import {
  CHECK_ITEMS_ANCHOR,
  EDITOR_SECTIONS,
  SECTION_TITLES,
  checkItemsNote,
  editorIssues,
  initialExpandedSections,
  isTestShortcut,
  issuesBySection,
  resolveEditorDeepLink,
  rulesSummary,
  saveBarWarning,
  sectionAnchor,
  type EditorSectionId,
} from "../components/editor/editor-sections.logic";
import {
  clearEditorHandoff,
  initialTestContextChoice,
  peekEditorHandoff,
  stashEditorHandoff,
} from "../components/editor/editor-handoff";
import {
  buildSavePlan,
  savedSystemIds,
  executeSavePlan,
  type SaveStep,
  type SaveStepResult,
} from "../components/editor/save-plan.logic";
import { createLatestRequest } from "../components/editor/latest-request.logic";
import {
  defaultTestContext,
  sampleFingerprint,
  sampleValuesFor,
  skippedRulesNote,
  testAvailability,
  type TestContext,
} from "../components/editor/test-panel.logic";
import { describePickedRule, draftViewerKinds, ruleFromPick } from "../components/editor/test-now.logic";
import { typeChoices, type TypeChoice } from "../components/editor/type-choices.logic";
import {
  NO_STAGED_SYSTEMS,
  costSystems,
  describeStagedSystems,
  rowFromServer,
  stageAdd,
  stageRemove,
  stageRow,
  stagedSystemRows,
  unstageSaved,
  systemWrites,
  type StagedSystems,
} from "../components/assignments/staged-systems.logic";
import { resolveCreatePrefill, resolvePersistedConfigId } from "./configEditing.logic";

const nameSchema = healthCheckNameForm.toJsonSchema() as JsonSchema;

const NO_RESULT = undefined as ResultEnvelope | undefined;

/** What shapes one Test now run (see `runTest`). */
interface TestRunOptions {
  upToStep?: { collectorEntryId: string; stepId: string };
  /** The item `configPatch` applies to. */
  itemId?: string;
  configPatch?: Readonly<Record<string, unknown>>;
  strategyConfigPatch?: Readonly<Record<string, unknown>>;
}

interface TestRun {
  result: ResultEnvelope;
  testedAt: number;
  fingerprint: string;
  context: TestContext;
  /** The rules of each check item when the test ran. */
  testedRules: Readonly<Record<string, ReadonlyArray<AssertionItemInput>>>;
  /** Set when the run was cut after one step of a multi-step item ("Run up to this step"). */
  upToStep?: { collectorEntryId: string; stepId: string };
}

/**
 * Scroll an editor anchor into view and move focus there (the kit's
 * `scrollToEditorAnchor`). Called AFTER the commit that expanded the section
 * (see `pendingJump`), so the layout it measures is the expanded one.
 */
function scrollToAnchor(anchor: string): void {
  scrollToEditorAnchor({
    anchor,
    isSection: EDITOR_SECTIONS.some((section) => sectionAnchor(section) === anchor),
  });
}

/**
 * The health check editor: ONE scrolling page with ONE Save, on the create
 * route (`/health-checks/new`) and the edit route (`/health-checks/:configId`).
 * Sections: What to check, Rules, Where it runs, Alerting, More. A docked
 * test panel (a drawer on narrow screens) runs the draft and turns picked
 * values into rules. Nothing is written until Save; Save writes the check,
 * then every staged system change, then every plugin section.
 */
const HealthCheckEditorPageContent = () => {
  const { configId } = useParams<{ configId: string }>();
  const routeConfigId = resolvePersistedConfigId(configId);
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const catalogClient = usePluginClient(CatalogApi);
  const satelliteClient = usePluginClient(SatelliteApi);
  const accessApi = useApi(accessApiRef);

  const [prefill] = React.useState(() =>
    routeConfigId ? {} : resolveCreatePrefill({ search: searchParams }),
  );
  const [handoff] = React.useState(() => peekEditorHandoff(routeConfigId));
  React.useEffect(() => clearEditorHandoff(routeConfigId), [routeConfigId]);

  /** The check created by this page while still on the create route (a part failed). */
  const [createdId, setCreatedId] = React.useState<string>();
  const configurationId = routeConfigId ?? createdId;
  const mode: "create" | "edit" = routeConfigId ? "edit" : "create";

  // --- Access (two planes: the check itself, and each system) -----------------
  const { allowed: canReadGlobal, loading: readGlobalLoading } = accessApi.useAccess(
    healthCheckAccess.configuration.read,
  );
  const { allowed: canManageGlobal } = accessApi.useAccess(healthCheckAccess.configuration.manage);
  const { allowed: hasConfigCapability, loading: configCapabilityLoading } = accessApi.useCanAccessType({
    accessRule: healthCheckAccess.configuration.manage,
    objectType: healthCheckResourceTypes.configuration,
  });
  const configAccessLoading = readGlobalLoading || configCapabilityLoading;
  /** Any check-plane capability: the global read rule, or a team grant / creator. */
  const configPlaneReader = canReadGlobal || hasConfigCapability;
  const { canAccess: canAccessConfig } = accessApi.useResourceAccess({
    accessRule: healthCheckAccess.configuration.manage,
    objectType: healthCheckResourceTypes.configuration,
    resourceIds: configurationId ? [configurationId] : [],
  });
  const canManageConfigInstance = !configurationId || canAccessConfig(configurationId);
  const { isLocked, provenance } = useProvenanceLock({ kind: "Healthcheck", entityId: routeConfigId });
  const provenanceLocks = useProvenanceLocks();

  // --- Mutations ------------------------------------------------------------------
  const createConfiguration = healthCheckClient.createConfiguration.useGatedMutation();
  const createAndAssign = healthCheckClient.createAndAssign.useMutation();
  const updateConfiguration = healthCheckClient.updateConfiguration.useMutation();
  const associateSystem = healthCheckClient.associateSystem.useMutation();
  const disassociateSystem = healthCheckClient.disassociateSystem.useMutation();
  const updateRetention = healthCheckClient.updateRetentionConfig.useMutation();
  const pauseConfiguration = healthCheckClient.pauseConfiguration.useMutation({
    toast: { ok: "Check paused.", fail: "Could not pause the check" },
  });
  const resumeConfiguration = healthCheckClient.resumeConfiguration.useMutation({
    toast: { ok: "Check resumed.", fail: "Could not resume the check" },
  });
  const testNow = healthCheckClient.testNow.useGatedMutation();
  const canCreateConfig = createConfiguration.allowed;

  // --- Data ------------------------------------------------------------------------
  // Type-scoped editor reads go through the gate derived from their contract,
  // so a caller without any health check grant never fires a guaranteed 403.
  const strategiesRead = healthCheckClient.getStrategies.useGatedQuery({});
  const strategiesData = readyData(strategiesRead);
  const strategies = React.useMemo(() => strategiesData ?? [], [strategiesData]);
  const strategiesLoaded = strategiesRead.state === "ready";
  const editor = useEditorForm({
    useLoader: (options) =>
      healthCheckClient.getConfiguration.useGatedQuery(
        { id: routeConfigId ?? "" },
        { ...options, enabled: !!routeConfigId },
      ),
    key: (config) => config.id,
    toForm: draftFromConfiguration,
    initial: emptyDraft(),
    isEqual: (a, b) => isDeepEqual(persistedDraft(a), persistedDraft(b)),
  });
  const { form: draft, setForm, data: savedConfig } = editor;
  const strategy = strategies.find((candidate) => candidate.id === draft.strategyId);
  // The type's ONE display name (the chip the user picked), as the list shows it.
  const typeLabel = checkTypeLabel({
    strategy,
    collectorIds: draft.collectors.map((entry) => entry.collectorId),
  });
  const {
    collectors: availableCollectors,
    loading: collectorsLoading,
    loaded: collectorsLoaded,
  } = useCollectors(draft.strategyId ?? "");
  // `readyData`: picker options and names only (each with a neutral fallback).
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  // Gated: environment read comes from a role (Viewer by default), so a
  // team-scoped user without it gets no environments instead of a 403.
  const environmentData = readyData(catalogClient.listEnvironments.useGatedQuery({}));
  const environmentList = React.useMemo(() => environmentData ?? [], [environmentData]);
  const satellitesData = readyData(satelliteClient.listSatellites.useGatedQuery({}));
  const satellites = React.useMemo(() => satellitesData?.satellites ?? [], [satellitesData]);
  // The locations picker marks the satellites that reported they cannot run this check type.
  const locationSatellites = React.useMemo(
    () => withSatelliteAvailability({ satellites, strategyId: draft.strategyId }),
    [satellites, draft.strategyId],
  );
  const platformNotificationPolicy = readyData(
    healthCheckClient.getPlatformNotificationDefaults.useGatedQuery({}),
  );
  const assignmentsRead = healthCheckClient.getConfigurationAssignments.useGatedQuery(
    { configurationId: configurationId ?? "" },
    { enabled: !!configurationId, gcTime: 0 },
  );
  // Only a READY read counts as settled: a failed read never reads as "not
  // assigned to any system" (it shows its error instead).
  const assignmentsSettled = assignmentsRead.state === "ready";
  const assignmentData = assignmentsRead.state === "ready" ? assignmentsRead.data : undefined;
  const serverRows = React.useMemo(
    () => (assignmentData ?? []).map((row) => rowFromServer(row)),
    [assignmentData],
  );
  const systems = React.useMemo(() => systemsData?.systems ?? [], [systemsData]);
  const systemName = React.useCallback(
    (id: string) => systems.find((system) => system.id === id)?.name ?? "Unnamed system",
    [systems],
  );
  // The SAVED assignments, named: what the status panel reports on.
  const savedSystems = React.useMemo(
    () => serverRows.map((row) => ({ id: row.systemId, name: systemName(row.systemId) })),
    [serverRows, systemName],
  );

  // --- Page state ------------------------------------------------------------------
  const [staged, setStaged] = React.useState<StagedSystems>(() =>
    handoff?.staged ??
    (prefill.systemId
      ? stageAdd({ staged: NO_STAGED_SYSTEMS, server: [], systemId: prefill.systemId, systemName: "" })
      : NO_STAGED_SYSTEMS),
  );
  const [results, setResults] = React.useState<SaveStepResult[]>(() => handoff?.results ?? []);
  const [showAllIssues, setShowAllIssues] = React.useState(() => handoff?.showAllIssues ?? false);
  const [expanded, setExpanded] = React.useState<EditorSectionId[]>(() => handoff?.expanded ?? ["what"]);
  const [strategyConfigValid, setStrategyConfigValid] = React.useState(true);
  const [itemConfigValid, setItemConfigValid] = React.useState<Record<string, boolean>>({});
  /** What each form reports, in the order of its fields: the save bar names them. */
  const [strategyProblems, setStrategyProblems] = React.useState<readonly FieldProblem[]>([]);
  const [itemProblems, setItemProblems] = React.useState<Record<string, readonly FieldProblem[]>>({});
  const [itemRulesValid, setItemRulesValid] = React.useState<Record<string, boolean>>({});
  /** Per item: no rule issue is SHOWN right now (a just-added rule stays neutral until blur or the next attempt). */
  const [itemRulesShownValid, setItemRulesShownValid] = React.useState<Record<string, boolean>>({});
  const [saveAttempted, setSaveAttempted] = React.useState(false);
  /** Save / Test attempts so far: a rule added after the latest one stays neutral. */
  const [attempts, setAttempts] = React.useState(0);
  const [testRun, setTestRun] = React.useState<TestRun | undefined>(handoff?.test);
  const [testContextChoice, setTestContextChoice] = React.useState<TestContext | undefined>(() =>
    initialTestContextChoice(handoff),
  );
  const [testError, setTestError] = React.useState<string>();
  const [pickMessage, setPickMessage] = React.useState<string>();
  const [highlight, setHighlight] = React.useState<{ entryId: string; ruleId: string }>();
  const [typeUndo, setTypeUndo] = React.useState<{ previous: EditorDraft; message: string }>();
  const [ownerTeamId, setOwnerTeamId] = React.useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [addItemOpen, setAddItemOpen] = React.useState(false);
  const [accessOpen, setAccessOpen] = React.useState(false);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [discardKey, setDiscardKey] = React.useState(0);
  /** An anchor to scroll to once the commit that expands its section is on screen. */
  const [pendingJump, setPendingJump] = React.useState<{ anchor: string; seq: number }>();
  React.useLayoutEffect(() => {
    if (!pendingJump) return;
    const frame = requestAnimationFrame(() => scrollToAnchor(pendingJump.anchor));
    return () => cancelAnimationFrame(frame);
  }, [pendingJump]);
  const requestJump = React.useCallback(
    (anchor: string) => setPendingJump((previous) => ({ anchor, seq: (previous?.seq ?? 0) + 1 })),
    [],
  );
  const docked = useDockedTestPanel();
  const drawerSize = useTestDrawerSize();
  const drawerReserve = drawerOpen && !docked ? `${drawerSize.height}px` : undefined;
  const editorParts = useEditorParts();

  // A prefilled system gets its name once the systems list is in.
  React.useEffect(() => {
    setStaged((current) => {
      const unnamed = Object.values(current.rows).filter((row) => !row.systemName);
      if (unnamed.length === 0 || systems.length === 0) return current;
      const rows = { ...current.rows };
      for (const row of unnamed) rows[row.systemId] = { ...row, systemName: systemName(row.systemId) };
      return { ...current, rows };
    });
  }, [systems, systemName]);

  // Sections open on load: in edit, the ones holding non-default values.
  const expandedSeeded = React.useRef(handoff !== undefined);
  React.useEffect(() => {
    if (expandedSeeded.current) return;
    if (mode === "edit" && (!editor.isSeeded || !assignmentsSettled)) return;
    expandedSeeded.current = true;
    setExpanded(initialExpandedSections({ mode, draft, systemCount: serverRows.length }));
  }, [mode, editor.isSeeded, assignmentsSettled, draft, serverRows.length]);

  // Deep links: `#hc-section-more` (and other editor anchors), or a `?node=`
  // of the former tree editor, which is rewritten to its anchor (old links
  // keep working). Applied once the sections are seeded.
  const [deepLinkSystemId, setDeepLinkSystemId] = React.useState<string>();
  const deepLinkApplied = React.useRef(false);
  React.useEffect(() => {
    if (deepLinkApplied.current || !expandedSeeded.current) return;
    if (mode === "edit" && (!editor.isSeeded || !assignmentsSettled)) return;
    deepLinkApplied.current = true;
    const node = searchParams.get("node");
    const link = resolveEditorDeepLink({ hash: location.hash, node });
    if (node !== null) {
      const rest = new URLSearchParams(searchParams);
      rest.delete("node");
      const query = rest.toString();
      void navigate(
        `${location.pathname}${query ? `?${query}` : ""}${link ? `#${link.anchor}` : location.hash}`,
        { replace: true, state: location.state },
      );
    }
    if (!link) return;
    setExpanded((current) => (current.includes(link.section) ? current : [...current, link.section]));
    if (link.systemId) setDeepLinkSystemId(link.systemId);
    requestJump(link.anchor);
  }, [mode, editor.isSeeded, assignmentsSettled, searchParams, location.hash, location.pathname, location.state, navigate, requestJump]);

  const updateDraft = React.useCallback(
    (change: (previous: EditorDraft) => EditorDraft) => setForm((previous) => withDerivedName(change(previous))),
    [setForm],
  );

  // --- Type ------------------------------------------------------------------------
  const choices = React.useMemo(
    () => typeChoices({ strategies, keepStrategyId: draft.strategyId }),
    [strategies, draft.strategyId],
  );
  const draftRef = React.useRef(draft);
  draftRef.current = draft;
  const latestTypePick = React.useMemo(() => createLatestRequest(), []);
  const applyPickedType = React.useCallback(
    ({
      choice,
      nextStrategy,
      collectorDefs,
    }: {
      choice: Pick<TypeChoice, "strategyId" | "templateId" | "label">;
      nextStrategy: (typeof strategies)[number];
      collectorDefs: typeof availableCollectors;
    }) => {
      const previous = draftRef.current;
      const change = applyType({
        draft: previous,
        strategy: nextStrategy,
        template: findTemplate({ strategy: nextStrategy, templateId: choice.templateId }),
        collectorDefs,
        newId: () => crypto.randomUUID(),
      });
      setForm(withDerivedName(change.draft));
      if (previous.strategyId && (change.strategyChanged || change.removedItems.length > 0)) {
        const removed = change.removedItems
          .map((entry) => collectorDefs.find((def) => def.id === entry.collectorId)?.displayName ?? "Unknown check item")
          .join(", ");
        setTypeUndo({
          previous,
          message: `Changed to ${choice.label}.${removed ? ` Removed: ${removed}.` : ""}`,
        });
      } else {
        setTypeUndo(undefined);
      }
      if (!previous.strategyId) {
        setExpanded((current) => [
          ...new Set([...current, ...initialExpandedSections({ mode: "create", draft: change.draft, systemCount: 1 })]),
        ]);
      }
    },
    [setForm],
  );
  const pickType = React.useCallback(
    async (choice: Pick<TypeChoice, "strategyId" | "templateId" | "label">) => {
      const nextStrategy = strategies.find((candidate) => candidate.id === choice.strategyId);
      if (!nextStrategy) return;
      await latestTypePick({
        load: async () =>
          nextStrategy.id === draftRef.current.strategyId && collectorsLoaded
            ? availableCollectors
            : await healthCheckClient.getCollectors.call({ strategyId: nextStrategy.id }),
        onLoaded: (collectorDefs) => applyPickedType({ choice, nextStrategy, collectorDefs }),
        onError: (error) =>
          toast.error(userFacingErrorText({ error, fallback: `Could not change the type to ${choice.label}.` })),
      });
    },
    [strategies, collectorsLoaded, availableCollectors, healthCheckClient, latestTypePick, applyPickedType, toast],
  );

  // Create prefill: a type picked elsewhere (`?strategy=`).
  const prefillApplied = React.useRef(false);
  React.useEffect(() => {
    if (prefillApplied.current || mode !== "create" || !strategiesLoaded) return;
    prefillApplied.current = true;
    const { strategyId } = prefill;
    if (strategyId) {
      const first = choices.find((choice) => choice.strategyId === strategyId);
      if (first) void pickType(first);
    }
  }, [mode, strategiesLoaded, prefill, healthCheckClient, setForm, choices, pickType]);

  // --- Systems -----------------------------------------------------------------------
  const defaults: AssignmentDefaults = draft.assignmentDefaults;
  const dirtySystemIds = React.useMemo(
    () => new Set(editorParts.dirty.flatMap((part) => (part.systemId ? [part.systemId] : []))),
    [editorParts.dirty],
  );
  const rowViews = React.useMemo(
    () => stagedSystemRows({ server: serverRows, staged, defaults, dirtySystemIds }),
    [serverRows, staged, defaults, dirtySystemIds],
  );
  const { canAccess: canManageSystem } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: React.useMemo(() => serverRows.map((row) => row.systemId), [serverRows]),
  });
  const newSystemIds = React.useMemo(
    () => new Set(rowViews.filter((view) => view.isNew).map((view) => view.row.systemId)),
    [rowViews],
  );
  const systemReadOnlyReason = React.useCallback(
    (systemId: string): string | undefined => {
      if (provenanceLocks.getLock({ kind: "System", entityId: systemId }).isLocked) {
        return "This system is managed in Git, so its settings are read-only here.";
      }
      if (!newSystemIds.has(systemId) && !canManageSystem(systemId)) {
        return "You cannot change this system's settings.";
      }
      return undefined;
    },
    [provenanceLocks, newSystemIds, canManageSystem],
  );

  // --- Read-only state --------------------------------------------------------------
  const strategyMissing = mode === "edit" && !!draft.strategyId && strategiesLoaded && !strategy;
  const checkReadOnly = mode === "edit" && (isLocked || !configPlaneReader || !canManageConfigInstance || strategyMissing);
  const createBlocked = mode === "create" && !createConfiguration.accessLoading && !canCreateConfig;

  // --- Test ---------------------------------------------------------------------------
  const testContext: TestContext =
    testContextChoice ??
    defaultTestContext({ systemIds: rowViews.map((view) => view.row.systemId), environments: environmentList });
  const fingerprint = sampleFingerprint({
    strategyId: draft.strategyId,
    strategyConfig: draft.strategyConfig,
    collectors: draft.collectors,
    context: testContext,
  });
  const sampleStale = testRun !== undefined && testRun.fingerprint !== fingerprint;
  const viewerKinds = React.useMemo(
    () => draftViewerKinds({ entries: draft.collectors, collectors: availableCollectors }),
    [draft.collectors, availableCollectors],
  );
  const renderCustomView = useCollectorCustomView({ result: testRun?.result, viewerKinds });
  const testGate = testAvailability({
    typePicked: !!draft.strategyId,
    mayTest: configPlaneReader && testNow.allowed,
    canManageCheck: canManageConfigInstance,
    configValid: strategyConfigValid,
  });
  const canTest = testGate.canRun;
  /**
   * Run Test now. The optional arguments shape THIS run only (never saved):
   * `upToStep` cuts a multi-step item after one step, `configPatch` is merged
   * over one item's config and `strategyConfigPatch` over the check's strategy
   * config (a step editor asks for `{ upToStep, snapshot }` or for every
   * step's screenshot). Resolves with the result, or undefined when the run
   * was not possible or failed (the error shows in the panel).
   */
  const runTest = React.useCallback(
    async (options?: TestRunOptions): Promise<ResultEnvelope | undefined> => {
      if (!draft.strategyId || !canTest) return undefined;
      const { upToStep, itemId, configPatch, strategyConfigPatch } = options ?? {};
      setShowAllIssues(true);
      setAttempts((count) => count + 1);
      setTestError(undefined);
      setPickMessage(undefined);
      const context = testContext;
      const runFingerprint = fingerprint;
      const collectors =
        configPatch && itemId
          ? draft.collectors.map((entry) =>
              entry.id === itemId ? { ...entry, config: { ...entry.config, ...configPatch } } : entry,
            )
          : draft.collectors;
      const strategyConfig = strategyConfigPatch
        ? { ...draft.strategyConfig, ...strategyConfigPatch }
        : draft.strategyConfig;
      return new Promise<ResultEnvelope | undefined>((resolve) => {
        testNow.mutate(
          {
            strategyId: draft.strategyId ?? "",
            config: strategyConfig,
            collectors,
            ...(configurationId ? { existingConfigurationId: configurationId } : {}),
            ...(context.systemId ? { systemId: context.systemId } : {}),
            ...(context.environmentId ? { environmentId: context.environmentId } : {}),
            ...(context.satelliteId ? { satelliteId: context.satelliteId } : {}),
            ...(upToStep ? { upToStep } : {}),
          },
          {
            onSuccess: (result) => {
              setTestRun({
                result,
                testedAt: Date.now(),
                fingerprint: runFingerprint,
                context,
                testedRules: Object.fromEntries(draft.collectors.map((entry) => [entry.id, entry.assertions ?? []])),
                ...(upToStep ? { upToStep } : {}),
              });
              // The server ran without the rules the user has not finished yet
              // (the same `draftForTest`): say which (UX re-check N4).
              setPickMessage(
                skippedRulesNote({
                  skipped: draftForTest({
                    collectors: draft.collectors,
                    collectorLabel: (entry) =>
                      availableCollectors.find((def) => def.id === entry.collectorId)?.displayName ??
                      "Unknown check item",
                  }).skipped,
                }),
              );
              resolve(result);
            },
            onError: (error) => {
              setTestError(userFacingErrorText({ error, fallback: "The test could not run." }));
              resolve(NO_RESULT);
            },
          },
        );
      });
    },
    [draft, canTest, testContext, fingerprint, testNow, configurationId, availableCollectors],
  );

  const assertableOf = React.useCallback(
    (entryId: string) => {
      const entry = draft.collectors.find((candidate) => candidate.id === entryId);
      return availableCollectors.find((def) => def.id === entry?.collectorId)?.result.assertable ?? [];
    },
    [draft.collectors, availableCollectors],
  );
  const entryIds = React.useMemo(() => draft.collectors.map((entry) => entry.id), [draft.collectors]);
  const describePick = React.useCallback(
    (pick: ResultPick) =>
      describePickedRule({ pick, entryIds, assertableOf }) ?? "This value is not on a check item",
    [entryIds, assertableOf],
  );
  const onPick = React.useCallback(
    (pick: ResultPick) => {
      if (checkReadOnly) return;
      const made = ruleFromPick({
        pick,
        entryIds,
        itemsOf: (entryId) => draft.collectors.find((entry) => entry.id === entryId)?.assertions ?? [],
        assertableOf,
      });
      if (!made) {
        setPickMessage("That value is not on a check item. Pick a value of a check item.");
        return;
      }
      updateDraft((previous) => ({
        ...previous,
        collectors: previous.collectors.map((entry) =>
          entry.id === made.entryId ? { ...entry, assertions: appendRule({ items: entry.assertions ?? [], rule: made.rule }) } : entry,
        ),
      }));
      setHighlight({ entryId: made.entryId, ruleId: made.rule.id ?? "" });
      setExpanded((current) => (current.includes("rules") ? current : [...current, "rules"]));
      setPickMessage(`Added a rule: ${describePick(pick)}.`);
    },
    [checkReadOnly, entryIds, draft.collectors, assertableOf, updateDraft, describePick],
  );

  // --- Template preview -------------------------------------------------------------
  const previewSystem = systems.find((system) => system.id === testContext.systemId);
  const previewEnvironment = environmentList.find((environment) => environment.id === testContext.environmentId);
  const templatePreviewContext = React.useMemo(() => {
    if (!previewSystem && !previewEnvironment) return;
    return buildTemplatePreviewContext({
      environmentFields: environmentToPreviewFields(previewEnvironment),
      check: { id: configurationId ?? "new", name: draft.name || "Health check", intervalSeconds: draft.intervalSeconds },
      ...(previewSystem
        ? { system: { id: previewSystem.id, name: previewSystem.name, metadata: previewSystem.metadata ?? {} } }
        : {}),
    });
  }, [previewSystem, previewEnvironment, configurationId, draft.name, draft.intervalSeconds]);
  const templateCompletionProvider = React.useMemo(
    () =>
      createReferenceCompletionProvider(
        buildHealthCheckTemplateProperties({
          environmentFields: environmentToPreviewFields(previewEnvironment),
          ...(previewSystem?.metadata ? { systemFields: previewSystem.metadata } : {}),
        }),
      ),
    [previewEnvironment, previewSystem],
  );
  const formHost = React.useMemo(() => ({ hostValues: draft.strategyConfig }), [draft.strategyConfig]);
  const strategyConfigKey = React.useMemo(() => JSON.stringify(draft.strategyConfig), [draft.strategyConfig]);

  // --- Issues --------------------------------------------------------------------------
  const writes = React.useMemo(
    () => systemWrites({ server: serverRows, staged, configurationId: configurationId ?? "" }),
    [serverRows, staged, configurationId],
  );
  const needsManagedSystem =
    mode === "create" && !configurationId && createBlocked && !writes.some((write) => write.kind === "associate");
  const missingItemIds =
    strategy && collectorsLoaded
      ? draft.collectors
          .filter((entry) => !availableCollectors.some((def) => def.id === entry.collectorId))
          .map((entry) => entry.id)
      : [];
  const itemsNote = checkItemsNote({
    mode: configurationId ? "edit" : "create",
    strategy,
    itemCount: draft.collectors.length,
    offeredCount: collectorsLoaded ? availableCollectors.length : 0,
  });
  const issueArgs = {
    mode,
    draft,
    strategyConfigValid,
    itemConfigValid,
    itemLabel: (entryId: string) => {
      const entry = draft.collectors.find((candidate) => candidate.id === entryId);
      return availableCollectors.find((def) => def.id === entry?.collectorId)?.displayName ?? "Check item";
    },
    strategyMissing,
    missingItemIds,
    needsManagedSystem,
    systemWrites: writes,
    strategyProblems,
    itemProblems,
    ...(itemsNote?.blocksSave ? { missingItems: itemsNote.text } : {}),
  };
  /** Every issue: what blocks Save. */
  const issues = editorIssues({ ...issueArgs, itemRulesValid });
  /** The issues SHOWN right now (nav, section badges, footer): a just-added rule is not one yet. */
  const displayIssues = editorIssues({ ...issueArgs, itemRulesValid: { ...itemRulesValid, ...itemRulesShownValid } });
  const issueCounts = issuesBySection({ issues: displayIssues, revealed: showAllIssues });

  // --- Dirty and guard -----------------------------------------------------------------
  const configDirty = mode === "create" && !configurationId ? !!draft.strategyId : editor.dirty;
  const dirty =
    configDirty ||
    Object.keys(staged.rows).length > 0 ||
    staged.removed.length > 0 ||
    editorParts.dirty.length > 0;
  const guard = useUnsavedChangesGuard({ dirty });

  const issuesRef = React.useRef(displayIssues);
  issuesRef.current = displayIssues;
  /** Expand the anchor's section first, then scroll once that is committed. */
  const jumpTo = React.useCallback(
    (anchor: string) => {
      const section =
        EDITOR_SECTIONS.find((candidate) => anchor === sectionAnchor(candidate)) ??
        issuesRef.current.find((issue) => issue.anchor === anchor)?.section ??
        resolveEditorDeepLink({ hash: anchor, node: null })?.section;
      if (section) {
        setExpanded((current) => (current.includes(section) ? current : [...current, section]));
      }
      requestJump(anchor);
    },
    [requestJump],
  );

  // --- Save --------------------------------------------------------------------------
  const payload = (value: EditorDraft): CreateHealthCheckConfiguration => ({
    name: value.name.trim(),
    strategyId: value.strategyId ?? "",
    config: value.strategyConfig,
    intervalSeconds: value.intervalSeconds,
    collectors: value.collectors,
    assignmentDefaults: value.assignmentDefaults,
  });

  const runStep = async ({ step, id }: { step: SaveStep; id: string | undefined }): Promise<string | void> => {
    const body = payload(draft);
    switch (step.kind) {
      case "createConfig": {
        try {
          const created = await createConfiguration.mutateAsync({ ...body, ...(ownerTeamId ? { teamId: ownerTeamId } : {}) });
          return created.id;
        } catch (error) {
          const inline = teamCreateErrorMessage(error);
          if (inline) setOwnerTeamError(inline);
          throw error;
        }
      }
      case "createAndAssign": {
        const { configurationId: _unused, ...assignment } = step.write.body;
        const created = await createAndAssign.mutateAsync({
          ...assignment,
          configuration: body,
          systemId: step.write.systemId,
        });
        return created.id;
      }
      case "updateConfig": {
        await updateConfiguration.mutateAsync({ id: id ?? "", body });
        return;
      }
      case "system": {
        const { write } = step;
        const configurationIdForWrite = id ?? "";
        if (write.kind === "disassociate") {
          await disassociateSystem.mutateAsync({ systemId: write.systemId, configurationId: configurationIdForWrite });
          return;
        }
        if (write.kind === "associate") {
          await associateSystem.mutateAsync({
            systemId: write.systemId,
            body: { ...write.body, configurationId: configurationIdForWrite },
          });
          if (write.retention) {
            await updateRetention.mutateAsync({
              systemId: write.systemId,
              configurationId: configurationIdForWrite,
              retentionConfig: write.retention,
            });
          }
          return;
        }
        await updateRetention.mutateAsync({
          systemId: write.systemId,
          configurationId: configurationIdForWrite,
          retentionConfig: write.retention,
        });
        return;
      }
      case "part": {
        const part = editorParts.dirty.find((candidate) => candidate.id === step.partId);
        if (part) await part.save({ configurationId: id ?? "" });
        return;
      }
    }
  };

  const save = async () => {
    if (saving) return;
    setShowAllIssues(true);
    setSaveAttempted(true);
    setAttempts((count) => count + 1);
    setOwnerTeamError(null);
    if (issues.length > 0) {
      const sections = [...new Set(issues.map((issue) => issue.section))];
      setExpanded((current) => [...new Set([...current, ...sections])]);
      const first = issues[0];
      if (first) requestJump(first.anchor);
      return;
    }
    const steps = buildSavePlan({
      configurationId,
      configDirty,
      canCreateConfig,
      systemWrites: writes,
      parts: editorParts.dirty,
    });
    if (steps.length === 0) {
      toast.info("Nothing to save.");
      return;
    }
    setSaving(true);
    try {
      const outcome = await executeSavePlan({
        steps,
        configurationId,
        run: ({ step, configurationId: id }) => runStep({ step, id }),
      });
      setResults(outcome.results);
      if (outcome.aborted) return;
      editor.markSaved();
      const saved = savedSystemIds({ steps, results: outcome.results });
      const afterSave = (current: StagedSystems) =>
        unstageSaved({ current, sent: staged, server: serverRows, savedSystemIds: saved });
      setStaged(afterSave);
      const failed = outcome.results.filter((result) => !result.ok);
      if (failed.length === 0) toast.success(mode === "create" ? doneText({ thing: "Health check", done: "created" }) : CHANGES_SAVED);
      const newId = outcome.configurationId;
      if (!routeConfigId && newId) {
        setCreatedId(newId);
        // A plugin part keeps its unsaved state only while this page is
        // mounted, so stay here until every part saved; retries update.
        if (!failed.some((result) => result.key.startsWith("part:"))) {
          stashEditorHandoff({
            configurationId: newId,
            handoff: {
              // Nothing could be changed since: the page is locked meanwhile.
              staged: afterSave(staged),
              results: outcome.results,
              expanded,
              showAllIssues: true,
              ...(testRun ? { test: testRun } : {}),
              ...(testContextChoice ? { testContext: testContextChoice } : {}),
            },
          });
          // Saved: the hand-off to the new check's page is not "leaving".
          guard.markSaved();
          void navigate(resolveRoute(healthcheckRoutes.routes.edit, { configId: newId }), { replace: true });
        }
      }
    } catch (error) {
      setResults([{ key: "config", label: "Check", ok: false, message: userFacingErrorText({ error, fallback: "Could not save the check." }) }]);
    } finally {
      setSaving(false);
    }
  };

  const discard = async () => {
    const ok = await confirm.confirmDiscard();
    if (!ok) return;
    editor.reset();
    setStaged(NO_STAGED_SYSTEMS);
    setResults([]);
    setTypeUndo(undefined);
    setDiscardKey((key) => key + 1);
  };

  // Keyboard: Ctrl/Cmd+S saves (the kit's shortcut), Ctrl/Cmd+Enter tests.
  useSaveShortcut({ onSave: () => void save(), pending: saving, settling: collectorsLoading });
  const runTestRef = React.useRef(runTest);
  runTestRef.current = runTest;
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isTestShortcut(event)) return;
      // Capture phase + stopPropagation: the focused control must not ALSO
      // act on the key (a focused Radix Select opens on Enter whatever the
      // modifiers, so Cmd+Enter in the Test drawer used to pop its picker).
      event.preventDefault();
      event.stopPropagation();
      void runTestRef.current();
    };
    globalThis.addEventListener("keydown", onKey, { capture: true });
    return () => globalThis.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  // --- Pause / resume (applies now, not part of Save) --------------------------------
  /** Neither asks first: the same button undoes it. */
  const togglePaused = () => {
    if (!routeConfigId || !savedConfig) return;
    if (savedConfig.paused) {
      resumeConfiguration.mutate({ id: routeConfigId });
      return;
    }
    pauseConfiguration.mutate({ id: routeConfigId });
  };

  useBreadcrumbLabel({
    routeId: healthcheckRoutes.routes.edit.id,
    label: mode === "edit" ? savedConfig?.name : undefined,
  });

  const codeFocused = useCodeEditorFocused();
  const indexSections = React.useMemo(
    () =>
      (draft.strategyId ? EDITOR_SECTIONS : (["what"] as const)).map((id) => ({
        id,
        title: SECTION_TITLES[id],
        anchor: sectionAnchor(id),
      })),
    [draft.strategyId],
  );
  const activeSection = useActiveSection(indexSections);

  // --- Slots --------------------------------------------------------------------------
  const sectionSlotContext = React.useMemo(
    () =>
      draft.strategyId
        ? {
            ...(configurationId ? { configurationId } : {}),
            strategyId: draft.strategyId,
            readOnly: checkReadOnly,
            registerPart: editorParts.registerPart,
          }
        : undefined,
    [configurationId, draft.strategyId, checkReadOnly, editorParts.registerPart],
  );

  // --- Loading / not found -------------------------------------------------------------
  const notFound = (
    <NotFound
      subject="health check"
      backTo={{ label: "health checks", to: resolveRoute(healthcheckRoutes.routes.config) }}
    />
  );
  if (mode === "edit" && editor.isLoading) {
    return (
      <PageLayout title={editorTitle({ kind: "health check", mode: "edit" })} loading>
        <div />
      </PageLayout>
    );
  }
  if (mode === "edit" && editor.isError && isRefusal(editor.error)) return notFound;
  if (mode === "edit" && editor.isError) {
    return (
      <PageLayout title={editorTitle({ kind: "health check", mode: "edit" })}>
        <QueryErrorState error={editor.error} onRetry={editor.refetch} resource="health check" />
      </PageLayout>
    );
  }
  if (mode === "edit" && !savedConfig) {
    return notFound;
  }

  const typePicked = !!draft.strategyId;

  const isExpanded = (section: EditorSectionId) => expanded.includes(section) || (section === "what" && !typePicked);
  const setSectionExpanded = (section: EditorSectionId) => (open: boolean) =>
    setExpanded((current) => (open ? [...new Set([...current, section])] : current.filter((id) => id !== section)));
  const selectedChoiceKey = draft.strategyId
    ? draft.templateId
      ? `${draft.strategyId}:${draft.templateId}`
      : (choices.find((choice) => choice.strategyId === draft.strategyId)?.key ?? draft.strategyId)
    : undefined;
  const itemLabel = (entry: CollectorConfigEntry) =>
    availableCollectors.find((def) => def.id === entry.collectorId)?.displayName ?? "Unknown check item";
  /** The type's default rules, when an item of it without rules is graded by them. */
  const defaultRulesOf = (entry: CollectorConfigEntry): ReadonlyArray<AssertionItemInput> | undefined => {
    const def = availableCollectors.find((candidate) => candidate.id === entry.collectorId);
    return def?.defaultRulesWhenUnruled ? def.result.defaults : undefined;
  };
  const ruleCount = draft.collectors.reduce((sum, entry) => sum + (entry.assertions?.length ?? 0), 0);
  const assignedNames = rowViews.map((view) => view.row.systemName);
  const liveTest = testRun
    ? liveTestOutcome({
        result: testRun.result,
        items: draft.collectors.map((entry) => ({
          entryId: entry.id,
          label: itemLabel(entry),
          assertions: (entry.assertions ?? []) satisfies ReadonlyArray<AssertionItemInput>,
          assertable: assertableOf(entry.id),
          ...(testRun.testedRules[entry.id] ? { tested: testRun.testedRules[entry.id] } : {}),
          ...(defaultRulesOf(entry) ? { defaultRules: defaultRulesOf(entry) } : {}),
        })),
      })
    : undefined;
  const runVolume = runCost({
    intervalSeconds: draft.intervalSeconds,
    systems: costSystems({
      rows: rowViews.map((view) => view.row),
      systemEnvironmentIds: (systemId) =>
        environmentList.filter((environment) => environment.systemIds.includes(systemId)).map((environment) => environment.id),
    }),
  });
  const satelliteName = (id: string) => satellites.find((satellite) => satellite.id === id)?.name;
  const summary = typePicked
    ? [
        ...describeHealthCheckDraft({
          name: draft.name || "Unnamed check",
          strategyLabel: typeLabel ?? "",
          intervalSeconds: draft.intervalSeconds,
          collectors: draft.collectors,
          collectorInfo: (collectorId) => {
            const def = availableCollectors.find((candidate) => candidate.id === collectorId);
            return def ? { label: def.displayName, assertable: def.result.assertable } : undefined;
          },
          assignmentDefaults: defaults,
          strategyThresholds: strategy?.defaultStateThresholds,
          systemNames: assignedNames,
          satelliteName,
          ...(runVolume ? { runVolume } : {}),
        }),
        ...describeStagedSystems({
          server: serverRows,
          staged,
          intervalSeconds: draft.intervalSeconds,
          strategyThresholds: strategy?.defaultStateThresholds,
          satelliteName,
        }),
      ]
    : [];
  const verdictLine = liveTest ? describeLastTest({ outcome: liveTest, stale: sampleStale }) : undefined;
  /** The docked panel steps aside while a code editor has focus (the code gets the column). */
  const showDocked = docked && typePicked && !codeFocused;
  const systemManagerOnly = mode === "edit" && !configAccessLoading && !configPlaneReader;
  const enabledSystemCount = rowViews.filter((view) => view.row.enabled).length;

  const barWarning = saveBarWarning({
    mode,
    systemCount: enabledSystemCount,
    attempted: saveAttempted,
    complete: typePicked && issues.length === 0,
    itemsNote,
  });
  /** Open the test drawer, and run at once when nothing is left to fill in. */
  const toggleTestDrawer = () => {
    setDrawerOpen(!drawerOpen);
    if (!drawerOpen && canTest && !issues.some((issue) => issue.section === "what" || issue.section === "rules")) {
      void runTest();
    }
  };
  const footerReadOnly =
    mode === "create" && createBlocked && !configPlaneReader
      ? "You cannot create health checks."
      : undefined;

  const strategyKeepExisting =
    mode === "edit" && strategy?.configSchema
      ? (savedConfig?.configuredSecrets?.strategy ?? listSecretFieldKeys(strategy.configSchema))
      : [];
  const itemStoredSecretKeys = (entryId: string): string[] | undefined =>
    mode === "edit"
      ? savedConfig?.configuredSecrets
        ? (savedConfig.configuredSecrets.collectors[entryId] ?? [])
        : undefined
      : [];
  const moreOptions = moreOptionsState({
    forms: [
      { schema: strategy?.configSchema, values: draft.strategyConfig, keepExistingSecretFields: strategyKeepExisting },
      ...draft.collectors.map((entry) => ({
        schema: availableCollectors.find((def) => def.id === entry.collectorId)?.configSchema,
        values: entry.config,
      })),
    ],
  });
  /** The strategy form, or one part of it. Validity is reported by the essential part (it covers the whole form). */
  const renderStrategyForm = (part: FormPart) =>
    strategy?.configSchema ? (
      <DynamicForm
        key={`strategy-${part}-${discardKey}`}
        schema={strategy.configSchema}
        part={part}
        value={draft.strategyConfig}
        idPrefix="hc-strategy"
        revealAllErrors={showAllIssues}
        onDefaultsFilled={(fill) =>
          editor.fillDefaults((form) =>
            form.strategyId === draft.strategyId ? { ...form, strategyConfig: fill(form.strategyConfig) } : form,
          )
        }
        onValueChange={(strategyConfig) => updateDraft((previous) => ({ ...previous, strategyConfig }))}
        {...(part === "essential"
          ? { onValidChange: setStrategyConfigValid, onProblemsChange: setStrategyProblems }
          : {})}
        templatePreviewContext={schemaHasTemplatableFields(strategy.configSchema) ? templatePreviewContext : undefined}
        templateCompletionProvider={templateCompletionProvider}
        templatableFieldsOnly
        keepExistingSecretFields={strategyKeepExisting}
      />
    ) : null;
  /** Test now as one check item's field editors see it (a flow shows each step's result). */
  const itemTestState = (entry: CollectorConfigEntry): CollectorTestState => {
    const values = sampleValuesFor({ result: testRun?.result, entryId: entry.id });
    const upTo = testRun?.upToStep?.collectorEntryId === entry.id ? testRun.upToStep.stepId : undefined;
    return {
      run: ({ upToStepId, configPatch, strategyConfigPatch } = {}) =>
        runTest({
          itemId: entry.id,
          ...(upToStepId ? { upToStep: { collectorEntryId: entry.id, stepId: upToStepId } } : {}),
          ...(configPatch ? { configPatch } : {}),
          ...(strategyConfigPatch ? { strategyConfigPatch } : {}),
        }),
      result: testRun?.result,
      running: testNow.isPending,
      canRun: canTest,
      ...(testGate.canRun ? {} : { disabledReason: testGate.reason }),
      ...(testError ? { error: testError } : {}),
      ...(values ? { values } : {}),
      stale: sampleStale,
      ...(testRun ? { testedAt: testRun.testedAt } : {}),
      ...(upTo ? { lastUpToStepId: upTo } : {}),
    };
  };
  const renderItem = ({ entry, part }: { entry: CollectorConfigEntry; part: FormPart }) => (
    <CheckItemCard
      test={itemTestState(entry)}
      key={`${entry.id}-${part}-${discardKey}`}
      part={part}
      entry={entry}
      collectorDef={availableCollectors.find((def) => def.id === entry.collectorId)}
      storedSecretKeys={itemStoredSecretKeys(entry.id)}
      onConfigChange={(config) =>
        updateDraft((previous) => ({
          ...previous,
          collectors: previous.collectors.map((candidate) => (candidate.id === entry.id ? { ...candidate, config } : candidate)),
        }))
      }
      onDefaultsFilled={(fill) =>
        editor.fillDefaults((form) => ({
          ...form,
          collectors: form.collectors.map((candidate) =>
            candidate.id === entry.id ? { ...candidate, config: fill(candidate.config) } : candidate,
          ),
        }))
      }
      onValidChange={(valid) =>
        setItemConfigValid((current) => (current[entry.id] === valid ? current : { ...current, [entry.id]: valid }))
      }
      onProblemsChange={(problems) => setItemProblems((current) => ({ ...current, [entry.id]: problems }))}
      onRemove={() => {
        updateDraft((previous) => ({
          ...previous,
          collectors: previous.collectors.filter((candidate) => candidate.id !== entry.id),
        }));
        setItemConfigValid(({ [entry.id]: _config, ...rest }) => rest);
        setItemProblems(({ [entry.id]: _problems, ...rest }) => rest);
        setItemRulesValid(({ [entry.id]: _rules, ...rest }) => rest);
        setItemRulesShownValid(({ [entry.id]: _shown, ...rest }) => rest);
      }}
      removable
      readOnly={checkReadOnly}
      showInlineErrors={showAllIssues}
      templatePreviewContext={templatePreviewContext}
      templateCompletionProvider={templateCompletionProvider}
      resolversDependencyKey={strategyConfigKey}
      {...(strategy?.unavailableReason ? { unavailableReason: strategy.unavailableReason } : {})}
    />
  );

  const testPanel = (
    <TestPanel
      context={testContext}
      onContextChange={setTestContextChoice}
      systems={[
        ...rowViews.map((view) => ({ id: view.row.systemId, name: view.row.systemName })),
        ...systems
          .filter((system) => !rowViews.some((view) => view.row.systemId === system.id))
          .map((system) => ({ id: system.id, name: system.name })),
      ]}
      environments={environmentList.filter(
        (environment) => !!testContext.systemId && environment.systemIds.includes(testContext.systemId),
      )}
      satellites={satellites}
      result={liveTest?.envelope}
      {...(liveTest ? { serverOutcome: liveTest.serverOutcome } : {})}
      testedAt={testRun?.testedAt}
      stale={sampleStale || (liveTest?.unchecked ?? 0) > 0}
      running={testNow.isPending}
      error={testError}
      canRun={canTest}
      {...(testGate.canRun ? {} : { disabledReason: testGate.reason })}
      onRun={() => void runTest()}
      onPick={onPick}
      describePick={describePick}
      pickMessage={pickMessage}
      {...(highlight ? { onShowRule: () => jumpTo(`hc-rules-${highlight.entryId}`) } : {})}
      inDrawer={!docked}
      {...(renderCustomView ? { renderCustomView } : {})}
    />
  );

  return (
    <PageLayout
      title={editorTitle({ kind: "health check", mode: mode === "edit" ? "edit" : "create", name: draft.name })}
      subtitle={typeLabel ?? "Choose what to check, where it runs and when it alerts."}
      maxWidth="full"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {routeConfigId && (
            <FollowButton target={healthCheckTarget} resourceKey={routeConfigId} label={draft.name || "Unnamed check"} />
          )}
          {routeConfigId && savedConfig && canManageConfigInstance && configPlaneReader && !isLocked && (
            <Button variant="secondary" onClick={togglePaused} title="Applies now, not with Save">
              {savedConfig.paused ? (
                <Play className="h-4 w-4" aria-hidden />
              ) : (
                <Pause className="h-4 w-4" aria-hidden />
              )}
              {savedConfig.paused ? "Resume" : "Pause"}
            </Button>
          )}
        </div>
      }
    >
      {/* A create ends on the new check's own page, so an edit made meanwhile
          would be lost: nothing can be changed until then. */}
      <div
        className="space-y-4"
        style={drawerReserve ? { paddingBottom: drawerReserve } : undefined}
        inert={saving && !routeConfigId}
      >
        {isLocked && provenance && <GitOpsLockBanner provenance={provenance} />}
        {systemManagerOnly && (
          <Alert tone="info">
            <AlertIcon>
              <ShieldExclamationPoint className="h-4 w-4" />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>You manage this check&apos;s systems</AlertTitle>
              <AlertDescription>
                The check itself (what it checks, its rules and schedule) is managed by its owning team and reads as-is
                here. The settings of the systems you manage are yours to change.
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}
        {mode === "edit" && routeConfigId && !configAccessLoading && configPlaneReader && !canManageConfigInstance && (
          <MissingAccessNotice
            subject="this health check"
            action="edit"
            resourceType={healthCheckResourceTypes.configuration}
            resourceId={routeConfigId}
            inheritedFrom={{
              parentType: catalogResourceTypes.system,
              parentIds: serverRows.map((row) => row.systemId),
              kind: "configuration",
            }}
          />
        )}
        {mode === "edit" && assignmentsRead.state === "error" && (
          <QueryErrorState
            error={assignmentsRead.error}
            onRetry={() => void assignmentsRead.refetch()}
            resource="assigned systems"
          />
        )}
        {mode === "edit" && assignmentsSettled && serverRows.length === 0 && (
          <Alert tone="warning">
            <AlertIcon>
              <Unplug className="h-4 w-4" />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>This check is not running</AlertTitle>
              <AlertDescription>
                A health check runs only on the systems it is assigned to.{" "}
                <Button variant="link" size="inline" className="text-current underline" onClick={() => jumpTo("hc-systems")}>
                  Add a system
                </Button>{" "}
                to start it.
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}
        {savedConfig?.paused && (
          <Alert tone="info">
            <AlertIcon>
              <Pause className="h-4 w-4" />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>This check is paused</AlertTitle>
              <AlertDescription>It does not run on any system until you resume it.</AlertDescription>
            </AlertContent>
            {canManageConfigInstance && configPlaneReader && !isLocked && (
              <Button variant="secondary" size="sm" className="shrink-0" onClick={togglePaused}>
                <Play className="h-4 w-4" aria-hidden />
                Resume
              </Button>
            )}
          </Alert>
        )}

        {mode === "edit" && routeConfigId && savedConfig && assignmentsSettled && serverRows.length > 0 && (
          <CheckStatusPanel
            configurationId={routeConfigId}
            systems={savedSystems}
            paused={savedConfig.paused}
          />
        )}

        <div className="flex gap-6">
          {typePicked && (
            <EditorSectionIndex
              sections={indexSections}
              issues={issueCounts}
              {...(activeSection ? { active: activeSection } : {})}
              onJump={jumpTo}
            />
          )}
          <div className="min-w-0 flex-1 space-y-4">
            {typePicked && <EditorSectionJump sections={indexSections} issues={issueCounts} onJump={jumpTo} />}
            <FormHostProvider value={formHost}>
              {/* 1. What to check */}
              <EditorSection
                anchor={sectionAnchor("what")}
                title={SECTION_TITLES.what}
                collapsible={typePicked}
                expanded={isExpanded("what")}
                onExpandedChange={setSectionExpanded("what")}
                issueCount={issueCounts.what}
                summary={
                  typePicked
                    ? `${typeLabel ?? "Unknown type"}: ${draft.name || "unnamed"}, ${draft.collectors.length} check item${draft.collectors.length === 1 ? "" : "s"}`
                    : "Choose what to check"
                }
              >
                {mode === "create" && !configurationId ? (
                  <div className="space-y-2">
                    <TypeChips
                      choices={choices}
                      selectedKey={selectedChoiceKey}
                      onPick={(choice) => void pickType(choice)}
                      disabled={!configPlaneReader && !createBlocked}
                    />
                    {typeUndo && (
                      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="status">
                        {typeUndo.message}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setForm(typeUndo.previous);
                            setTypeUndo(undefined);
                          }}
                        >
                          Undo
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm">
                    <span className="text-muted-foreground">Type: </span>
                    <span className="font-medium">{typeLabel ?? "Unknown type"}</span>
                    {strategy?.description && <span className="text-muted-foreground"> - {strategy.description}</span>}
                  </p>
                )}
                {typePicked && (
                  <>
                    {strategy?.setupInstructions && (
                      <Panel surface="inset" padding="none" className="overflow-hidden">
                        <Disclosure
                          variant="row"
                          label={
                            <>
                              <BookOpen className="h-4 w-4 text-muted-foreground" aria-hidden />
                              Setup guide
                            </>
                          }
                        >
                          <div className="border-t border-border px-3 py-2 text-sm">
                            <MarkdownBlock size="sm">{strategy.setupInstructions}</MarkdownBlock>
                          </div>
                        </Disclosure>
                      </Panel>
                    )}
                    {/* Required fields first; everything optional is under ONE "More options". */}
                    {strategy?.configSchema && (
                      <fieldset id="hc-strategy-config" disabled={checkReadOnly} className="min-w-0 scroll-mt-20 empty:hidden">
                        {renderStrategyForm("essential")}
                      </fieldset>
                    )}
                    <div id={CHECK_ITEMS_ANCHOR} className="scroll-mt-20 space-y-3">
                      <Subheading>Check items</Subheading>
                      {collectorsLoading && <Spinner label="Loading check items..." />}
                      {itemsNote && (
                        <p
                          className={cn(
                            "rounded-md border border-dashed border-border bg-card px-3 py-2 text-sm",
                            itemsNote.tone === "warning" && (mode === "edit" || showAllIssues)
                              ? "text-warning"
                              : "text-muted-foreground",
                          )}
                          data-testid="hc-no-items"
                        >
                          {itemsNote.text}
                        </p>
                      )}
                      {draft.collectors.map((entry) => renderItem({ entry, part: "essential" }))}
                      {!checkReadOnly && strategy && (
                        <Button
                          variant={itemsNote?.tone === "warning" ? "primary" : "secondary"}
                          onClick={() => setAddItemOpen(true)}
                        >
                          <Plus aria-hidden />
                          {draft.collectors.length === 0 ? "Add check item" : "Add another check item"}
                        </Button>
                      )}
                    </div>
                    <fieldset disabled={checkReadOnly} className="min-w-0 max-w-xl">
                      <DynamicForm
                        schema={nameSchema}
                        value={{ name: draft.name }}
                        idPrefix="hc-name"
                        revealAllErrors={showAllIssues}
                        onDefaultsFilled={() => {}}
                        onValueChange={(next) => {
                          const name = typeof next.name === "string" ? next.name : "";
                          updateDraft((previous) => withEditedName({ draft: previous, name }));
                        }}
                      />
                      {!draft.nameEdited && draft.name && (
                        <p className="mt-1 text-xs text-muted-foreground">Named after the target until you type a name.</p>
                      )}
                    </fieldset>
                    {moreOptions.visible && (
                      <MoreOptionsDisclosure key={`more-${discardKey}`} id="hc-more-options" changed={moreOptions.changed} {...(pendingJump ? { jump: pendingJump } : {})}>
                        {strategy?.configSchema && (
                          <fieldset disabled={checkReadOnly} className="min-w-0 space-y-3 empty:hidden">
                            <Subheading headingLevel={4}>Check settings</Subheading>
                            {renderStrategyForm("rest")}
                          </fieldset>
                        )}
                        {draft.collectors.map((entry) => renderItem({ entry, part: "rest" }))}
                      </MoreOptionsDisclosure>
                    )}
                  </>
                )}
              </EditorSection>
            </FormHostProvider>

            {typePicked && (
              <>
                {/* 2. Rules */}
                <EditorSection
                  anchor={sectionAnchor("rules")}
                  title={SECTION_TITLES.rules}
                  collapsible
                  expanded={isExpanded("rules")}
                  onExpandedChange={setSectionExpanded("rules")}
                  issueCount={issueCounts.rules}
                  summary={rulesSummary({ ruleCount, itemCount: draft.collectors.length })}
                >
                  {draft.collectors.length === 0 && (
                    <p className="text-sm text-muted-foreground">Add a check item to write rules for it.</p>
                  )}
                  {draft.collectors.map((entry) => {
                    const def = availableCollectors.find((candidate) => candidate.id === entry.collectorId);
                    const values = sampleValuesFor({ result: testRun?.result, entryId: entry.id });
                    return (
                      <div key={`${entry.id}-${discardKey}`} id={`hc-rules-${entry.id}`} className="scroll-mt-20 space-y-2">
                        <Subheading>{itemLabel(entry)}</Subheading>
                        <RuleEditor
                          assertable={def?.result.assertable ?? []}
                          value={entry.assertions ?? []}
                          saved={savedConfig?.collectors?.find(({ id }) => id === entry.id)?.assertions}
                          onChange={(assertions) =>
                            updateDraft((previous) => ({
                              ...previous,
                              collectors: previous.collectors.map((candidate) =>
                                candidate.id === entry.id ? { ...candidate, assertions } : candidate,
                              ),
                            }))
                          }
                          showAllIssues={showAllIssues}
                          attemptCount={attempts}
                          onValidChange={(valid) =>
                            setItemRulesValid((current) => (current[entry.id] === valid ? current : { ...current, [entry.id]: valid }))
                          }
                          onShownValidChange={(valid) =>
                            setItemRulesShownValid((current) =>
                              current[entry.id] === valid ? current : { ...current, [entry.id]: valid },
                            )
                          }
                          {...(values ? { sample: { values, stale: sampleStale } } : {})}
                          readOnly={checkReadOnly}
                          {...(highlight?.entryId === entry.id ? { highlightRuleId: highlight.ruleId } : {})}
                          {...(def ? { defaults: def.result.defaults } : {})}
                          idPrefix={`hc-rules-${entry.id}`}
                        />
                      </div>
                    );
                  })}
                </EditorSection>

                {/* 3. Where it runs */}
                <EditorSection
                  anchor={sectionAnchor("where")}
                  title={SECTION_TITLES.where}
                  collapsible
                  expanded={isExpanded("where")}
                  onExpandedChange={setSectionExpanded("where")}
                  issueCount={issueCounts.where}
                  summary={`${rowViews.length === 0 ? "No systems" : assignedNames.join(", ")}${strategy?.capabilities?.execution === "push" ? ", called by the job" : `, every ${formatDuration({ ms: draft.intervalSeconds * 1000 })}`}`}
                >
                  <WhereItRunsSection
                    rows={rowViews}
                    defaults={defaults}
                    onDefaultsChange={(assignmentDefaults) => updateDraft((previous) => ({ ...previous, assignmentDefaults }))}
                    intervalSeconds={draft.intervalSeconds}
                    onIntervalChange={(intervalSeconds) => updateDraft((previous) => ({ ...previous, intervalSeconds }))}
                    onIntervalValidChange={() => {}}
                    showInlineErrors={showAllIssues}
                    environments={environmentList}
                    satellites={locationSatellites}
                    {...(strategy?.unavailableReason ? { localUnavailableReason: strategy.unavailableReason } : {})}
                    push={strategy?.capabilities?.execution === "push"}
                    strategyThresholds={strategy?.defaultStateThresholds}
                    platformNotificationPolicy={platformNotificationPolicy}
                    checkReadOnly={checkReadOnly}
                    canAddSystems
                    highlightPicker={mode === "create" && rowViews.length === 0}
                    readOnlyReason={systemReadOnlyReason}
                    configurationId={configurationId}
                    registerPart={editorParts.registerPart}
                    {...(deepLinkSystemId ? { initialOpenSystemId: deepLinkSystemId } : {})}
                    systemName={systemName}
                    onAdd={({ id, name }) => setStaged((current) => stageAdd({ staged: current, server: serverRows, systemId: id, systemName: name }))}
                    onRowChange={(row) => setStaged((current) => stageRow({ staged: current, server: serverRows, row }))}
                    onRemove={(systemId) => setStaged((current) => stageRemove({ staged: current, server: serverRows, systemId }))}
                  />
                </EditorSection>

                {/* 4. Alerting */}
                <EditorSection
                  anchor={sectionAnchor("alerting")}
                  title={SECTION_TITLES.alerting}
                  collapsible
                  expanded={isExpanded("alerting")}
                  onExpandedChange={setSectionExpanded("alerting")}
                  issueCount={issueCounts.alerting}
                  summary={describeThresholds({ thresholds: defaults.stateThresholds ?? strategy?.defaultStateThresholds, intervalSeconds: draft.intervalSeconds })}
                >
                  <AlertingSection
                    defaults={defaults}
                    onChange={(assignmentDefaults) => updateDraft((previous) => ({ ...previous, assignmentDefaults }))}
                    intervalSeconds={draft.intervalSeconds}
                    strategyThresholds={strategy?.defaultStateThresholds}
                    platformNotificationPolicy={platformNotificationPolicy}
                    readOnly={checkReadOnly}
                  />
                </EditorSection>

                {/* 5. More */}
                <EditorSection
                  anchor={sectionAnchor("more")}
                  title={SECTION_TITLES.more}
                  collapsible
                  expanded={isExpanded("more")}
                  onExpandedChange={setSectionExpanded("more")}
                  issueCount={issueCounts.more}
                  summary={defaults.retentionConfig ? "Kept for a time of its own" : "Kept for the default time"}
                >
                  <RetentionDefault
                    defaults={defaults}
                    onChange={(assignmentDefaults) => updateDraft((previous) => ({ ...previous, assignmentDefaults }))}
                    readOnly={checkReadOnly}
                  />
                  {configPlaneReader && (
                    <div className="space-y-2">
                      <Subheading>Ownership</Subheading>
                      {configurationId ? (
                        <>
                          {/* "Who can manage this": filled by auth-frontend, it
                              lives with the ownership controls, not on the run
                              history page. */}
                          <ExtensionSlot
                            slot={HealthCheckConfigDetailsSlot}
                            context={{ configurationId }}
                          />
                          <Button variant="secondary" onClick={() => setAccessOpen(true)}>
                            <Users aria-hidden />
                            Manage access
                          </Button>
                        </>
                      ) : (
                        <TeamOwnershipPicker
                          value={ownerTeamId}
                          onChange={(teamId) => {
                            setOwnerTeamId(teamId);
                            setOwnerTeamError(null);
                          }}
                          allowGlobal={canManageGlobal}
                          error={ownerTeamError}
                        />
                      )}
                    </div>
                  )}
                  {sectionSlotContext && (
                    <ExtensionSlot key={discardKey} slot={HealthCheckEditorSectionSlot} context={sectionSlotContext} />
                  )}
                </EditorSection>
              </>
            )}

            {typePicked && (
              <EditorSaveBar
                mode={mode}
                summary={summary}
                {...(verdictLine ? { detail: verdictLine } : {})}
                {...(barWarning ? { warning: barWarning.message, warningAnchor: barWarning.anchor } : {})}
                createLabel="Create health check"
                issues={displayIssues}
                dirty={dirty}
                pending={saving}
                // The forms of the check items need the list of item types.
                settling={collectorsLoading}
                results={results}
                {...(footerReadOnly ? { readOnlyReason: footerReadOnly } : {})}
                onSave={() => void save()}
                onDiscard={() => void discard()}
                onJump={jumpTo}
                {...(drawerReserve ? { bottomOffset: drawerReserve, compact: true } : {})}
                {...(docked
                  ? {}
                  : {
                      extra: (
                        <Button
                          variant="secondary"
                          aria-expanded={drawerOpen}
                          onClick={toggleTestDrawer}
                        >
                          <FlaskConical className="h-4 w-4" aria-hidden />
                          {drawerOpen ? "Hide test" : "Test"}
                        </Button>
                      ),
                    })}
              />
            )}
          </div>
          {showDocked && <DockedTestPanel>{testPanel}</DockedTestPanel>}
        </div>
      </div>

      {!docked && typePicked && (
        <TestDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} size={drawerSize}>
          {testPanel}
        </TestDrawer>
      )}

      <Dialog open={addItemOpen} onOpenChange={setAddItemOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Add check item</DialogTitle>
            <DialogDescription>Choose what else to look at.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[65dvh] overflow-y-auto">
            <CollectorPicker
              availableCollectors={availableCollectors}
              configuredCollectors={draft.collectors}
              loading={collectorsLoading}
              strategyId={draft.strategyId ?? ""}
              onAdd={(collectorId) => {
                const def = availableCollectors.find((candidate) => candidate.id === collectorId);
                updateDraft((previous) => ({
                  ...previous,
                  collectors: [
                    ...previous.collectors,
                    {
                      id: crypto.randomUUID(),
                      collectorId,
                      config: {},
                      assertions: def ? structuredClone(def.result.defaults) : [],
                    },
                  ],
                }));
                setAddItemOpen(false);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      {configurationId && (
        <Sheet open={accessOpen} onOpenChange={setAccessOpen}>
          <SheetContent size="lg">
            <SheetHeader>
              <SheetTitle>Who can manage this</SheetTitle>
              <SheetDescription>Changes here apply at once, separately from Save.</SheetDescription>
            </SheetHeader>
            <SheetBody>
              <TeamAccessEditor
                resourceType={healthCheckResourceTypes.configuration}
                resourceId={configurationId}
                embedded
                subject="this health check"
                inheritedFrom={{
                  parentType: catalogResourceTypes.system,
                  parentIds: serverRows.map((row) => row.systemId),
                  kind: "configuration",
                }}
              />
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </PageLayout>
  );
};

export const HealthCheckEditorPage = wrapInSuspense(HealthCheckEditorPageContent);

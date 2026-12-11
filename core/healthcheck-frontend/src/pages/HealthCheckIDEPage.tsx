import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router";
import {
  usePluginClient,
  wrapInSuspense,
  ExtensionSlot,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import { HealthCheckApi } from "../api";
import { HealthCheckConfigIDEPanelSlot } from "../slots";
import {
  healthcheckRoutes,
  healthCheckAccess,
  healthCheckResourceTypes,
  healthCheckTarget,
  type CollectorConfigEntry,
  DEFAULT_STATE_THRESHOLDS,
} from "@checkstack/healthcheck-common";
import { FollowButton } from "@checkstack/notification-frontend";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  PageLayout,
  Button,
  useToast,
  toastSuccess,
  IDELayout,
  useEditorForm,
  useUnsavedChangesGuard,
  createReferenceCompletionProvider,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  type ValidationIssue,
} from "@checkstack/ui";
import { Save, ShieldAlert, Unplug } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { useCollectors } from "../hooks/useCollectors";
import { EditorTree, type TreeNodeId } from "../components/editor/EditorTree";
import { EditorPanel } from "../components/editor/EditorPanel";
import { useProvenanceLock, GitOpsLockBanner } from "@checkstack/gitops-frontend";
import {
  environmentToPreviewFields,
  findSelectedEnvironment,
} from "@checkstack/catalog-frontend";
import {
  buildTemplatePreviewContext,
  buildHealthCheckTemplateProperties,
} from "../components/editor/collector-preview-context.logic";
import { SaveBlockersSummary } from "../components/editor/SaveBlockersSummary";
import {
  MissingAccessNotice,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { resolvePersistedConfigId } from "./configEditing.logic";
import { TestNowButton } from "../components/editor/TestNowSheet";
import { useAssignmentEditor } from "../hooks/useAssignmentEditor";
import { AssignmentTreeSection } from "../components/assignments/AssignmentTreeSection";
import { AssignmentPanels } from "../components/assignments/AssignmentPanels";
import {
  ASSIGNMENT_PICKER_NODE,
  buildAssignmentNodeId,
  parseAssignmentNodeId,
} from "../components/assignments/assignment-node.logic";


// =============================================================================
// TYPES
// =============================================================================

interface EditorFormState {
  name: string;
  intervalSeconds: number;
  strategyConfig: Record<string, unknown>;
  collectors: CollectorConfigEntry[];
}

// =============================================================================
// PAGE COMPONENT
// =============================================================================

const HealthCheckIDEPageContent = () => {
  const { configId } = useParams<{ configId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const healthCheckClient = usePluginClient(HealthCheckApi);

  // The route param is a persisted id or the "new" sentinel. Collapse the
  // sentinel to `undefined` so consumers' `enabled: !!configurationId` guards
  // (and the IDE plugin slots below) don't fire parent-scoped queries with a
  // non-existent id on an unsaved check. See `configEditing.logic.ts`.
  const persistedConfigId = resolvePersistedConfigId(configId);
  const isEditMode = !!persistedConfigId;
  const strategyIdFromUrl = searchParams.get("strategy") ?? undefined;
  const systemIdFromUrl = searchParams.get("systemId") ?? undefined;
  const catalogClient = usePluginClient(CatalogApi);

  // --- GitOps Provenance Lock ---
  const { isLocked, provenance } = useProvenanceLock({
    kind: "Healthcheck",
    entityId: isEditMode ? configId : undefined,
  });

  // --- Access (the editor hosts TWO authorization planes) ---
  //
  // CONFIG plane (`healthcheck.healthcheck` grants / global configuration
  // rule): the check's definition, the strategy/collector catalogs,
  // retention, and Access Control. SYSTEM plane (`catalog.system` manage):
  // everything in the Assignment section - the backend authorizes assignment
  // writes via a `catalog.system` parent gate, per system. A pure system
  // manager reaches this page (route manageCapability declares
  // `parentType: system`) and gets a read-only config side plus writable
  // assignment panels for THEIR systems.
  const accessApi = useApi(accessApiRef);
  const { allowed: canReadGlobal, loading: readGlobalLoading } =
    accessApi.useAccess(healthCheckAccess.configuration.read);
  const { allowed: hasConfigCapability, loading: configCapabilityLoading } =
    accessApi.useCanAccessType({
      accessRule: healthCheckAccess.configuration.manage,
      objectType: healthCheckResourceTypes.configuration,
    });
  const configAccessLoading = readGlobalLoading || configCapabilityLoading;
  /** Any config-plane capability: global read, or a team grant/creator on the type. */
  const configPlaneReader = canReadGlobal || hasConfigCapability;
  /** May the caller WRITE this configuration? (Save gate, edit mode only.) */
  const { canAccess: canAccessConfig } = accessApi.useResourceAccess({
    accessRule: healthCheckAccess.configuration.manage,
    objectType: healthCheckResourceTypes.configuration,
    resourceIds: persistedConfigId ? [persistedConfigId] : [],
  });
  const canManageConfigInstance =
    !isEditMode || (!!persistedConfigId && canAccessConfig(persistedConfigId));

  // --- Data Fetching ---

  // Fetch all strategies (needed for both modes). type-scoped on the
  // healthcheck type, so gated off for callers without config-plane
  // capability (a pure system manager) instead of a guaranteed 403.
  const { data: strategies = [], isSuccess: strategiesLoaded } =
    healthCheckClient.getStrategies.useQuery(
      {},
      { enabled: configPlaneReader },
    );

  // Load the configuration (edit mode) and own the form state. The editor
  // seeds the form ONCE per healthcheck id: the configuration query is
  // invalidated on every realtime `HEALTH_CHECK_RUN_COMPLETED` signal, and a
  // background refetch must never wipe the user's in-progress edits. Its
  // loader never serves a stale cache entry on reopen (`gcTime: 0`).
  const editor = useEditorForm({
    useLoader: (options) =>
      healthCheckClient.getConfiguration.useQuery(
        { id: configId ?? "" },
        { ...options, enabled: isEditMode },
      ),
    key: (config) => config.id,
    toForm: (config): EditorFormState => ({
      name: config.name,
      intervalSeconds: config.intervalSeconds,
      strategyConfig: config.config,
      collectors: config.collectors ?? [],
    }),
    initial: {
      name: "",
      intervalSeconds: 60,
      strategyConfig: {},
      collectors: [],
    },
  });
  const {
    data: existingConfig,
    isLoading: configLoading,
    form: formState,
    setForm: setFormState,
  } = editor;

  // Determine the active strategy ID
  const activeStrategyId = isEditMode
    ? existingConfig?.strategyId
    : strategyIdFromUrl;

  const activeStrategy = useMemo(
    () => strategies.find((s) => s.id === activeStrategyId),
    [strategies, activeStrategyId],
  );

  // Fetch collectors for the active strategy (same type-scoped gate as
  // getStrategies above).
  const {
    collectors: availableCollectors,
    loading: collectorsLoading,
    loaded: collectorsLoaded,
  } = useCollectors(activeStrategyId ?? "", { enabled: configPlaneReader });

  // Systems, for the assignment picker (create mode) AND the "System:" preview
  // picker (both modes). This used to be create-mode only, which is why editing
  // an existing check offered no `{{ system.metadata.* }}` preview or
  // autocomplete at all. `listSystems` returns only systems the caller may read,
  // so the picker can never offer one the backend would refuse.
  const { data: systemsData, isLoading: systemsLoading } =
    catalogClient.listSystems.useQuery({});
  const systems = useMemo(
    () =>
      (systemsData?.systems ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        metadata: s.metadata ?? {},
      })),
    [systemsData],
  );

  // Environments for the collector "Preview as" picker. When the editor was
  // opened from a single system (create-from-system), use that system's
  // environments; otherwise the config may later be assigned to many systems,
  // so a global picker over all environments is acceptable.
  const { data: systemEnvironments = [] } =
    catalogClient.listSystemEnvironments.useQuery(
      { systemId: systemIdFromUrl ?? "" },
      { enabled: !!systemIdFromUrl },
    );
  const { data: allEnvironments = [] } = catalogClient.listEnvironments.useGatedQuery(
    {},
    { enabled: !systemIdFromUrl },
  );
  const previewEnvironments = systemIdFromUrl
    ? systemEnvironments
    : allEnvironments;

  // --- Form State ---

  // `?node=` opens the editor on a tree node (e.g. the Anomalies page's
  // "Edit settings" link lands on `anomaly-template:<configId>`).
  const [selectedNode, setSelectedNode] = useState<TreeNodeId>(
    () => searchParams.get("node") ?? "general",
  );
  const [strategyConfigValid, setStrategyConfigValid] = useState(true);
  const [collectorsValidity, setCollectorsValidity] = useState<
    Record<string, boolean>
  >({});
  // The "create for these systems" selection is part of the unsaved surface
  // too, but lives outside the form value.
  const [systemsTouched, setSystemsTouched] = useState(false);
  const [selectedSystemIds, setSelectedSystemIds] = useState<string[]>(
    systemIdFromUrl ? [systemIdFromUrl] : [],
  );
  // Selected "Preview as" environment id for collector config templating.
  // Pure editor-local UI state (never persisted) — shared across collectors.
  const [previewEnvironmentId, setPreviewEnvironmentId] = useState<
    string | null
  >(null);

  // Selected preview system, same shape as the environment above. Defaults to
  // the system the editor was opened from so create-from-system keeps behaving
  // exactly as it did before the picker existed.
  const [previewSystemId, setPreviewSystemId] = useState<string | null>(
    systemIdFromUrl ?? null,
  );

  // Owning-team selection for create mode only. null = global (no team).
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);

  // --- Assignment section (edit mode) ---

  const parsedAssignmentNode = useMemo(
    () => parseAssignmentNodeId(selectedNode),
    [selectedNode],
  );
  const assignmentEditor = useAssignmentEditor({
    // Empty in create mode - every query inside is gated on a non-empty id.
    configId: persistedConfigId ?? "",
    activeSystemId:
      parsedAssignmentNode && parsedAssignmentNode.kind !== "picker"
        ? parsedAssignmentNode.systemId
        : undefined,
    activePanel:
      parsedAssignmentNode?.kind === "panel"
        ? parsedAssignmentNode.panel
        : undefined,
  });
  // Assignment writes are system-plane: ONE batched verdict over every
  // assigned system, consumed per-node by the tree and panels.
  const { canAccess: canManageSystem } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: assignmentEditor.assignments.map((a) => a.systemId),
  });

  // A caller WITHOUT config-plane capability (a pure system manager) came
  // for the Assignment section - land them there instead of on a read-only
  // General panel. One-shot so their own navigation is never overridden.
  const autoSelectedAssignmentRef = useRef(false);
  useEffect(() => {
    if (autoSelectedAssignmentRef.current) return;
    if (!isEditMode || configAccessLoading || configPlaneReader) return;
    if (!assignmentEditor.assignmentsSettled) return;
    autoSelectedAssignmentRef.current = true;
    const first = assignmentEditor.assignments[0];
    setSelectedNode(
      first
        ? buildAssignmentNodeId({ systemId: first.systemId, panel: "general" })
        : ASSIGNMENT_PICKER_NODE,
    );
  }, [
    isEditMode,
    configAccessLoading,
    configPlaneReader,
    assignmentEditor.assignmentsSettled,
    assignmentEditor.assignments,
  ]);

  // Unsaved-changes guard: native prompt on tab close / refresh plus an in-app
  // navigation block, resolved through the shared confirm.
  useUnsavedChangesGuard({
    dirty: editor.dirty || systemsTouched,
    prompt: {
      title: "Discard unsaved changes?",
      description:
        "You have unsaved changes to this health check. Leaving now will discard them.",
      confirmLabel: "Discard changes",
    },
  });

  // --- Update Handlers ---

  const updateField = useCallback(
    <K extends keyof EditorFormState>(field: K, value: EditorFormState[K]) => {
      setFormState((prev) => ({ ...prev, [field]: value }));
    },
    [setFormState],
  );

  const handleCollectorAdd = useCallback(
    (collectorId: string) => {
      const collector = availableCollectors.find((c) => c.id === collectorId);
      if (!collector) return;

      const newEntry: CollectorConfigEntry = {
        id: crypto.randomUUID(),
        collectorId,
        config: {},
        assertions: [],
      };

      setFormState((prev) => ({
        ...prev,
        collectors: [...prev.collectors, newEntry],
      }));

      // Select the new collector in the tree
      setSelectedNode(`collector:${newEntry.id}`);
    },
    [availableCollectors, setFormState],
  );

  const handleCollectorRemove = useCallback(
    (collectorEntryId: string) => {
      setFormState((prev) => ({
        ...prev,
        collectors: prev.collectors.filter((c) => c.id !== collectorEntryId),
      }));

      // Navigate back to general if removing the selected collector
      if (selectedNode === `collector:${collectorEntryId}`) {
        setSelectedNode("general");
      }
    },
    [selectedNode, setFormState],
  );

  const handleCollectorConfigChange = useCallback(
    (collectorEntryId: string, config: Record<string, unknown>) => {
      setFormState((prev) => ({
        ...prev,
        collectors: prev.collectors.map((c) =>
          c.id === collectorEntryId ? { ...c, config } : c,
        ),
      }));
    },
    [setFormState],
  );

  const handleCollectorAssertionsChange = useCallback(
    (collectorEntryId: string, assertions: CollectorConfigEntry["assertions"]) => {
      setFormState((prev) => ({
        ...prev,
        collectors: prev.collectors.map((c) =>
          c.id === collectorEntryId ? { ...c, assertions } : c,
        ),
      }));
    },
    [setFormState],
  );

  const handleCollectorValidChange = useCallback(
    (collectorEntryId: string, isValid: boolean) => {
      // Bail on no-op reports (same value) so a child effect re-firing with
      // an unchanged verdict can never feed a render loop.
      setCollectorsValidity((prev) =>
        prev[collectorEntryId] === isValid
          ? prev
          : { ...prev, [collectorEntryId]: isValid },
      );
    },
    [],
  );

  // --- Validation ---

  const validationIssues = useMemo<ValidationIssue[]>(() => {
    const issues: ValidationIssue[] = [];

    if (!formState.name.trim()) {
      issues.push({ nodeId: "general", message: "Name is required" });
    }

    if (formState.intervalSeconds < 1) {
      issues.push({
        nodeId: "general",
        message: "Interval must be at least 1 second",
      });
    }

    if (!strategyConfigValid) {
      issues.push({
        nodeId: "general",
        message: "Strategy configuration is invalid",
      });
    }

    // An unregistered plugin's config reads back REDACTED to `{}` (no schema to
    // know its secret fields), so saving would round-trip that empty object
    // over the stored config and wipe it. Block save until the owning plugin is
    // installed. The backend refuses the wipe too (it preserves the stored
    // config), but surfacing it here tells the user WHY they cannot edit.
    // Gate on the query having SUCCEEDED (not merely settled): on a fetch error
    // React Query clears `isLoading` while `data` stays the `[]` default, which
    // would falsely brand an installed plugin "not installed". `isSuccess` also
    // fires for a legitimately empty list, so an edit where every strategy
    // plugin is uninstalled still surfaces the message.
    const strategyUnregistered =
      isEditMode &&
      !!activeStrategyId &&
      strategiesLoaded &&
      !activeStrategy;
    if (strategyUnregistered) {
      issues.push({
        nodeId: "general",
        message: `Strategy plugin "${activeStrategyId}" is not installed - this check cannot be edited until it is available`,
      });
    }
    // Only flag individual collectors when the strategy itself is registered
    // (an unregistered strategy already blocks save and leaves availableCollectors empty).
    // Gate on the collectors query having SUCCEEDED, not merely settled: a
    // transient getCollectors error clears loading while availableCollectors
    // stays [], which would falsely brand every configured collector
    // "not installed" and block save (same hazard the strategy gate avoids).
    if (!strategyUnregistered && activeStrategy && collectorsLoaded) {
      for (const entry of formState.collectors) {
        const known = availableCollectors.some(
          (c) => c.id === entry.collectorId,
        );
        if (!known) {
          issues.push({
            nodeId: `collector:${entry.id}`,
            message: `Collector plugin "${entry.collectorId}" is not installed - this check cannot be edited until it is available`,
          });
        }
      }
    }

    for (const [entryId, isValid] of Object.entries(collectorsValidity)) {
      if (!isValid) {
        const collector = formState.collectors.find((c) => c.id === entryId);
        const collectorDef = availableCollectors.find(
          (c) => c.id === collector?.collectorId,
        );
        issues.push({
          nodeId: `collector:${entryId}`,
          message: `${collectorDef?.displayName ?? "Collector"} config is invalid`,
        });
      }
    }

    return issues;
  }, [
    formState.name,
    formState.intervalSeconds,
    formState.collectors,
    strategyConfigValid,
    collectorsValidity,
    availableCollectors,
    isEditMode,
    activeStrategyId,
    activeStrategy,
    strategiesLoaded,
    collectorsLoaded,
  ]);

  const isValid = validationIssues.length === 0;

  // --- Template preview context ---

  // Build the sample `{ environment, check, system }` context fed to the
  // collector config form so `{{ environment.* }}` and `{{ system.metadata.* }}`
  // preview live. Shape mirrors the backend run-time render context (see
  // `queue-executor.ts`).
  //
  // `undefined` only when NEITHER an environment nor a system is picked, so the
  // preview line stays hidden. Requiring an environment (as this once did) meant
  // picking a system alone previewed nothing, even though `system.metadata.*` is
  // fully resolvable without one.
  const templatePreviewContext = useMemo<
    Record<string, unknown> | undefined
  >(() => {
    const selectedEnv = findSelectedEnvironment({
      environments: previewEnvironments,
      selectedId: previewEnvironmentId,
    });

    const selectedSystem = previewSystemId
      ? systems.find((s) => s.id === previewSystemId)
      : undefined;
    const systemMeta = previewSystemId
      ? {
          id: previewSystemId,
          name: selectedSystem?.name ?? previewSystemId,
          metadata: selectedSystem?.metadata ?? {},
        }
      : undefined;

    if (!selectedEnv && !systemMeta) return;

    return buildTemplatePreviewContext({
      environmentFields: selectedEnv
        ? environmentToPreviewFields(selectedEnv)
        : {},
      check: {
        id: configId ?? "new",
        name: formState.name || "Health check",
        intervalSeconds: formState.intervalSeconds,
      },
      system: systemMeta,
    });
  }, [
    previewEnvironments,
    previewEnvironmentId,
    previewSystemId,
    systems,
    configId,
    formState.name,
    formState.intervalSeconds,
  ]);

  // `{{ … }}` autocomplete provider for the strategy + collector config forms,
  // seeded with the fixed `environment.* / check.* / system.*` namespace. The
  // `environment.*` keys track the currently-selected preview environment so
  // suggestions match what the preview line resolves. Fields opt in via
  // `x-templatable` (DynamicForm is passed `templatableFieldsOnly`).
  const templateCompletionProvider = useMemo(() => {
    const selectedEnv = findSelectedEnvironment({
      environments: previewEnvironments,
      selectedId: previewEnvironmentId,
    });
    // Completions for `system.metadata.<key>` come from whichever system the
    // author picked in the preview picker. Previously this could only ever be
    // the system the editor was opened FROM, so a shared-config flow and every
    // edit-mode session got no system completions at all.
    const selectedSystem = previewSystemId
      ? systems.find((s) => s.id === previewSystemId)
      : undefined;
    return createReferenceCompletionProvider(
      buildHealthCheckTemplateProperties({
        environmentFields: selectedEnv
          ? environmentToPreviewFields(selectedEnv)
          : {},
        systemFields: selectedSystem?.metadata,
      }),
    );
  }, [previewEnvironments, previewEnvironmentId, previewSystemId, systems]);

  // --- Save ---

  const associateMutation = healthCheckClient.associateSystem.useMutation();

  const createMutation = healthCheckClient.createConfiguration.useMutation({
    toast: { fail: "Failed to create" },
    onSuccess: async (created) => {
      editor.markSaved();
      setSystemsTouched(false);

      // Fan-out: assign the new config to each selected system.
      if (selectedSystemIds.length > 0 && created?.id) {
        const results = await Promise.allSettled(
          selectedSystemIds.map((systemId) =>
            associateMutation.mutateAsync({
              systemId,
              body: {
                configurationId: created.id,
                enabled: true,
                stateThresholds: DEFAULT_STATE_THRESHOLDS,
                includeLocal: true,
              },
            }),
          ),
        );
        const failed = results.filter((r) => r.status === "rejected").length;
        if (failed > 0) {
          toast.error(
            `Health check created, but ${failed} of ${selectedSystemIds.length} system assignment${selectedSystemIds.length === 1 ? "" : "s"} failed.`,
          );
        } else {
          toastSuccess(
            toast,
            `Health check created and assigned to ${selectedSystemIds.length} system${selectedSystemIds.length === 1 ? "" : "s"}`,
          );
        }
      } else {
        toastSuccess(toast, "Health check created");
      }

      // Where to land: when systems were assigned, open the new check's
      // editor - its Assignment section now shows (and manages) the result.
      // Otherwise back to the config list. Defer to the next tick so the
      // cleared dirty flag has committed and the unsaved-changes guard
      // doesn't block the post-save navigation.
      const destination =
        selectedSystemIds.length > 0 && created?.id
          ? resolveRoute(healthcheckRoutes.routes.edit, {
              configId: created.id,
            })
          : resolveRoute(healthcheckRoutes.routes.config);
      setTimeout(() => navigate(destination), 0);
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setOwnerTeamError(inline);
        return;
      }
    },
  });

  const updateMutation = healthCheckClient.updateConfiguration.useMutation({
    toast: { ok: "Health check updated", fail: "Failed to update" },
    onSuccess: () => {
      // Clear dirty first, then navigate next tick so the unsaved-changes guard
      // (now a router blocker) doesn't intercept the post-save redirect.
      editor.markSaved();
      setSystemsTouched(false);
      setTimeout(() => navigate(resolveRoute(healthcheckRoutes.routes.config)), 0);
    },
  });

  const handleSave = () => {
    setOwnerTeamError(null);
    if (!isValid || !activeStrategyId) return;

    const payload = {
      name: formState.name,
      strategyId: activeStrategyId,
      config: formState.strategyConfig,
      intervalSeconds: formState.intervalSeconds,
      collectors: formState.collectors,
    };

    if (isEditMode && configId) {
      updateMutation.mutate({ id: configId, body: payload });
    } else {
      createMutation.mutate({
        ...payload,
        teamId: ownerTeamId ?? undefined,
      });
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  // --- Loading States ---

  if (isEditMode && configLoading) {
    return (
      <PageLayout
        title="Edit health check"
        loading
      >
        <div />
      </PageLayout>
    );
  }

  if (isEditMode && !existingConfig && !configLoading) {
    return (
      <PageLayout
        title="Health check not found"
        subtitle="The requested configuration could not be found."
      >
        <div className="text-center py-12 text-muted-foreground">
          <p>This configuration may have been deleted.</p>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title={isEditMode ? `Edit: ${formState.name || "Unnamed"}` : "New health check"}
      subtitle={activeStrategy?.displayName}
      maxWidth="full"
      actions={
        <div className="flex items-center gap-2">
          {persistedConfigId && (
            <FollowButton
              target={healthCheckTarget}
              resourceKey={persistedConfigId}
              label={formState.name || persistedConfigId}
            />
          )}
          {activeStrategyId && configPlaneReader && (
            <TestNowButton
              strategyId={activeStrategyId}
              config={formState.strategyConfig}
              collectors={formState.collectors}
              availableCollectors={availableCollectors}
              {...(persistedConfigId ? { existingConfigurationId: persistedConfigId } : {})}
              {...(previewSystemId ? { systemId: previewSystemId } : {})}
              {...(previewEnvironmentId ? { environmentId: previewEnvironmentId } : {})}
              disabled={!strategyConfigValid}
              onAddRule={({ entryId, rule }) =>
                setFormState((prev) => ({
                  ...prev,
                  collectors: prev.collectors.map((entry) =>
                    entry.id === entryId
                      ? { ...entry, assertions: [...(entry.assertions ?? []), rule] }
                      : entry,
                  ),
                }))
              }
            />
          )}
          <SaveBlockersSummary
            issues={validationIssues}
            onNavigate={(nodeId) => setSelectedNode(nodeId)}
          />
          <Button
            onClick={handleSave}
            disabled={
              !isValid || isSaving || isLocked || !canManageConfigInstance
            }
            title={
              canManageConfigInstance
                ? undefined
                : "The check's configuration is managed by its owning team"
            }
          >
            <Save className="mr-2 h-4 w-4" />
            {isSaving ? "Saving..." : "Save"}
          </Button>
        </div>
      }
    >
      {isLocked && provenance && (
        <div className="mb-4">
          <GitOpsLockBanner provenance={provenance} />
        </div>
      )}
      {/* Persona banner: a system manager without any config-plane capability
          manages assignments here but not the check itself. */}
      {isEditMode && !configAccessLoading && !configPlaneReader && (
        <div className="mb-4">
          <Alert variant="info">
            <AlertIcon>
              <ShieldAlert className="h-4 w-4" />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>
                You manage this check&apos;s system assignments
              </AlertTitle>
              <AlertDescription>
                The check&apos;s configuration (probe, check items, interval)
                is managed by its owning team - it reads as-is here. The
                Assignment section is fully editable for systems you manage.
              </AlertDescription>
            </AlertContent>
          </Alert>
        </div>
      )}
      {/* Read-only state: a reader who may not change THIS check is told why
          and who to ask, instead of finding Save quietly disabled. A check
          follows the systems it is assigned to, and changing it needs a role
          on every one of them (a configuration child). */}
      {isEditMode &&
        persistedConfigId &&
        !configAccessLoading &&
        configPlaneReader &&
        !canManageConfigInstance && (
          <div className="mb-4">
            <MissingAccessNotice
              subject="this health check"
              action="edit"
              resourceType={healthCheckResourceTypes.configuration}
              resourceId={persistedConfigId}
              inheritedFrom={{
                parentType: catalogResourceTypes.system,
                parentIds: assignmentEditor.assignments.map((a) => a.systemId),
                kind: "configuration",
              }}
            />
          </div>
        )}
      {/* Dormant-check banner: a check does not run until it is assigned. */}
      {isEditMode &&
        assignmentEditor.assignmentsSettled &&
        assignmentEditor.assignments.length === 0 && (
          <div className="mb-4">
            <Alert variant="warning">
              <AlertIcon>
                <Unplug className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>This check is not running</AlertTitle>
                <AlertDescription>
                  A health check only runs once it is assigned to a system.{" "}
                  <button
                    type="button"
                    className="underline underline-offset-2 hover:no-underline"
                    onClick={() => setSelectedNode(ASSIGNMENT_PICKER_NODE)}
                  >
                    Assign it to a system
                  </button>{" "}
                  to start it.
                </AlertDescription>
              </AlertContent>
            </Alert>
          </div>
        )}
      <IDELayout
        tree={
          <EditorTree
            collectors={formState.collectors}
            availableCollectors={availableCollectors}
            selectedNode={selectedNode}
            onSelectNode={setSelectedNode}
            onAddCollector={handleCollectorAdd}
            validationIssues={validationIssues}
            strategyId={activeStrategyId ?? ""}
            configId={persistedConfigId}
            showSystemsNode={!isEditMode}
            selectedSystemCount={selectedSystemIds.length}
            showAccessNode={!isEditMode || configPlaneReader}
            assignmentSection={
              isEditMode && persistedConfigId ? (
                <AssignmentTreeSection
                  configId={persistedConfigId}
                  assignments={assignmentEditor.assignments.map((a) => ({
                    systemId: a.systemId,
                    systemName: a.systemName,
                    enabled: a.enabled,
                    satelliteCount: a.satelliteIds?.length ?? 0,
                  }))}
                  selectedNode={selectedNode}
                  onSelectNode={setSelectedNode}
                  canManageSystem={canManageSystem}
                  showRetention={canManageConfigInstance}
                />
              ) : undefined
            }
          />
        }
        panel={
          parsedAssignmentNode && persistedConfigId ? (
            <AssignmentPanels
              configId={persistedConfigId}
              parsedNode={parsedAssignmentNode}
              editor={assignmentEditor}
              onSelectNode={setSelectedNode}
              canManageSystem={canManageSystem}
              intervalSeconds={formState.intervalSeconds}
            />
          ) : (
          <>
            <EditorPanel
              selectedNode={selectedNode}
              formState={formState}
              strategy={activeStrategy}
              availableCollectors={availableCollectors}
              collectorsLoading={collectorsLoading}
              isEditMode={isEditMode}
              configuredSecrets={existingConfig?.configuredSecrets}
              configId={configId}
              onNameChange={(name) => updateField("name", name)}
              onIntervalChange={(interval) =>
                updateField("intervalSeconds", interval)
              }
              onStrategyConfigChange={(config) =>
                updateField("strategyConfig", config)
              }
              onStrategyConfigValidChange={setStrategyConfigValid}
              onCollectorConfigChange={handleCollectorConfigChange}
              onCollectorAssertionsChange={handleCollectorAssertionsChange}
              onCollectorValidChange={handleCollectorValidChange}
              onCollectorRemove={handleCollectorRemove}
              onCollectorAdd={handleCollectorAdd}
              strategyId={activeStrategyId ?? ""}
              showSystemsSection={!isEditMode}
              systems={systems}
              systemsLoading={systemsLoading}
              selectedSystemIds={selectedSystemIds}
              onSystemsChange={(ids) => {
                setSelectedSystemIds(ids);
                setSystemsTouched(true);
              }}
              previewEnvironments={previewEnvironments}
              previewEnvironmentId={previewEnvironmentId}
              onPreviewEnvironmentChange={setPreviewEnvironmentId}
              previewSystems={systems}
              previewSystemId={previewSystemId}
              onPreviewSystemChange={setPreviewSystemId}
              templatePreviewContext={templatePreviewContext}
              templateCompletionProvider={templateCompletionProvider}
              ownerTeamId={ownerTeamId}
              onOwnerTeamIdChange={(id) => {
                setOwnerTeamId(id);
                setOwnerTeamError(null);
              }}
              ownerTeamError={ownerTeamError}
            />
            {persistedConfigId && (
              <ExtensionSlot
                slot={HealthCheckConfigIDEPanelSlot}
                context={{
                  configurationId: persistedConfigId,
                  strategyId: activeStrategyId ?? "",
                  selectedNode,
                  onSelectNode: setSelectedNode,
                  isLocked,
                }}
              />
            )}
          </>
          )
        }
        issues={validationIssues}
        onIssueClick={(nodeId) => setSelectedNode(nodeId as TreeNodeId)}
      />
    </PageLayout>
  );
};

export const HealthCheckIDEPage = wrapInSuspense(HealthCheckIDEPageContent);

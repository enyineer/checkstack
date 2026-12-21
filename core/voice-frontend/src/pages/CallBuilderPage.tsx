import React from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { PhoneCall } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { extractErrorMessage, resolveRoute } from "@checkstack/common";
import {
  FALLBACK_LOCALE,
  ensurePositions,
  SUPPORTED_LOCALES,
  VoiceApi,
  voiceAccess,
  voiceRoutes,
  type FlowGraph,
  type ScriptLine,
  type StoredCallFlow,
} from "@checkstack/voice-common";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import {
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EmptyState,
  FormError,
  Input,
  Label,
  LocaleTabs,
  PageLayout,
  QueryErrorState,
  Toggle,
  useDebouncedValue,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import {
  flowEditorIssues,
  isFlowDraftDirty,
  newFlowDraft,
  type FlowDraft,
} from "../builder.logic";
import { ScriptPreview } from "../components/ScriptPreview";
import { TestCallPanel } from "../components/TestCallPanel";
import { FlowEditor } from "../flow-editor/FlowEditor";
import type { FlowNodeTypes } from "../flow-editor/node-types";
import { useFlowNodeTypesRead } from "../flow-editor/use-flow-node-types";
import {
  VALIDATION_DEBOUNCE_MS,
  useFlowValidation,
} from "../flow-editor/use-flow-validation";

type SectionId = "basics" | "flow" | "ownership" | "preview";
const CREATE_SECTIONS = [
  { id: "basics", title: "Basics" },
  { id: "flow", title: "Call flow" },
  { id: "ownership", title: "Owner" },
  { id: "preview", title: "Preview and test" },
] as const satisfies ReadonlyArray<{ id: SectionId; title: string }>;
const EDIT_SECTIONS = CREATE_SECTIONS.filter(
  (section) => section.id !== "ownership",
);

const home = () => resolveRoute(voiceRoutes.routes.home);

function draftOf({
  flow,
  nodeTypes,
}: {
  flow: StoredCallFlow;
  nodeTypes: FlowNodeTypes;
}): FlowDraft {
  return {
    name: flow.name,
    graph: ensurePositions({ graph: flow.graph, catalog: nodeTypes.catalog }),
    isDefault: flow.isDefault,
    ownerTeamId: flow.scope.kind === "team" ? flow.scope.teamId : null,
  };
}

/**
 * The call builder: ONE page to create (`/settings/voice/builder/new`) and edit
 * (`/settings/voice/builder/:flowId`) a call flow. The flow is a graph of
 * nodes: a canvas with an inspector on a tablet or desktop, an outline with a
 * bottom sheet on a phone. It is validated live (Save is blocked while a node
 * has a problem), previewed as a script, and can be tried with a test call to
 * your own number.
 */
const CallBuilderContent: React.FC = () => {
  const { flowId } = useParams<{ flowId: string }>();
  const client = usePluginClient(VoiceApi);
  // The node types the flow can use: the editor is made from them, so it opens only once they are known.
  const { read: typesRead, nodeTypes } = useFlowNodeTypesRead();
  // Seeds the form once: gcTime 0 so reopening never shows a pre-save copy.
  const flowRead = client.getCallFlow.useGatedQuery(
    { id: flowId ?? "" },
    { enabled: !!flowId, gcTime: 0 },
  );
  const flow = readyData(flowRead);
  useBreadcrumbLabel({
    routeId: voiceRoutes.routes.editFlow.id,
    label: flow?.name,
  });
  const title = flowId ? "Edit call flow" : "New call flow";

  if (typesRead.state === "error") {
    return (
      <PageLayout title={title}>
        <QueryErrorState
          error={typesRead.error}
          resource="the call flow node types"
          onRetry={() => void typesRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (typesRead.state === "denied") {
    return (
      <PageLayout title={title} allowed={false}>
        <div />
      </PageLayout>
    );
  }
  if (!nodeTypes) {
    return (
      <PageLayout title={title} loading>
        <div />
      </PageLayout>
    );
  }

  if (!flowId) return <CallBuilderForm mode="create" nodeTypes={nodeTypes} />;
  if (flowRead.state === "loading") {
    return (
      <PageLayout title="Edit call flow" loading>
        <div />
      </PageLayout>
    );
  }
  if (flowRead.state === "error") {
    return (
      <PageLayout title="Edit call flow">
        <QueryErrorState
          error={flowRead.error}
          resource="the call flow"
          onRetry={() => void flowRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (flowRead.state === "denied") {
    return (
      <PageLayout title="Edit call flow" allowed={false}>
        <div />
      </PageLayout>
    );
  }
  if (!flow) {
    return (
      <PageLayout title="Call flow not found">
        <EmptyState
          icon={<PhoneCall className="size-10" />}
          title="Call flow not found"
          description="It may have been deleted."
        />
      </PageLayout>
    );
  }
  return (
    <CallBuilderForm
      key={flow.id}
      mode="edit"
      flow={flow}
      nodeTypes={nodeTypes}
    />
  );
};

function CallBuilderForm({
  mode,
  flow,
  nodeTypes,
}: {
  mode: "create" | "edit";
  flow?: StoredCallFlow;
  nodeTypes: FlowNodeTypes;
}): React.ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const client = usePluginClient(VoiceApi);
  const accessApi = useApi(accessApiRef);
  const [baseline] = React.useState<FlowDraft>(() =>
    flow
      ? draftOf({ flow, nodeTypes })
      : newFlowDraft({ catalog: nodeTypes.catalog }),
  );
  const [draft, setDraft] = React.useState<FlowDraft>(baseline);
  const [locale, setLocale] = React.useState<string>(FALLBACK_LOCALE);
  const [submitAttempted, setSubmitAttempted] = React.useState(false);
  const [ownerTeamError, setOwnerTeamError] = React.useState<string | null>(
    null,
  );
  const update = (patch: Partial<FlowDraft>) =>
    setDraft((previous) => ({ ...previous, ...patch }));
  const setGraph = (graph: FlowGraph) => update({ graph });

  const { allowed: allowGlobal } = accessApi.useAccess(
    voiceAccess.callFlow.manage,
  );

  const createMutation = client.createCallFlow.useGatedMutation({
    toast: { ok: "Call flow created", fail: "Failed to create the call flow" },
    onSuccess: () => {
      guard.markSaved();
      void navigate(home(), { replace: true });
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
    },
  });
  const updateMutation = client.updateCallFlow.useGatedMutation({
    toast: { ok: "Call flow saved", fail: "Failed to save the call flow" },
    gateInput: { id: flow?.id ?? "" },
    onSuccess: () => {
      guard.markSaved();
      void navigate(home());
    },
  });
  const gate = mode === "create" ? createMutation : updateMutation;

  const validation = useFlowValidation({ graph: draft.graph, nodeTypes });
  const issues = flowEditorIssues({
    issues: validation.errors,
    name: draft.name,
  });
  const sections = mode === "create" ? CREATE_SECTIONS : EDIT_SECTIONS;
  const editor = useEditorSections<SectionId>({
    prefix: "vc",
    sections,
    issues,
  });

  const dirty = isFlowDraftDirty({ draft, baseline });
  const guard = useUnsavedChangesGuard({
    dirty,
    prompt: {
      title: "Discard changes?",
      description:
        "You have unsaved changes. If you leave now, they will be lost.",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
      variant: "warning",
    },
  });
  const saving = createMutation.isPending || updateMutation.isPending;

  const save = () => {
    if (saving) return;
    setSubmitAttempted(true);
    setOwnerTeamError(null);
    const first = issues[0];
    if (first) {
      editor.jumpTo(first.anchor);
      return;
    }
    if (flow) {
      updateMutation.mutate({
        id: flow.id,
        name: draft.name.trim(),
        graph: draft.graph,
        isDefault: draft.isDefault || undefined,
      });
      return;
    }
    createMutation.mutate({
      name: draft.name.trim(),
      graph: draft.graph,
      isDefault: draft.isDefault || undefined,
      teamId: draft.ownerTeamId ?? undefined,
    });
  };
  useSaveShortcut({ onSave: save, enabled: gate.allowed });

  const discard = () => {
    setDraft(baseline);
    setSubmitAttempted(false);
    setOwnerTeamError(null);
  };
  const cancel = async () => {
    if (!(await guard.confirmDiscard())) return;
    guard.markSaved();
    if (location.key !== "default") {
      void navigate(-1);
      return;
    }
    void navigate(home());
  };

  // The preview is rendered by the backend (it compiles every node with its node type), once the edit rests.
  const settledGraph = useDebouncedValue(draft.graph, VALIDATION_DEBOUNCE_MS);
  const previewRead = client.previewFlow.useGatedQuery(
    { graph: settledGraph, locale },
    { gcTime: 0 },
  );
  const [script, setScript] = React.useState<ScriptLine[]>([]);
  const previewLines = readyData(previewRead)?.lines;
  if (previewLines !== undefined && previewLines !== script)
    setScript(previewLines);
  const saveFailure = createMutation.error ?? updateMutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? extractErrorMessage(saveFailure, "Could not save.")
      : undefined;
  const nameError =
    submitAttempted && draft.name.trim() === ""
      ? "Give the flow a name"
      : undefined;

  return (
    <PageLayout
      title={mode === "create" ? "New call flow" : "Edit call flow"}
      subtitle={
        mode === "create"
          ? "What a call says and what each key does."
          : flow?.name
      }
      maxWidth="full"
      allowed={gate.allowed}
      loading={gate.accessLoading}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("basics")}
          description="A name people recognize, and whether this is the flow used when nothing more specific applies."
          summary={draft.name.trim() || "No name yet"}
        >
          <div className="grid gap-2">
            <Label htmlFor="vc-name" required>
              Name
            </Label>
            <Input
              id="vc-name"
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              placeholder="Platform team alert call"
              autoFocus={mode === "create"}
              aria-invalid={nameError ? true : undefined}
            />
            <FormError>{nameError}</FormError>
          </div>
          <div className="flex items-start gap-3">
            <Toggle
              id="vc-default"
              checked={draft.isDefault}
              disabled={baseline.isDefault}
              onCheckedChange={(isDefault) => update({ isDefault })}
            />
            <div>
              <Label htmlFor="vc-default">Default flow</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                {baseline.isDefault
                  ? "This is the default of its scope. Make another flow the default to change it."
                  : "Used for calls of this scope (the team, or everyone) that do not name a flow. A team default wins over the global default."}
              </p>
            </div>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("flow")}
          description="What the call says, and where each key, answer or silence leads. Connect every output; the call can loop back to a question a few times."
          summary={`${draft.graph.nodes.length} step${draft.graph.nodes.length === 1 ? "" : "s"}${validation.valid ? "" : `, ${validation.errors.length} to fix`}`}
          actions={
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Language</span>
              <LocaleTabs
                locales={SUPPORTED_LOCALES.map((l) => ({
                  code: l.code,
                  label: l.label,
                }))}
                active={locale}
                onChange={setLocale}
              />
            </div>
          }
        >
          <FlowEditor
            graph={draft.graph}
            onChange={setGraph}
            locale={locale}
            issues={validation.errors}
            nodeTypes={nodeTypes}
          />
        </EditorSection>

        {mode === "create" && (
          <EditorSection
            {...editor.sectionProps("ownership")}
            description="A flow owned by a team is managed by that team. Choose No team (access by role) to use it for everyone."
            summary={draft.ownerTeamId ? "Owned by a team" : "Global"}
          >
            <TeamOwnershipPicker
              value={draft.ownerTeamId}
              onChange={(ownerTeamId) => {
                update({ ownerTeamId });
                setOwnerTeamError(null);
              }}
              allowGlobal={allowGlobal}
              label="Owning team"
              error={ownerTeamError}
            />
          </EditorSection>
        )}

        <EditorSection
          {...editor.sectionProps("preview")}
          description="The whole call as a script, with sample values, and a test call to your own number."
          summary={`${script.length} line${script.length === 1 ? "" : "s"}`}
        >
          <ScriptPreview lines={script} />
          <TestCallPanel
            graph={draft.graph}
            blocked={
              validation.valid
                ? undefined
                : "Fix the problems in the call flow first."
            }
          />
        </EditorSection>

        <FormError>{saveError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Create call flow"
          saveLabel="Save changes"
          summary={[
            `${draft.graph.nodes.length} step${draft.graph.nodes.length === 1 ? "" : "s"}${draft.isDefault ? ", the default flow" : ""}`,
          ]}
          issues={issues}
          dirty={dirty}
          saving={saving}
          onSave={save}
          onDiscard={discard}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
}

export const CallBuilderPage = wrapInSuspense(CallBuilderContent);

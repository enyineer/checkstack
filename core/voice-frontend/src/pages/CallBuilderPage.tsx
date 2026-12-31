import React from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  isObjectMissing,
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  CHANGES_SAVED,
  countLabel,
  doneText,
  editorTitle,
  requiredMessage,
  resolveSettingsPath,
  userFacingErrorText,
  owningTeamSummary,
} from "@checkstack/common";
import {
  ensurePositions,
  FLOW_LANGUAGES,
  FLOW_LANGUAGE_LABELS,
  FlowLanguageSchema,
  VoiceApi,
  voiceAccess,
  voiceRoutes,
  voiceSettingsPage,
  type FlowGraph,
  type ScriptLine,
  type StoredCallFlow,
} from "@checkstack/voice-common";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import {
  NotFound,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormError,
  FormRow,
  Input,
  Label,
  PageLayout,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
  useDebouncedValue,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import {
  flowEditorIssues,
  FLOW_STARTS,
  isFlowDraftDirty,
  isUntouchedStart,
  newFlowDraft,
  withLanguage,
  type FlowDraft,
  type FlowStart,
} from "../builder.logic";
import { FlowLanguageNotice } from "../components/FlowLanguageNotice";
import { ScriptPreview } from "../components/ScriptPreview";
import { TestCallPanel } from "../components/TestCallPanel";
import {
  TryConversation,
  type CallSample,
} from "../components/TryConversation";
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

/** The list of call flows: where the builder is opened from and goes back to. */
const flowsList = () =>
  resolveSettingsPath({ page: voiceSettingsPage, section: "flows" });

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
    language: flow.language,
  };
}

/**
 * The call builder: ONE page to create (`/settings/voice/builder/new`) and edit
 * (`/settings/voice/builder/:flowId`) a call flow. The flow is a graph of
 * steps: a canvas with an inspector on a tablet or desktop, an outline with a
 * bottom sheet on a phone. It is validated live (Save is blocked while a step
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
    { enabled: !!flowId, gcTime: 0, keepOnError: true },
  );
  const flow = readyData(flowRead);
  useBreadcrumbLabel({
    routeId: voiceRoutes.routes.editFlow.id,
    label: flow?.name,
  });
  const title = editorTitle({ kind: "call flow", mode: flowId ? "edit" : "create", name: flow?.name });

  if (typesRead.state === "error") {
    return (
      <PageLayout maxWidth="full" title={title}>
        <QueryErrorState
          error={typesRead.error}
          resource="the steps a call can have"
          onRetry={() => void typesRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (typesRead.state === "denied") {
    return (
      <PageLayout maxWidth="full" title={title} allowed={false} loading={false}>
        <div />
      </PageLayout>
    );
  }
  if (!nodeTypes) {
    return (
      <PageLayout maxWidth="full" title={title} loading>
        <div />
      </PageLayout>
    );
  }

  if (!flowId) return <CallBuilderForm mode="create" nodeTypes={nodeTypes} />;
  const notFound = (
    <NotFound
      subject="call flow"
      backTo={{ label: "call flows", to: flowsList() }}
    />
  );
  if (isObjectMissing(flowRead)) return notFound;
  if (flowRead.state === "loading") {
    return (
      <PageLayout maxWidth="full" title={title} loading>
        <div />
      </PageLayout>
    );
  }
  if (flowRead.state === "error") {
    return (
      <PageLayout maxWidth="full" title={title}>
        <QueryErrorState
          error={flowRead.error}
          resource="the call flow"
          onRetry={() => void flowRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (!flow) {
    return notFound;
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
  const [start, setStart] = React.useState<FlowStart | undefined>(
    mode === "create" ? "alert-en" : undefined,
  );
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
    toast: { ok: doneText({ thing: "Call flow", done: "created" }), fail: "Could not create the call flow" },
    onSuccess: () => {
      guard.markSaved();
      void navigate(flowsList(), { replace: true });
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
    },
  });
  const updateMutation = client.updateCallFlow.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the call flow" },
    gateInput: { id: flow?.id ?? "" },
    onSuccess: () => {
      guard.markSaved();
      void navigate(flowsList());
    },
  });
  const gate = mode === "create" ? createMutation : updateMutation;

  const locale = draft.language;
  const startEdited =
    start !== undefined &&
    !isUntouchedStart({ draft, start, catalog: nodeTypes.catalog });
  const chooseStart = (value: string) => {
    const chosen = FLOW_STARTS.find((candidate) => candidate.value === value);
    if (!chosen) return;
    const fresh = newFlowDraft({
      catalog: nodeTypes.catalog,
      start: chosen.value,
      language: draft.language,
    });
    setStart(chosen.value);
    update({ graph: fresh.graph, language: fresh.language });
  };
  const chooseLanguage = (value: string) => {
    const next = withLanguage({
      draft,
      language: FlowLanguageSchema.parse(value),
      start,
      catalog: nodeTypes.catalog,
    });
    setStart(next.start);
    setDraft(next.draft);
  };

  const validation = useFlowValidation({
    graph: draft.graph,
    nodeTypes,
    language: draft.language,
  });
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
  const guard = useUnsavedChangesGuard({ dirty });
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
        language: draft.language,
        isDefault: draft.isDefault || undefined,
      });
      return;
    }
    createMutation.mutate({
      name: draft.name.trim(),
      graph: draft.graph,
      language: draft.language,
      isDefault: draft.isDefault || undefined,
      teamId: draft.ownerTeamId ?? undefined,
    });
  };
  useSaveShortcut({ onSave: save, pending: saving, enabled: gate.allowed });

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
    void navigate(flowsList());
  };

  // The preview is rendered by the backend (it compiles every node with its node type), once the edit rests.
  const settledGraph = useDebouncedValue(draft.graph, VALIDATION_DEBOUNCE_MS);
  const previewRead = client.previewFlow.useGatedQuery(
    { graph: settledGraph, locale },
    { gcTime: 0 },
  );
  const [script, setScript] = React.useState<ScriptLine[]>([]);
  // The real problem chosen in the try-out; the test call talks about it too.
  const [sample, setSample] = React.useState<CallSample>();
  const previewLines = readyData(previewRead)?.lines;
  if (previewLines !== undefined && previewLines !== script)
    setScript(previewLines);
  const saveFailure = createMutation.error ?? updateMutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? userFacingErrorText({
          error: saveFailure,
          fallback: "Could not save the call flow.",
        })
      : undefined;
  const nameError =
    submitAttempted && draft.name.trim() === ""
      ? requiredMessage({ field: "name" })
      : undefined;

  return (
    <PageLayout
      title={editorTitle({ kind: "call flow", mode, name: flow?.name })}
      subtitle="What people hear when Checkstack calls, and what happens when they press a key."
      maxWidth="full"
      allowed={gate.allowed}
      loading={gate.accessLoading}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("basics")}
          description="A name people recognize, and whether calls use this flow by default."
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
          {mode === "create" && (
            <FormRow
              label="Start with"
              labelId="vc-start-label"
              hint={
                startEdited
                  ? "Discard your changes to choose another start."
                  : undefined
              }
            >
              <Select
                value={start ?? "blank"}
                onValueChange={chooseStart}
                disabled={startEdited}
              >
                <SelectTrigger aria-labelledby="vc-start-label">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FLOW_STARTS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormRow>
          )}
          <FormRow
            label="Language"
            labelId="vc-language-label"
            hint="Calls of this flow speak and listen in this language. Every text of the flow is written in it."
          >
            <Select value={draft.language} onValueChange={chooseLanguage}>
              <SelectTrigger aria-labelledby="vc-language-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FLOW_LANGUAGES.map((code) => (
                  <SelectItem key={code} value={code}>
                    {FLOW_LANGUAGE_LABELS[code]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
          <FlowLanguageNotice language={draft.language} graph={draft.graph} />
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
                  ? "This is the default flow. To change that, make another flow the default."
                  : "Calls use the default flow when an escalation policy does not pick another one."}
              </p>
            </div>
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("flow")}
          description="What people hear, step by step. Every answer needs a next step: a key, a spoken answer, and no answer at all."
          summary={`${countLabel({ count: draft.graph.nodes.length, singular: "step" })}${validation.valid ? "" : `, ${validation.errors.length} to fix`}`}
        >
          <FlowEditor
            graph={draft.graph}
            onChange={setGraph}
            locale={locale}
            issues={validation.errors}
            nodeTypes={nodeTypes}
            submitAttempted={submitAttempted}
          />
        </EditorSection>

        {mode === "create" && (
          <EditorSection
            {...editor.sectionProps("ownership")}
            description="The owning team can change this flow, and calls to that team use its default flow first. With no owning team, the flow is for everyone."
            summary={owningTeamSummary({ teamId: draft.ownerTeamId, required: !allowGlobal })}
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
          summary={countLabel({ count: script.length, singular: "line" })}
        >
          <ScriptPreview lines={script} />
          <TryConversation
            onSample={setSample}
            graph={draft.graph}
            language={draft.language}
            blocked={
              validation.valid
                ? undefined
                : "Fix the problems in the call flow first."
            }
          />
          <TestCallPanel
            sample={sample}
            graph={draft.graph}
            language={draft.language}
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
          summary={[
            `${countLabel({ count: draft.graph.nodes.length, singular: "step" })}${draft.isDefault ? ", the default flow" : ""}`,
          ]}
          issues={issues}
          dirty={dirty}
          pending={saving}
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

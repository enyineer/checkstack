import { resolveRoute, doneText, CHANGES_SAVED, editorTitle, owningTeamSummary } from "@checkstack/common";
import { useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  isObjectMissing,
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  NotFound,
  DurationInput,
  DynamicIcon,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EmptyState,
  FormRow,
  Input,
  PageLayout,
  QueryErrorState,
  FormError,
  Textarea,
  isDeepEqual,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type DynamicFormProps,
} from "@checkstack/ui";
import { type LucideIconName } from "@checkstack/common";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { Cable } from "lucide-react";
import {
  MAX_SOURCE_DESCRIPTION_CHARS,
  MAX_SOURCE_NAME_CHARS,
  TelemetryApi,
  telemetryAccess,
  telemetryRoutes,
  type SourceTypeDescriptor,
  type TelemetrySource,
} from "@checkstack/telemetry-common";
import {
  buildCreatePayload,
  buildUpdatePayload,
  deriveInitialInterval,
  isPullType,
  isPushType,
  validateSourceEditor,
  type SourceEditorValues,
} from "../lib/source-form.logic";
import {
  bindingsToArray,
  initialBindingSelection,
} from "../lib/binding-editor.logic";
import {
  ingestModeText,
  parseSourceEditorPrefill,
  ingestModeLabels,
  scheduleSummary,
  SOURCE_EDITOR_PREFIX,
  SOURCE_FIELD_IDS,
  sourceEditorExitPath,
  sourceEditorIssues,
  sourceEditorSections,
  sourceSaveSummary,
  type SourceEditorPrefill,
  type SourceEditorSectionId,
} from "../lib/source-editor.logic";
import { BindingEditor } from "../components/BindingEditor";
import { SourceConnectionFields } from "../components/SourceConnectionFields";
import { SourceTypeCatalog } from "../components/SourceTypeCatalog";
import { SourceSecretDialog, type SourceSecret } from "../components/SourceSecretDialog";
import { StreamsSummary } from "../components/StreamsSummary";

/** Every section starts expanded, including those a type pick adds later. */
const ALL_SECTIONS: SourceEditorSectionId[] = [
  "type",
  "basics",
  "connection",
  "streams",
  "schedule",
  "ownership",
];

function emptyValues(): SourceEditorValues {
  return {
    name: "",
    description: "",
    config: {},
    intervalSeconds: null,
    satelliteId: null,
    bindings: {},
  };
}

function valuesFromSource({
  descriptor,
  source,
}: {
  descriptor: SourceTypeDescriptor;
  source: TelemetrySource;
}): SourceEditorValues {
  return {
    name: source.name,
    description: source.description ?? "",
    // Secret fields read back omitted; DynamicForm's keep-existing semantics
    // (fed `storedSecretFields`) treat a blank secret input as "keep".
    config: { ...source.config },
    intervalSeconds: deriveInitialInterval({ descriptor, source }),
    satelliteId: source.satelliteId,
    bindings: initialBindingSelection({ descriptor, source }),
  };
}

/** Quick picks of an interval that respect the type's minimum. */
function intervalPresets(minSeconds: number): string[] {
  const candidates: Array<[number, string]> = [
    [30, "30s"],
    [60, "1m"],
    [300, "5m"],
    [900, "15m"],
    [3600, "1h"],
  ];
  return candidates.filter(([seconds]) => seconds >= minSeconds).map(([, literal]) => literal);
}

/** Single-signal type preset to the embedding stream: the stream needs no input. */
function isPresetFastPath({
  descriptor,
  values,
}: {
  descriptor: SourceTypeDescriptor;
  values: SourceEditorValues;
}): boolean {
  return (
    descriptor.signals.length === 1 &&
    bindingsToArray({ descriptor, selection: values.bindings }).length === 1
  );
}

/**
 * Settings > Telemetry > New source (`/settings/telemetry/source/new`). The
 * query string can preset a stream binding (`?signal=&stream=`, set by a
 * stream's Sources section, which also narrows the catalog to that signal), a
 * type (`?type=`) and where to go afterwards (`?returnTo=`).
 */
export function SourceCreatePage() {
  const client = usePluginClient(TelemetryApi);
  const [search] = useSearchParams();
  const prefill = useMemo(() => parseSourceEditorPrefill(search), [search]);
  const typesRead = client.listSourceTypes.useGatedQuery(
    prefill.signal ? { signal: prefill.signal } : {},
    { keepOnError: true },
  );

  if (typesRead.state === "error") {
    return (
      <PageLayout maxWidth="full" title={editorTitle({ kind: "source", mode: "create" })}>
        <QueryErrorState
          error={typesRead.error}
          resource="source types"
          onRetry={() => void typesRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (typesRead.state === "denied") {
    return <PageLayout maxWidth="full" title={editorTitle({ kind: "source", mode: "create" })} loading={false} allowed={false}>{null}</PageLayout>;
  }
  const types = readyData(typesRead)?.sourceTypes;
  if (!types) {
    return <PageLayout maxWidth="full" title={editorTitle({ kind: "source", mode: "create" })} loading>{null}</PageLayout>;
  }
  if (types.length === 0) {
    return (
      <PageLayout maxWidth="full" title={editorTitle({ kind: "source", mode: "create" })}>
        <EmptyState
          icon={<Cable className="h-8 w-8" />}
          title="No source types installed"
          description="Install a plugin that brings a type of source, then come back."
        />
      </PageLayout>
    );
  }
  return <SourceEditor mode="create" sourceTypes={types} prefill={prefill} />;
}

/**
 * Settings > Telemetry > a source (`/settings/telemetry/source/:sourceId`).
 * The draft is seeded once from `getSource` (`gcTime: 0`, so a reopened editor
 * never starts from a cached pre-save copy); a background refetch does not
 * overwrite in-progress edits.
 */
export function SourceEditPage() {
  const client = usePluginClient(TelemetryApi);
  const { sourceId = "" } = useParams<{ sourceId: string }>();
  const [search] = useSearchParams();
  const prefill = useMemo(() => parseSourceEditorPrefill(search), [search]);
  const sourceRead = client.getSource.useGatedQuery({ id: sourceId }, { gcTime: 0, keepOnError: true });
  const typesRead = client.listSourceTypes.useGatedQuery({}, { keepOnError: true });

  if (isObjectMissing(sourceRead)) {
    return (
      <NotFound
        subject="source"
        backTo={{ label: "telemetry sources", to: resolveRoute(telemetryRoutes.routes.sources) }}
      />
    );
  }
  const failed =
    sourceRead.state === "error" ? sourceRead : typesRead.state === "error" ? typesRead : undefined;
  if (failed && failed.state === "error") {
    return (
      <PageLayout maxWidth="full" title={editorTitle({ kind: "source", mode: "edit" })}>
        <QueryErrorState
          error={failed.error}
          resource="source"
          onRetry={() => {
            void sourceRead.refetch();
            void typesRead.refetch();
          }}
        />
      </PageLayout>
    );
  }
  if (typesRead.state === "denied") {
    return <PageLayout maxWidth="full" title={editorTitle({ kind: "source", mode: "edit" })} loading={false} allowed={false}>{null}</PageLayout>;
  }
  const source = readyData(sourceRead);
  const types = readyData(typesRead)?.sourceTypes;
  if (!source || !types) {
    return <PageLayout maxWidth="full" title={editorTitle({ kind: "source", mode: "edit" })} loading>{null}</PageLayout>;
  }
  const descriptor = types.find((type) => type.id === source.sourceTypeId);
  if (!descriptor) {
    return (
      <PageLayout maxWidth="full" title={source.name}>
        <EmptyState
          icon={<Cable className="h-8 w-8" />}
          title="The plugin of this source is not installed"
          description="You cannot edit this source without it. Install the plugin again, or delete the source."
        />
      </PageLayout>
    );
  }
  return (
    <SourceEditor
      key={source.id}
      mode="edit"
      sourceTypes={types}
      source={source}
      initialDescriptor={descriptor}
      prefill={prefill}
    />
  );
}

interface SourceEditorProps {
  mode: "create" | "edit";
  sourceTypes: SourceTypeDescriptor[];
  /** Edit: the stored source (its type is fixed). */
  source?: TelemetrySource;
  initialDescriptor?: SourceTypeDescriptor;
  prefill: SourceEditorPrefill;
}

/**
 * The one-page source editor: type, name, connection, streams, schedule and
 * ownership as sections, one Save in the sticky bar. Webhook and push sources
 * show their secret in a dialog right after they are created.
 */
function SourceEditor({ mode, sourceTypes, source, initialDescriptor, prefill }: SourceEditorProps) {
  const client = usePluginClient(TelemetryApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const exitPath = sourceEditorExitPath({ returnTo: prefill.returnTo });

  const preselected =
    initialDescriptor ??
    (prefill.typeId ? sourceTypes.find((type) => type.id === prefill.typeId) : undefined) ??
    null;
  const [descriptor, setDescriptor] = useState<SourceTypeDescriptor | null>(preselected);
  // Seeded once per mount (the edit page keys the editor by source id).
  const [seed, setSeed] = useState<SourceEditorValues>(() => {
    if (source && initialDescriptor) return valuesFromSource({ descriptor: initialDescriptor, source });
    if (!preselected) return emptyValues();
    return {
      ...emptyValues(),
      intervalSeconds: deriveInitialInterval({ descriptor: preselected }),
      bindings: initialBindingSelection({
        descriptor: preselected,
        presetSignal: prefill.signal ?? null,
        presetStreamId: prefill.streamId ?? null,
      }),
    };
  });
  const [values, setValues] = useState<SourceEditorValues>(seed);
  const [configValid, setConfigValid] = useState(true);
  const [showErrors, setShowErrors] = useState(false);
  const [ownerTeamId, setOwnerTeamId] = useState<string | null>(null);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const [secret, setSecret] = useState<SourceSecret>();

  // A caller who holds the global manage rule may create an un-owned source;
  // otherwise the picker requires one of their teams.
  const { allowed: allowGlobal } = accessApi.useAccess(telemetryAccess.manage);

  const sections = useMemo(
    () => sourceEditorSections({ mode, descriptor }),
    [mode, descriptor],
  );
  const issues = useMemo(
    () =>
      sourceEditorIssues({
        descriptor,
        values,
        configValid,
        ownerRequired: mode === "create" && !allowGlobal,
        ownerTeamId,
      }),
    [descriptor, values, configValid, mode, allowGlobal, ownerTeamId],
  );
  const editor = useEditorSections<SourceEditorSectionId>({
    prefix: SOURCE_EDITOR_PREFIX,
    sections,
    // A new form has nothing wrong yet: marks show after the first try to save.
    issues: showErrors ? issues : [],
    initialExpanded:
      preselected && mode === "create"
        ? ALL_SECTIONS.filter(
            (id) =>
              id !== "type" &&
              !(id === "streams" && isPresetFastPath({ descriptor: preselected, values: seed })),
          )
        : ALL_SECTIONS,
  });
  const fieldErrors =
    showErrors && descriptor ? validateSourceEditor({ descriptor, values, configValid }) : {};

  const dirty = mode === "create" ? descriptor !== null || values.name.trim() !== "" : !isDeepEqual(values, seed);
  const guard = useUnsavedChangesGuard({ dirty: dirty && secret === undefined });

  const leave = () => {
    guard.markSaved();
    void navigate(exitPath);
  };

  const createMutation = client.createSource.useGatedMutation({
    toast: {
      // A new secret or token opens its own dialog: no toast on top of it.
      ok: (created) =>
        created.webhook || created.push ? undefined : doneText({ thing: created.name, done: "created" }),
      fail: "Could not create the source",
    },
    onSuccess: (created) => {
      guard.markSaved();
      if (created.webhook) {
        setSecret({ kind: "webhook", info: created.webhook });
        return;
      }
      if (created.push) {
        setSecret({ kind: "push", info: created.push });
        return;
      }
      void navigate(exitPath);
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setOwnerTeamError(inline);
        editor.jumpTo(editor.anchorOf("ownership"));
      }
    },
  });
  const updateMutation = client.updateSource.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not update the source" },
    gateInput: { id: source?.id ?? "" },
    onSuccess: () => leave(),
  });
  const gate = mode === "create" ? createMutation : updateMutation;
  const saving = createMutation.isPending || updateMutation.isPending;

  /** Defaults the stored config lacks: they count neither as an edit nor as a change. */
  const fillConfig: DynamicFormProps["onDefaultsFilled"] = (fill) => {
    const filled = (previous: SourceEditorValues) => ({ ...previous, config: fill(previous.config) });
    setValues(filled);
    setSeed(filled);
  };
  const patchValues = (patch: Partial<SourceEditorValues>) =>
    setValues((previous) => ({ ...previous, ...patch }));

  const selectType = (next: SourceTypeDescriptor) => {
    if (next.id === descriptor?.id) return;
    // The name and description carry over; everything type-specific resets.
    const bindings = initialBindingSelection({
      descriptor: next,
      presetSignal: prefill.signal ?? null,
      presetStreamId: prefill.streamId ?? null,
    });
    const nextValues: SourceEditorValues = {
      ...values,
      config: {},
      intervalSeconds: deriveInitialInterval({ descriptor: next }),
      satelliteId: null,
      bindings,
    };
    setDescriptor(next);
    setValues(nextValues);
    setConfigValid(true);
    editor.setExpanded("type", false);
    editor.setExpanded("streams", !isPresetFastPath({ descriptor: next, values: nextValues }));
  };

  const save = () => {
    setShowErrors(true);
    const first = issues[0];
    if (first) {
      editor.jumpTo(first.anchor);
      return;
    }
    if (!descriptor) return;
    if (mode === "create") {
      setOwnerTeamError(null);
      createMutation.mutate(buildCreatePayload({ descriptor, values, teamId: ownerTeamId }));
    } else if (source) {
      updateMutation.mutate({
        id: source.id,
        body: buildUpdatePayload({ descriptor, values, source }),
      });
    }
  };
  useSaveShortcut({ onSave: save, pending: saving, enabled: secret === undefined });

  const cancel = async () => {
    if (await guard.confirmDiscard()) leave();
  };

  useBreadcrumbLabel({
    routeId: telemetryRoutes.routes.sourceEdit.id,
    label: mode === "edit" ? source?.name : undefined,
  });

  const title =
    editorTitle({ kind: "source", mode, name: source?.name });
  const subtitle =
    mode === "edit" && descriptor
      ? `${descriptor.displayName}. ${ingestModeText(descriptor)}`
      : "A source brings logs, metrics or traces from another tool into your streams.";
  const pull = descriptor ? isPullType(descriptor) : false;

  return (
    <PageLayout
      title={title}
      subtitle={subtitle}
      maxWidth="full"
      loading={gate.accessLoading}
      loadingKind="form"
      allowed={gate.allowed}
    >
      <EditorBody index={editor.indexProps}>
        {mode === "create" && (
          <EditorSection
            {...editor.sectionProps("type")}
            description="Where the data comes from. You cannot change this later."
            summary={descriptor ? descriptor.displayName : "Not chosen"}
          >
            <SourceTypeCatalog
              sourceTypes={sourceTypes}
              selectedId={descriptor?.id ?? null}
              onSelect={selectType}
              disabled={saving}
            />
          </EditorSection>
        )}

        <EditorSection
          {...editor.sectionProps("basics")}
          description="The name shows in lists and alerts."
          summary={values.name.trim() || "Unnamed"}
        >
          <div className="space-y-4">
            <FormRow label="Name" htmlFor={SOURCE_FIELD_IDS.name} required error={fieldErrors.name}>
              <Input
                id={SOURCE_FIELD_IDS.name}
                value={values.name}
                onChange={(event) => patchValues({ name: event.target.value })}
                placeholder="prod-us-east"
                maxLength={MAX_SOURCE_NAME_CHARS}
                disabled={saving}
                invalid={fieldErrors.name !== undefined}
              />
            </FormRow>
            <FormRow label="Description" htmlFor="source-description" optional>
              <Textarea
                id="source-description"
                value={values.description}
                onChange={(event) => patchValues({ description: event.target.value })}
                placeholder="What it brings and where it comes from"
                rows={2}
                maxLength={MAX_SOURCE_DESCRIPTION_CHARS}
                disabled={saving}
              />
            </FormRow>
          </div>
        </EditorSection>

        {descriptor && (
          <EditorSection
            {...editor.sectionProps("connection")}
            description={connectionDescription({ descriptor, mode })}
            summary={
              <span className="inline-flex items-center gap-2">
                <DynamicIcon name={(descriptor.icon as LucideIconName | undefined) ?? undefined} className="size-4" />
                {descriptor.displayName}
                {": "}
                {ingestModeLabels(descriptor).join(", ")}
              </span>
            }
          >
            <SourceConnectionFields
              descriptor={descriptor}
              values={values}
              onChange={patchValues}
              onConfigDefaultsFilled={fillConfig}
              keepExistingSecretFields={source?.storedSecretFields}
              sourceId={source?.id}
              disabled={saving}
              configError={fieldErrors.config}
              onConfigValidChange={setConfigValid}
            />
          </EditorSection>
        )}

        {descriptor && (
          <EditorSection
            {...editor.sectionProps("streams")}
            description="A stream keeps the data of this source. Pick one for each kind of data you want to keep."
            summary={
              <StreamsSummary
                descriptor={descriptor}
                selection={values.bindings}
                streamNames={source?.bindingStreamNames}
              />
            }
          >
            <div className="space-y-1.5">
              <BindingEditor
                descriptor={descriptor}
                selection={values.bindings}
                onChange={(bindings) => patchValues({ bindings })}
                bindingStreamNames={source?.bindingStreamNames}
                disabled={saving}
              />
              {fieldErrors.bindings && (
                <FormError className="text-xs">{fieldErrors.bindings}</FormError>
              )}
            </div>
          </EditorSection>
        )}

        {descriptor && pull && descriptor.pull && (
          <EditorSection
            {...editor.sectionProps("schedule")}
            description={"How often Checkstack fetches new data."}
            summary={scheduleSummary({ descriptor, intervalSeconds: values.intervalSeconds })}
          >
            <FormRow
              label="Fetch every"
              htmlFor={SOURCE_FIELD_IDS.interval}
              hint={`${descriptor.pull.minIntervalSeconds} seconds or more. Leave empty for ${descriptor.pull.defaultIntervalSeconds} seconds.`}
              error={fieldErrors.intervalSeconds}
            >
              <DurationInput
                id={SOURCE_FIELD_IDS.interval}
                storedAs="s"
                presets={intervalPresets(descriptor.pull.minIntervalSeconds)}
                min={`${descriptor.pull.minIntervalSeconds}s`}
                value={values.intervalSeconds}
                onValueChange={(next) => patchValues({ intervalSeconds: next })}
                disabled={saving}
                invalid={fieldErrors.intervalSeconds !== undefined}
              />
            </FormRow>
          </EditorSection>
        )}

        {mode === "create" && descriptor && (
          <EditorSection
            {...editor.sectionProps("ownership")}
            description="The owning team can edit, share and delete this source."
            summary={owningTeamSummary({ teamId: ownerTeamId, required: !allowGlobal })}
          >
            <TeamOwnershipPicker
              value={ownerTeamId}
              onChange={(id) => {
                setOwnerTeamId(id);
                setOwnerTeamError(null);
              }}
              allowGlobal={allowGlobal}
              error={ownerTeamError}
              disabled={saving}
            />
          </EditorSection>
        )}

        <EditorSaveBar
          mode={mode}
          // Nothing to create until a type is chosen: the button is off and says why.
          {...(mode === "create" && !descriptor ? { readOnlyReason: "Choose a source type first." } : {})}
          createLabel="Create source"
          summary={sourceSaveSummary({ mode, descriptor, values })}
          issues={issues}
          dirty={dirty}
          pending={saving}
          onSave={save}
          onDiscard={mode === "edit" ? () => setValues(seed) : undefined}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
      {secret && (
        <SourceSecretDialog
          secret={secret}
          signals={descriptor?.signals ?? []}
          onClose={() => void navigate(exitPath)}
        />
      )}
    </PageLayout>
  );
}

/** The Connection section's description, by how the type ingests. */
function connectionDescription({
  descriptor,
  mode,
}: {
  descriptor: SourceTypeDescriptor;
  mode: "create" | "edit";
}): string {
  const keep = mode === "edit" ? " Leave a secret blank to keep its stored value." : "";
  if (isPushType(descriptor)) {
    // Its token is replaced from the list of sources, so no "leave blank" hint.
    return "Where your tools send data.";
  }
  if (isPullType(descriptor)) {
    return `Where Checkstack fetches the data and how it signs in. Secrets are stored encrypted.${keep}`;
  }
  return `How the data arrives. Secrets are stored encrypted.${keep}`;
}

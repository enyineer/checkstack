import { resolveRoute, doneText, CHANGES_SAVED, editorTitle } from "@checkstack/common";
import { useMemo, useReducer, useState } from "react";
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
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  initialSecretRevealState,
  secretRevealReducer,
} from "../lib/secret-reveal.logic";
import {
  ingestModeText,
  parseSourceEditorPrefill,
  scheduleSummary,
  SOURCE_EDITOR_PREFIX,
  SOURCE_FIELD_IDS,
  sourceEditorExitPath,
  sourceEditorIssues,
  sourceEditorSections,
  sourceSaveSummary,
  streamsSummary,
  type SourceEditorPrefill,
  type SourceEditorSectionId,
} from "../lib/source-editor.logic";
import { BindingEditor } from "../components/BindingEditor";
import { SourceConnectionFields } from "../components/SourceConnectionFields";
import { SourceTypeCatalog } from "../components/SourceTypeCatalog";
import { WebhookSecretPanel } from "../components/WebhookSecretPanel";
import { PushSecretPanel } from "../components/PushSecretPanel";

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

/** Quick picks of a poll interval that respect the type's minimum. */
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

/** Single-signal type preset to the embedding stream: routing needs no input. */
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
  );

  if (typesRead.state === "error") {
    return (
      <PageLayout title={editorTitle({ kind: "source", mode: "create" })}>
        <QueryErrorState
          error={typesRead.error}
          resource="source types"
          onRetry={() => void typesRead.refetch()}
        />
      </PageLayout>
    );
  }
  if (typesRead.state === "denied") {
    return <PageLayout title={editorTitle({ kind: "source", mode: "create" })} loading={false} allowed={false}>{null}</PageLayout>;
  }
  const types = readyData(typesRead)?.sourceTypes;
  if (!types) {
    return <PageLayout title={editorTitle({ kind: "source", mode: "create" })} loading>{null}</PageLayout>;
  }
  if (types.length === 0) {
    return (
      <PageLayout title={editorTitle({ kind: "source", mode: "create" })}>
        <EmptyState
          icon={<Cable className="h-8 w-8" />}
          title="No source types installed"
          description="Install a plugin that contributes a telemetry source type, then come back to create a source."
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
  const sourceRead = client.getSource.useGatedQuery({ id: sourceId }, { gcTime: 0 });
  const typesRead = client.listSourceTypes.useGatedQuery({});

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
      <PageLayout title={editorTitle({ kind: "source", mode: "edit" })}>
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
    return <PageLayout title={editorTitle({ kind: "source", mode: "edit" })} loading={false} allowed={false}>{null}</PageLayout>;
  }
  const source = readyData(sourceRead);
  const types = readyData(typesRead)?.sourceTypes;
  if (!source || !types) {
    return <PageLayout title={editorTitle({ kind: "source", mode: "edit" })} loading>{null}</PageLayout>;
  }
  const descriptor = types.find((type) => type.id === source.sourceTypeId);
  if (!descriptor) {
    return (
      <PageLayout title={source.name}>
        <EmptyState
          icon={<Cable className="h-8 w-8" />}
          title="This source's type is not installed"
          description={`The plugin that provides this source type is not installed, so this source cannot be edited. Reinstall it, or delete the source from the Sources list.`}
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
 * reveal their secret once, in place, right after they are created.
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
  const [reveal, dispatchReveal] = useReducer(secretRevealReducer, initialSecretRevealState);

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
    issues,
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
  const guard = useUnsavedChangesGuard({ dirty: dirty && reveal.reveal === null });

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
        dispatchReveal({ type: "reveal", reveal: { kind: "webhook", info: created.webhook } });
        return;
      }
      if (created.push) {
        dispatchReveal({ type: "reveal", reveal: { kind: "push", info: created.push } });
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
  useSaveShortcut({ onSave: save, enabled: reveal.reveal === null });

  const cancel = async () => {
    if (await guard.confirmDiscard()) leave();
  };

  useBreadcrumbLabel({
    routeId: telemetryRoutes.routes.sourceEdit.id,
    label: mode === "edit" ? source?.name : undefined,
  });

  if (reveal.reveal) {
    return (
      <PageLayout title="Source created" subtitle={values.name.trim()}>
        <Card className="max-w-3xl">
          <CardHeader>
            <CardTitle>
              {reveal.reveal.kind === "push" ? "Copy the source token" : "Copy the webhook secret"}
            </CardTitle>
            <CardDescription>
              {reveal.reveal.kind === "push"
                ? "Use this token in your tool to send data to the addresses below. It is shown once: Checkstack keeps only a scrambled copy, so copy it now."
                : "Point your webhook at this endpoint and sign with this secret. It is shown once."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {reveal.reveal.kind === "webhook" ? (
              <WebhookSecretPanel info={reveal.reveal.info} />
            ) : (
              <PushSecretPanel info={reveal.reveal.info} signals={descriptor?.signals ?? []} />
            )}
            <div className="flex justify-end">
              <Button onClick={() => void navigate(exitPath)}>Done</Button>
            </div>
          </CardContent>
        </Card>
      </PageLayout>
    );
  }

  const title =
    editorTitle({ kind: mode === "create" && descriptor ? `${descriptor.displayName} source` : "source", mode, name: source?.name });
  const subtitle =
    mode === "edit" && descriptor
      ? `${descriptor.displayName} source. ${ingestModeText(descriptor)}.`
      : "Bring logs, metrics or traces from an external system into your streams.";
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
            description="How telemetry reaches Checkstack. A source keeps its type; to change it later, create a new source."
            summary={descriptor ? `${descriptor.displayName}: ${ingestModeText(descriptor)}` : "Not chosen"}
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
          description="How the source shows up in lists, alerts and the Signals explorer."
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
                placeholder="What this source ingests and where it comes from"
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
                {descriptor.modes.map((ingest) => (
                  <Badge key={ingest} variant="outline" className="capitalize">
                    {ingest}
                  </Badge>
                ))}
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
            description="Route each signal this source emits into a stream you manage. Leave a signal unrouted to drop it; at least one must be routed."
            summary={streamsSummary({
              descriptor,
              selection: values.bindings,
              streamNames: source?.bindingStreamNames,
            })}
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
            description={`How often Checkstack polls this source. At least every ${descriptor.pull.minIntervalSeconds} seconds apart.`}
            summary={scheduleSummary({ descriptor, intervalSeconds: values.intervalSeconds })}
          >
            <FormRow
              label="Poll interval"
              htmlFor={SOURCE_FIELD_IDS.interval}
              hint={`Leave empty to use the type default of ${descriptor.pull.defaultIntervalSeconds} seconds.`}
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
            summary={ownerTeamId ? "Owned by a team" : allowGlobal ? "No team (access by role)" : "Not chosen"}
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
          saveLabel="Save changes"
          summary={sourceSaveSummary({ mode, descriptor, values })}
          issues={showErrors ? issues : []}
          dirty={dirty}
          pending={saving}
          onSave={save}
          onDiscard={mode === "edit" ? () => setValues(seed) : undefined}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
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
    // A push source has no secret field here: its token is shown or replaced
    // from the Sources list, so no "leave blank" hint.
    return "Where your tools send data. Show or replace the token with the Token button on the Sources list.";
  }
  if (isPullType(descriptor)) {
    return `Where Checkstack polls and the credentials it uses. Secrets are stored encrypted.${keep}`;
  }
  return `Settings of the incoming connection. Secrets are stored encrypted.${keep}`;
}

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Plus } from "lucide-react";
import {
  isObjectMissing,
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { countLabel, userFacingErrorText, resolveRoute, doneText, CHANGES_SAVED, editorTitle } from "@checkstack/common";
import {
  isValidTimeZone,
  oncallAccess,
  oncallRoutes,
  type ScheduleDetail,
} from "@checkstack/oncall-common";
import {
  NotFound,
  Button,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EditorSectionJump,
  FormError,
  Input,
  Label,
  LoadingSkeleton,
  MetaLine,
  PageLayout,
  QueryErrorState,
  ResourcePicker,
  useDebouncedValue,
  useLocalResourceSource,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { OncallApi } from "../api";
import { AttachmentsSection } from "../components/AttachmentsSection";
import { ExternalPeopleSection } from "../components/ExternalPeopleSection";
import { ExternalSourceSection } from "../components/ExternalSourceSection";
import { LayerEditor } from "../components/LayerEditor";
import { OverridesSection } from "../components/OverridesSection";
import { UnreachablePeople } from "../components/PeopleWarnings";
import { ScheduleOnCallNow } from "../components/ScheduleOnCallNow";
import {
  ScheduleTimeline,
  type TimelineRow,
} from "../components/ScheduleTimeline";
import {
  NATIVE_PROVIDER,
  externalSourceIssues,
  isExternalSource,
  nativeSource,
  providerLabel,
  type ExternalSourceDraft,
} from "../external-source.logic";
import { useScheduleProviders } from "../hooks";
import { formatTimeZone, timeZoneItems } from "../time-zone-label";
import {
  deriveScheduleErrors,
  draftFromSchedule,
  isScheduleDraftDirty,
  layerInputsFromDraft,
  newLayerDraft,
  newScheduleDraft,
  previewDraft,
  previewRange,
  scheduleFieldAnchors,
  scheduleIssues,
  type LayerDraft,
  type ScheduleDraft,
  type ScheduleSectionId,
} from "../schedule.logic";

type Mode = "create" | "edit";

const browserTimeZone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

const ALL_TIME_ZONES: string[] =
  typeof Intl.supportedValuesOf === "function"
    ? Intl.supportedValuesOf("timeZone")
    : ["UTC"];

const listHref = resolveRoute(oncallRoutes.routes.schedules);

/**
 * The schedule editor: ONE page for a new schedule (`/oncall/schedules/new`)
 * and for an existing one. Sections follow how a rotation is built: the
 * basics, the layers, a 14 day timeline of what that produces, then (once the
 * schedule exists) overrides and where it is attached. Save writes the basics
 * and layers; overrides and attachments apply as you make them.
 */
const ScheduleEditorPageContent: React.FC = () => {
  const { scheduleId } = useParams<{ scheduleId: string }>();
  const client = usePluginClient(OncallApi);

  // Seeds the form once: `gcTime: 0` so reopening never shows a cached
  // pre-save copy while the refetch races the one-shot seed.
  const read = client.getSchedule.useGatedQuery(
    { id: scheduleId ?? "" },
    { enabled: !!scheduleId, gcTime: 0, keepOnError: true },
  );
  const schedule = readyData(read) ?? undefined;
  useBreadcrumbLabel({
    routeId: oncallRoutes.routes.scheduleEdit.id,
    label: schedule?.name,
  });

  if (!scheduleId) return <ScheduleEditorForm mode="create" />;
  if (read.state === "loading") {
    return (
      <PageLayout title={editorTitle({ kind: "on-call schedule", mode: "edit" })} loading>
        <div />
      </PageLayout>
    );
  }
  const notFound = (
    <NotFound
      subject="on-call schedule"
      backTo={{ label: "on-call schedules", to: listHref }}
    />
  );
  if (isObjectMissing(read)) return notFound;
  if (read.state === "error") {
    return (
      <PageLayout title={editorTitle({ kind: "on-call schedule", mode: "edit" })}>
        <QueryErrorState
          error={read.error}
          resource="the schedule"
          onRetry={() => void read.refetch()}
        />
      </PageLayout>
    );
  }
  if (!schedule) {
    return notFound;
  }
  return (
    <ScheduleEditorForm key={schedule.id} mode="edit" schedule={schedule} />
  );
};

function ScheduleEditorForm({
  mode,
  schedule,
}: {
  mode: Mode;
  schedule?: ScheduleDetail;
}) {
  const navigate = useNavigate();
  const client = usePluginClient(OncallApi);
  const zones = useMemo(() => timeZoneItems({ zones: ALL_TIME_ZONES }), []);
  const zoneSource = useLocalResourceSource({ items: zones });
  const accessApi = useApi(accessApiRef);
  // Where a NEW schedule's rotation lives (an existing one keeps its provider).
  const [baselineSource, setBaselineSource] = useState<ExternalSourceDraft>(() =>
    schedule && schedule.providerId !== NATIVE_PROVIDER
      ? {
          providerId: schedule.providerId,
          connectionId: schedule.providerConfigRef,
          externalScheduleId: schedule.externalScheduleId,
          externalScheduleName: null,
        }
      : nativeSource(),
  );
  const [source, setSource] = useState<ExternalSourceDraft>(baselineSource);
  const native = schedule
    ? schedule.providerId === NATIVE_PROVIDER
    : !isExternalSource({ source });
  const providers = useScheduleProviders();
  const hasExternalProviders = providers.some(
    (p) => p.kind === "external" && p.capabilities.shifts,
  );
  const canRaiseAlerts =
    providers.find((p) => p.id === schedule?.providerId)?.capabilities.alerts ??
    false;
  // The name the schedule has in the other tool.
  const providerSchedules = readyData(
    client.listProviderSchedules.useGatedQuery(
      {
        providerId: schedule?.providerId ?? "",
        connectionId: schedule?.providerConfigRef ?? "",
      },
      {
        enabled: !!schedule && !native && !!schedule.providerConfigRef,
        retry: false,
      },
    ),
  );
  const externalName =
    providerSchedules?.find((s) => s.id === schedule?.externalScheduleId)
      ?.name ?? (schedule ? "Unknown schedule" : undefined);

  const ownId = useMemo(() => (schedule ? [schedule.id] : []), [schedule]);
  const [now] = useState(() => new Date());
  // What is stored: the form is clean when it equals this, and Discard returns to it.
  const [baseline, setBaseline] = useState<ScheduleDraft>(() =>
    schedule
      ? draftFromSchedule({ schedule })
      : newScheduleDraft({ now, timeZone: browserTimeZone() }),
  );
  const [draft, setDraft] = useState<ScheduleDraft>(baseline);
  const update = (patch: Partial<ScheduleDraft>) =>
    setDraft((previous) => ({ ...previous, ...patch }));

  // Live copy for overrides: they apply right away, outside the draft.
  const live = readyData(
    client.getSchedule.useGatedQuery(
      { id: schedule?.id ?? "" },
      { enabled: !!schedule },
    ),
  );
  const [pickedNames, setPickedNames] = useState<Map<string, string>>(
    new Map(),
  );
  const names = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const person of schedule?.people ?? []) {
      if (person.userId) map.set(person.userId, person.name);
    }
    for (const person of live?.people ?? []) {
      if (person.userId) map.set(person.userId, person.name);
    }
    for (const [id, name] of pickedNames) map.set(id, name);
    return map;
  }, [schedule, live, pickedNames]);
  const rememberName = (userId: string, name: string) =>
    setPickedNames((previous) => new Map(previous).set(userId, name));

  const [touched, setTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);

  const { allowed: allowGlobal } = accessApi.useAccess(
    oncallAccess.schedule.manage,
  );

  const createMutation = client.createSchedule.useGatedMutation({
    toast: { ok: doneText({ thing: "Schedule", done: "created" }), fail: "Could not create the schedule" },
    onSuccess: (created) => {
      guard.markSaved();
      void navigate(
        resolveRoute(oncallRoutes.routes.scheduleEdit, {
          scheduleId: created.id,
        }),
        { replace: true },
      );
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
    },
  });
  const updateMutation = client.updateSchedule.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the schedule" },
    gateInput: { id: schedule?.id ?? "" },
    onSuccess: () => {
      const saved = submitted.current;
      if (!saved) return;
      // Edits made while it was being saved are still unsaved.
      if (
        source === saved.source &&
        !isScheduleDraftDirty({ draft, baseline: saved.draft })
      )
        guard.markSaved();
      setBaseline(saved.draft);
      setBaselineSource(saved.source);
    },
  });
  /** What the running save sent: the form may change again before it answers. */
  const submitted = useRef<{ draft: ScheduleDraft; source: ExternalSourceDraft } | null>(null);
  const gate = mode === "create" ? createMutation : updateMutation;
  const saving = createMutation.isPending || updateMutation.isPending;

  const draftErrors = deriveScheduleErrors({ draft });
  // A schedule from another tool has no layers here: that tool owns the rotation.
  const errors = native
    ? draftErrors
    : { ...draftErrors, layers: undefined, layer: {} };
  const issues = [
    ...scheduleIssues({ errors, draft }),
    ...(mode === "create" || !native
      ? externalSourceIssues({ source, providers }).map((issue) => ({
          section: "source" as const,
          ...issue,
        }))
      : []),
  ];
  const sections = useMemo(
    (): ReadonlyArray<{ id: ScheduleSectionId; title: string }> => [
      { id: "general", title: "Basics" },
      ...((mode === "create" && hasExternalProviders) ||
      (mode === "edit" && !native)
        ? [{ id: "source" as const, title: "Source" }]
        : []),
      ...(native ? [{ id: "layers" as const, title: "Layers" }] : []),
      { id: "preview", title: "Next 14 days" },
      ...(mode === "edit" && !native
        ? [{ id: "people" as const, title: "People" }]
        : []),
      ...(mode === "edit" && native
        ? [{ id: "overrides" as const, title: "Overrides" }]
        : []),
      ...(mode === "edit"
        ? [{ id: "attachments" as const, title: "Attached to" }]
        : []),
    ],
    [mode, native, hasExternalProviders],
  );
  const editor = useEditorSections<ScheduleSectionId>({
    prefix: "oc",
    sections,
    issues: issues.map((i) => ({
      section: i.section,
      anchor: i.anchor,
      message: i.message,
    })),
  });

  // The source section appears once the provider list has loaded, after the
  // editor chose which sections start open: open it so the choice is visible.
  const { setExpanded } = editor;
  useEffect(() => {
    if (mode === "create" && hasExternalProviders) setExpanded("source", true);
  }, [mode, hasExternalProviders, setExpanded]);

  const dirty =
    isScheduleDraftDirty({ draft, baseline }) ||
    (mode === "create"
      ? isExternalSource({ source })
      : source.providerId !== baselineSource.providerId ||
        source.connectionId !== baselineSource.connectionId ||
        source.externalScheduleId !== baselineSource.externalScheduleId);
  const guard = useUnsavedChangesGuard({ dirty });

  // No time zone chosen yet: the preview stays in the last stored one.
  const previewed = useMemo(
    () =>
      isValidTimeZone({ timeZone: draft.timeZone })
        ? draft
        : { ...draft, timeZone: baseline.timeZone },
    [draft, baseline.timeZone],
  );

  const showError = <T,>(value: T | undefined): T | undefined =>
    submitAttempted ? value : undefined;

  const save = () => {
    if (saving) return;
    setSubmitAttempted(true);
    setOwnerTeamError(null);
    const first = issues[0];
    if (first) {
      editor.jumpTo(first.anchor);
      return;
    }
    const layers = native ? layerInputsFromDraft({ draft }) : undefined;
    if (schedule) {
      submitted.current = { draft, source };
      updateMutation.mutate({
        id: schedule.id,
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        timeZone: draft.timeZone,
        layers,
        ...(!native &&
        (source.providerId !== baselineSource.providerId ||
          source.connectionId !== baselineSource.connectionId ||
          source.externalScheduleId !== baselineSource.externalScheduleId)
          ? {
              providerId: source.providerId,
              providerConfigRef: source.connectionId,
              externalScheduleId: source.externalScheduleId,
            }
          : {}),
      });
      return;
    }
    createMutation.mutate({
      name: draft.name.trim(),
      description: draft.description.trim() || undefined,
      timeZone: draft.timeZone,
      teamId: draft.ownerTeamId ?? undefined,
      layers: layers ?? [],
      ...(isExternalSource({ source })
        ? {
            providerId: source.providerId,
            providerConfigRef: source.connectionId ?? undefined,
            externalScheduleId: source.externalScheduleId ?? undefined,
          }
        : {}),
    });
  };
  useSaveShortcut({ onSave: save, pending: saving, enabled: gate.allowed });

  const cancel = async () => {
    if (!(await guard.confirmDiscard())) return;
    guard.markSaved();
    void navigate(listHref);
  };

  const setLayer = (key: string, patch: Partial<LayerDraft>) =>
    update({
      layers: draft.layers.map((layer) =>
        layer.key === key ? { ...layer, ...patch } : layer,
      ),
    });
  const moveLayer = (index: number, direction: "up" | "down") => {
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= draft.layers.length) return;
    const next = [...draft.layers];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    update({ layers: next });
  };

  const saveFailure = createMutation.error ?? updateMutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? userFacingErrorText({
          error: saveFailure,
          fallback: "Could not save the schedule.",
        })
      : undefined;
  // Before the first save only a field that was changed and left says what is wrong.
  const nameError = touched ? errors.name : showError(errors.name);
  const zoneError = touched ? errors.timeZone : showError(errors.timeZone);
  const participants = [
    ...new Set(draft.layers.flatMap((l) => l.participants)),
  ];
  const peopleCount = participants.length;
  // A failed or denied check shows nothing rather than a false all-clear.
  const checkedPeople = useDebouncedValue(
    native ? participants.toSorted().join("\n") : "",
    400,
  );
  const warningsRead = client.previewScheduleWarnings.useGatedQuery(
    { userIds: checkedPeople.split("\n") },
    { enabled: checkedPeople !== "" },
  );
  const warnings =
    checkedPeople !== "" && warningsRead.state === "ready"
      ? warningsRead.data
      : [];

  return (
    <PageLayout
      title={editorTitle({ kind: "on-call schedule", mode, name: schedule?.name })}
      subtitle="Build a rotation, see who it puts on call, then attach it to systems and teams."
      maxWidth="full"
      meta={
        schedule ? (
          <MetaLine
            facts={[
              <React.Fragment key="now">
                On call now:{" "}
                <ScheduleOnCallNow
                  scheduleId={schedule.id}
                  visibleScheduleIds={ownId}
                />
              </React.Fragment>,
            ]}
          />
        ) : undefined
      }
      allowed={gate.allowed}
      loading={gate.accessLoading}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSectionJump
          sections={editor.indexProps.sections}
          issues={editor.indexProps.issues}
          onJump={editor.jumpTo}
        />
        <EditorSection
          {...editor.sectionProps("general")}
          description="A name people recognize, and the time zone the handoffs and windows are read in."
          summary={`${draft.name.trim() || "No name yet"}. ${draft.timeZone ? formatTimeZone({ timeZone: draft.timeZone }) : "No time zone yet"}`}
        >
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor={scheduleFieldAnchors.name} required>
              Name
            </Label>
            <Input
              id={scheduleFieldAnchors.name}
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              onBlur={() => {
                if (draft.name !== baseline.name) setTouched(true);
              }}
              placeholder="Platform on-call"
              autoFocus={mode === "create"}
              aria-invalid={nameError ? true : undefined}
            />
            <FormError>{nameError}</FormError>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor="oc-description" optional>Description</Label>
            <Input
              id="oc-description"
              value={draft.description}
              onChange={(event) => update({ description: event.target.value })}
              placeholder="Who covers production for the platform team"
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:max-w-sm">
            <Label htmlFor={scheduleFieldAnchors.timeZone} required>
              Time zone
            </Label>
            <ResourcePicker
              id={scheduleFieldAnchors.timeZone}
              noun="time zone"
              value={draft.timeZone === "" ? null : draft.timeZone}
              onValueChange={(next) => update({ timeZone: typeof next === "string" ? next : "" })}
              search={zoneSource.search}
              resolveSelected={zoneSource.resolveSelected}
              onBlur={() => {
                if (draft.timeZone !== baseline.timeZone) setTouched(true);
              }}
              invalid={zoneError ? true : undefined}
            />
            <FormError>{zoneError}</FormError>
          </div>
          {mode === "create" && (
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
          )}
          {!native && schedule && (
            <p className="text-sm text-muted-foreground">
              This schedule comes from {externalName} in{" "}
              {providerLabel({ providerId: schedule.providerId, providers })}.
              Its rotation is changed there.
            </p>
          )}
        </EditorSection>

        {((mode === "create" && hasExternalProviders) ||
          (mode === "edit" && !native)) && (
          <EditorSection
            {...editor.sectionProps("source")}
            description={
              mode === "edit"
                ? "Read this schedule from another connection, another schedule or another tool."
                : "Build the rotation here, or read one that lives in another tool."
            }
            summary={
              isExternalSource({ source })
                ? `From ${source.externalScheduleName ?? providerLabel({ providerId: source.providerId, providers })}`
                : "Built in Checkstack"
            }
          >
            <ExternalSourceSection
              source={source}
              allowNative={mode === "create"}
              onChange={setSource}
              error={
                submitAttempted
                  ? externalSourceIssues({ source, providers })[0]?.message
                  : undefined
              }
              onSchedulePicked={(name) => {
                if (mode === "create" && draft.name.trim() === "")
                  update({ name });
              }}
            />
          </EditorSection>
        )}

        {native && (
          <EditorSection
            {...editor.sectionProps("layers")}
            description="Layers stack: the first one wins wherever it has coverage, the ones below fill the gaps."
            summary={`${countLabel({ count: draft.layers.length, singular: "layer" })}, ${peopleCount === 0 ? "nobody yet" : countLabel({ count: peopleCount, singular: "person", plural: "people" })}`}
            actions={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  update({
                    layers: [
                      ...draft.layers,
                      newLayerDraft({
                        index: draft.layers.length,
                        now,
                        timeZone: draft.timeZone,
                      }),
                    ],
                  })
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add layer
              </Button>
            }
          >
            <div id={scheduleFieldAnchors.layers} className="space-y-3">
              {draft.layers.map((layer, index) => (
                <LayerEditor
                  key={layer.key}
                  layer={layer}
                  index={index}
                  count={draft.layers.length}
                  error={showError(errors.layer[layer.key])}
                  names={names}
                  onChange={(patch) => setLayer(layer.key, patch)}
                  onNamePicked={rememberName}
                  onMove={(direction) => moveLayer(index, direction)}
                  onRemove={() =>
                    update({
                      layers: draft.layers.filter((l) => l.key !== layer.key),
                    })
                  }
                />
              ))}
              <FormError>{showError(errors.layers)}</FormError>
              <UnreachablePeople warnings={warnings} />
            </div>
          </EditorSection>
        )}

        <EditorSection
          {...editor.sectionProps("preview")}
          description={
            native
              ? "Who is on call, per layer and as the result. Updates as you edit."
              : "Who is on call from today on, as the other tool reports it."
          }
          summary="Timeline"
        >
          {native ? (
            <NativePreview
              draft={previewed}
              overrides={live?.overrides ?? schedule?.overrides ?? []}
              names={names}
              now={now}
            />
          ) : schedule ? (
            <ExternalPreview
              scheduleId={schedule.id}
              timeZone={schedule.timeZone}
              now={now}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Save the schedule to see who the other tool puts on call.
            </p>
          )}
        </EditorSection>

        {mode === "edit" && schedule && !native && (
          <EditorSection
            {...editor.sectionProps("people")}
            description="The people on this schedule and the Checkstack user of each one."
            summary={`From ${providerLabel({ providerId: schedule.providerId, providers })}`}
          >
            <ExternalPeopleSection
              scheduleId={schedule.id}
              providerId={schedule.providerId}
            />
          </EditorSection>
        )}

        {mode === "edit" && schedule && native && (
          <EditorSection
            {...editor.sectionProps("overrides")}
            description="Put someone on call for a period, over the rotation. Applies right away."
            summary={`${(live?.overrides ?? schedule.overrides).length} upcoming`}
          >
            <OverridesSection
              scheduleId={schedule.id}
              overrides={live?.overrides ?? schedule.overrides}
              names={names}
              onNamePicked={rememberName}
            />
          </EditorSection>
        )}

        {mode === "edit" && schedule && (
          <EditorSection
            {...editor.sectionProps("attachments")}
            description="Systems, groups and teams that use this schedule to answer who is on call."
            summary="Systems, groups and teams"
          >
            <AttachmentsSection
              scheduleId={schedule.id}
              canRaiseAlerts={canRaiseAlerts}
            />
          </EditorSection>
        )}

        <FormError>{saveError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Create on-call schedule"
          summary={[
            mode === "create"
              ? isExternalSource({ source })
                ? `Creates ${draft.name.trim() || "the schedule"}, read from ${source.externalScheduleName ?? providerLabel({ providerId: source.providerId, providers })}.`
                : `Creates ${draft.name.trim() || "the schedule"} with ${draft.layers.length} ${draft.layers.length === 1 ? "layer" : "layers"}.`
              : native
                ? "Saves the basics and the layers. Overrides and where it is used apply as you make them."
                : "Saves the basics. The rotation is changed in the other tool. People and where it is used apply as you make them.",
          ]}
          issues={issues.map((i) => ({
            section: i.section,
            anchor: i.anchor,
            message: i.message,
          }))}
          dirty={dirty}
          pending={saving}
          onSave={save}
          onDiscard={() => {
            setDraft(baseline);
            setSource(baselineSource);
            setTouched(false);
            setSubmitAttempted(false);
            setOwnerTeamError(null);
          }}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
      </EditorBody>
    </PageLayout>
  );
}

const NativePreview: React.FC<{
  draft: ScheduleDraft;
  overrides: ScheduleDetail["overrides"];
  names: ReadonlyMap<string, string | null>;
  now: Date;
}> = ({ draft, overrides, names, now }) => {
  const { from, to } = useMemo(
    () => previewRange({ now, timeZone: draft.timeZone }),
    [now, draft.timeZone],
  );
  const preview = useMemo(
    () => previewDraft({ draft, overrides, people: names, from, to }),
    [draft, overrides, names, from, to],
  );
  const rows: TimelineRow[] = [
    ...preview.layers.map((layer) => ({
      id: layer.layerId,
      label: layer.name,
      shifts: layer.shifts,
    })),
    { id: "final", label: "On call", shifts: preview.final, emphasis: true },
  ];
  if (draft.layers.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Add a layer to see who would be on call.
      </p>
    );
  }
  return (
    <ScheduleTimeline
      rows={rows}
      from={from}
      to={to}
      timeZone={draft.timeZone}
      now={now}
    />
  );
};

const ExternalPreview: React.FC<{
  scheduleId: string;
  timeZone: string;
  now: Date;
}> = ({ scheduleId, timeZone, now }) => {
  const client = usePluginClient(OncallApi);
  const { from, to } = useMemo(
    () => previewRange({ now, timeZone }),
    [now, timeZone],
  );
  const read = client.listShifts.useGatedQuery({ scheduleId, from, to });
  if (read.state === "loading") {
    return (
      <LoadingSkeleton kind="table" />
    );
  }
  if (read.state === "error") {
    return (
      <QueryErrorState
        error={read.error}
        resource="the shifts"
        onRetry={() => void read.refetch()}
      />
    );
  }
  const data = readyData(read);
  if (read.state === "denied" || !data) return null;
  return (
    <ScheduleTimeline
      rows={[
        { id: "final", label: "On call", shifts: data.final, emphasis: true },
      ]}
      from={from}
      to={to}
      timeZone={timeZone}
      now={now}
    />
  );
};

export const ScheduleEditorPage = wrapInSuspense(ScheduleEditorPageContent);

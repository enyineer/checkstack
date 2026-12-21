import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Plus, PhoneCall } from "lucide-react";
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
  oncallAccess,
  oncallRoutes,
  type ScheduleDetail,
} from "@checkstack/oncall-common";
import {
  Button,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EmptyState,
  FormError,
  Input,
  Label,
  LoadingSpinner,
  PageLayout,
  QueryErrorState,
  ResourcePicker,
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
import {
  PREVIEW_DAYS,
  deriveScheduleErrors,
  draftFromSchedule,
  isScheduleDraftDirty,
  layerInputsFromDraft,
  newLayerDraft,
  newScheduleDraft,
  previewDraft,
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

/** The zones offered by the time zone picker ("UTC" is not in every runtime's list). */
const TIME_ZONE_ITEMS = (ALL_TIME_ZONES.includes("UTC") ? ALL_TIME_ZONES : ["UTC", ...ALL_TIME_ZONES]).map(
  (zone) => ({ id: zone, name: zone }),
);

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
    { enabled: !!scheduleId, gcTime: 0 },
  );
  const schedule = readyData(read) ?? undefined;
  useBreadcrumbLabel({
    routeId: oncallRoutes.routes.scheduleEdit.id,
    label: schedule?.name,
  });

  if (!scheduleId) return <ScheduleEditorForm mode="create" />;
  if (read.state === "loading") {
    return (
      <PageLayout title="Schedule" loading>
        <div />
      </PageLayout>
    );
  }
  if (read.state === "error") {
    return (
      <PageLayout title="Schedule">
        <QueryErrorState
          error={read.error}
          resource="the schedule"
          onRetry={() => void read.refetch()}
        />
      </PageLayout>
    );
  }
  if (read.state === "denied") {
    return (
      <PageLayout title="Schedule" allowed={false}>
        <div />
      </PageLayout>
    );
  }
  if (!schedule) {
    return (
      <PageLayout title="Schedule not found">
        <EmptyState
          icon={<PhoneCall className="size-10" />}
          title="Schedule not found"
          description="It may have been deleted."
        />
      </PageLayout>
    );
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
  const zoneSource = useLocalResourceSource({ items: TIME_ZONE_ITEMS });
  const accessApi = useApi(accessApiRef);
  // Where a NEW schedule's rotation lives (an existing one keeps its provider).
  const [baselineSource] = useState<ExternalSourceDraft>(() =>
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
  // The mirrored schedule's name in the provider (the id until it is known).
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

  const [now] = useState(() => new Date());
  const [baseline] = useState<ScheduleDraft>(() =>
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
    toast: { ok: "Schedule created", fail: "Failed to create the schedule" },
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
    toast: { ok: "Schedule saved", fail: "Failed to save the schedule" },
    gateInput: { id: schedule?.id ?? "" },
    onSuccess: () => {
      guard.markSaved();
    },
  });
  const gate = mode === "create" ? createMutation : updateMutation;
  const saving = createMutation.isPending || updateMutation.isPending;

  const draftErrors = deriveScheduleErrors({ draft });
  // A mirrored schedule has no layers here: the provider owns the rotation.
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

  const showError = <T,>(value: T | undefined): T | undefined =>
    touched || submitAttempted ? value : undefined;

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
  useSaveShortcut({ onSave: save, enabled: gate.allowed });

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
      ? extractErrorMessage(saveFailure, "Could not save.")
      : undefined;
  const nameError = showError(errors.name);
  const zoneError = showError(errors.timeZone);
  const peopleCount = new Set(draft.layers.flatMap((l) => l.participants)).size;

  return (
    <PageLayout
      title={mode === "create" ? "New on-call schedule" : "On-call schedule"}
      subtitle={
        mode === "create"
          ? "Build a rotation, see who it puts on call, then attach it to systems and teams."
          : schedule?.name
      }
      maxWidth="full"
      allowed={gate.allowed}
      loading={gate.accessLoading}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("general")}
          description="A name people recognize, and the time zone the handoffs and windows are read in."
          summary={`${draft.name.trim() || "No name yet"} - ${draft.timeZone}`}
        >
          <div className="grid gap-2">
            <Label htmlFor={scheduleFieldAnchors.name} required>
              Name
            </Label>
            <Input
              id={scheduleFieldAnchors.name}
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              onBlur={() => setTouched(true)}
              placeholder="Platform on-call"
              autoFocus={mode === "create"}
              aria-invalid={nameError ? true : undefined}
            />
            <FormError>{nameError}</FormError>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="oc-description">Description</Label>
            <Input
              id="oc-description"
              value={draft.description}
              onChange={(event) => update({ description: event.target.value })}
              placeholder="Who covers production for the platform team"
            />
          </div>
          <div className="grid gap-2 sm:max-w-sm">
            <Label htmlFor={scheduleFieldAnchors.timeZone} required>
              Time zone
            </Label>
            <ResourcePicker
              id={scheduleFieldAnchors.timeZone}
              noun="time zone"
              value={draft.timeZone === "" ? undefined : draft.timeZone}
              onChange={(next) => update({ timeZone: typeof next === "string" ? next : "" })}
              search={zoneSource.search}
              resolveSelected={zoneSource.resolveSelected}
              onBlur={() => setTouched(true)}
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
              This schedule mirrors {externalName} in{" "}
              {providerLabel({ providerId: schedule.providerId, providers })}.
              Its rotation is managed there.
            </p>
          )}
        </EditorSection>

        {((mode === "create" && hasExternalProviders) ||
          (mode === "edit" && !native)) && (
          <EditorSection
            {...editor.sectionProps("source")}
            description={
              mode === "edit"
                ? "Point this schedule at another connection or schedule, or at another provider."
                : "Build the rotation here, or mirror one that lives in another tool."
            }
            summary={
              isExternalSource({ source })
                ? `Mirrors ${source.externalScheduleName ?? providerLabel({ providerId: source.providerId, providers })}`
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
            summary={`${draft.layers.length} ${draft.layers.length === 1 ? "layer" : "layers"}, ${peopleCount} ${peopleCount === 1 ? "person" : "people"}`}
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
            </div>
          </EditorSection>
        )}

        <EditorSection
          {...editor.sectionProps("preview")}
          description={
            native
              ? "Who is on call, per layer and as the result. Updates as you edit."
              : "Who is on call from now on, as the provider reports it."
          }
          summary="Timeline"
        >
          {native ? (
            <NativePreview
              draft={draft}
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
              Save the schedule to see who the provider puts on call.
            </p>
          )}
        </EditorSection>

        {mode === "edit" && schedule && !native && (
          <EditorSection
            {...editor.sectionProps("people")}
            description="The people on this schedule and the Checkstack user each one resolves to."
            summary={`Mirrors ${providerLabel({ providerId: schedule.providerId, providers })}`}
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
              timeZone={draft.timeZone}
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
          createLabel="Create schedule"
          saveLabel="Save changes"
          summary={[
            mode === "create"
              ? isExternalSource({ source })
                ? `Creates ${draft.name.trim() || "the schedule"}, mirroring ${source.externalScheduleName ?? providerLabel({ providerId: source.providerId, providers })}.`
                : `Creates ${draft.name.trim() || "the schedule"} with ${draft.layers.length} ${draft.layers.length === 1 ? "layer" : "layers"}.`
              : native
                ? "Saves the basics and the layers. Overrides and attachments apply as you make them."
                : "Saves the basics. The rotation is managed in the provider; mappings and attachments apply as you make them.",
          ]}
          issues={issues.map((i) => ({
            section: i.section,
            anchor: i.anchor,
            message: i.message,
          }))}
          dirty={dirty}
          saving={saving}
          onSave={save}
          onDiscard={() => {
            setDraft(baseline);
            setTouched(false);
            setSubmitAttempted(false);
            setOwnerTeamError(null);
          }}
          onCancel={() => void cancel()}
          onJump={editor.jumpTo}
        />
        {mode === "edit" && (
          <p className="text-sm text-muted-foreground">
            <Link to={listHref} className="underline underline-offset-2">
              Back to all schedules
            </Link>
          </p>
        )}
      </EditorBody>
    </PageLayout>
  );
}

const HOUR_MS = 3_600_000;

const NativePreview: React.FC<{
  draft: ScheduleDraft;
  overrides: ScheduleDetail["overrides"];
  names: ReadonlyMap<string, string | null>;
  now: Date;
}> = ({ draft, overrides, names, now }) => {
  const from = useMemo(
    () => new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS),
    [now],
  );
  const to = useMemo(
    () => new Date(from.getTime() + PREVIEW_DAYS * 24 * HOUR_MS),
    [from],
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
    />
  );
};

const ExternalPreview: React.FC<{
  scheduleId: string;
  timeZone: string;
  now: Date;
}> = ({ scheduleId, timeZone, now }) => {
  const client = usePluginClient(OncallApi);
  const from = useMemo(
    () => new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS),
    [now],
  );
  const to = useMemo(
    () => new Date(from.getTime() + PREVIEW_DAYS * 24 * HOUR_MS),
    [from],
  );
  const read = client.listShifts.useGatedQuery({ scheduleId, from, to });
  if (read.state === "loading") {
    return (
      <div className="flex justify-center p-4">
        <LoadingSpinner />
      </div>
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
    />
  );
};

export const ScheduleEditorPage = wrapInSuspense(ScheduleEditorPageContent);

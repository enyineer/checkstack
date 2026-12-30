import React, { useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Plus, X } from "lucide-react";
import {
  isObjectMissing,
  accessApiRef,
  readyData,
  useApi,
  useBreadcrumbLabel,
  usePluginClient,
  type GatedRead,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { userFacingErrorText, resolveRoute, doneText, CHANGES_SAVED, editorTitle } from "@checkstack/common";
import {
  ALERT_MIN_SEVERITY_LABELS,
  AlertMinSeveritySchema,
  alertFilterSummary,
  oncallAccess,
  oncallRoutes,
  type EscalationPolicyDetail,
  type EscalationTargetKind,
  type PolicyWarning,
} from "@checkstack/oncall-common";
import { AuthApi } from "@checkstack/auth-common";
import { VoiceApi } from "@checkstack/voice-common";
import { ProblemsApi, type ProblemKindInfo } from "@checkstack/problems-common";
import {
  NotFound,
  Button,
  Checkbox,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  FormError,
  DeleteIconButton,
  Input,
  Label,
  NumberInput,
  PageLayout,
  Panel,
  QueryErrorState,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Subheading,
  useDebouncedValue,
  useEditorSections,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import { OncallApi } from "../api";
import { PeopleWarnings, UnreachablePeople } from "../components/PeopleWarnings";
import { UserPicker } from "../components/UserPicker";
import {
  TARGET_KIND_LABELS,
  derivePolicyErrors,
  describeChain,
  draftFromPolicy,
  kindChoices,
  isPolicyDraftDirty,
  levelInputsFromDraft,
  newLevelDraft,
  newPolicyDraft,
  policyFieldAnchors,
  policyIssues,
  stepStart,
  type LevelDraft,
  type PolicyDraft,
  type PolicySectionId,
} from "../policy.logic";

type Mode = "create" | "edit";

const listHref = resolveRoute(oncallRoutes.routes.policies);

const PolicyEditorPageContent: React.FC = () => {
  const { policyId } = useParams<{ policyId: string }>();
  const client = usePluginClient(OncallApi);
  const read = client.getPolicy.useGatedQuery(
    { id: policyId ?? "" },
    { enabled: !!policyId, gcTime: 0, keepOnError: true },
  );
  const policy = readyData(read) ?? undefined;
  useBreadcrumbLabel({
    routeId: oncallRoutes.routes.policyEdit.id,
    label: policy?.name,
  });

  if (!policyId) return <PolicyEditorForm mode="create" />;
  if (read.state === "loading") {
    return (
      <PageLayout title={editorTitle({ kind: "escalation policy", mode: "edit" })} loading>
        <div />
      </PageLayout>
    );
  }
  const notFound = (
    <NotFound
      subject="escalation policy"
      backTo={{ label: "escalation policies", to: listHref }}
    />
  );
  if (isObjectMissing(read)) return notFound;
  if (read.state === "error") {
    return (
      <PageLayout title={editorTitle({ kind: "escalation policy", mode: "edit" })}>
        <QueryErrorState
          error={read.error}
          resource="the escalation policy"
          onRetry={() => void read.refetch()}
        />
      </PageLayout>
    );
  }
  if (!policy) {
    return notFound;
  }
  return <PolicyEditorForm key={policy.id} mode="edit" policy={policy} />;
};

function PolicyEditorForm({
  mode,
  policy,
}: {
  mode: Mode;
  policy?: EscalationPolicyDetail;
}) {
  const navigate = useNavigate();
  const client = usePluginClient(OncallApi);
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);

  // What is stored: the form is clean when it equals this, and Discard returns to it.
  const [baseline, setBaseline] = useState<PolicyDraft>(() =>
    policy ? draftFromPolicy({ policy }) : newPolicyDraft(),
  );
  const [draft, setDraft] = useState<PolicyDraft>(baseline);
  const update = (patch: Partial<PolicyDraft>) =>
    setDraft((previous) => ({ ...previous, ...patch }));
  const setLevel = (key: string, patch: Partial<LevelDraft>) =>
    update({
      levels: draft.levels.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    });

  // Names only label rows: an unreadable list falls back to the id.
  const schedules = readyData(client.listSchedules.useGatedQuery());
  const teams = readyData(authClient.getTeams.useGatedQuery());
  const problemsClient = usePluginClient(ProblemsApi);
  const kindsRead = problemsClient.listProblemKinds.useGatedQuery({});
  const voiceClient = usePluginClient(VoiceApi);
  const flowsRead = voiceClient.listCallFlows.useGatedQuery({});
  // People saved on the policy arrive named from the server (one lookup for
  // all of them); people picked in this session are remembered on top.
  const [pickedNames, setPickedNames] = useState<Map<string, string>>(
    new Map(),
  );
  const savedNames = useMemo(
    () => new Map((policy?.people ?? []).map((p) => [p.userId, p.name])),
    [policy],
  );
  // Never the raw id: while a list loads or when it cannot be read, a neutral
  // wording stands in.
  const targetName = (kind: EscalationTargetKind, id: string): string => {
    if (kind === "schedule") {
      return (
        schedules?.find((s) => s.id === id)?.name ??
        (schedules ? "Unknown schedule" : "Loading...")
      );
    }
    if (kind === "team") {
      return (
        teams?.find((t) => t.id === id)?.name ??
        (teams ? "Unknown team" : "Loading...")
      );
    }
    return pickedNames.get(id) ?? savedNames.get(id) ?? "Unknown person";
  };

  const [touched, setTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [ownerTeamError, setOwnerTeamError] = useState<string | null>(null);
  const { allowed: allowGlobal } = accessApi.useAccess(
    oncallAccess.policy.manage,
  );

  const createMutation = client.createPolicy.useGatedMutation({
    toast: { ok: doneText({ thing: "Escalation policy", done: "created" }), fail: "Could not create the escalation policy" },
    onSuccess: (created) => {
      setSavedWarnings(created.warnings);
      guard.markSaved();
      void navigate(
        resolveRoute(oncallRoutes.routes.policyEdit, { policyId: created.id }),
        { replace: true },
      );
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) setOwnerTeamError(inline);
    },
  });
  const updateMutation = client.updatePolicy.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the escalation policy" },
    gateInput: { id: policy?.id ?? "" },
    onSuccess: (saved) => {
      setSavedWarnings(saved.warnings);
      if (!submitted.current) return;
      // Edits made while it was being saved are still unsaved.
      if (!isPolicyDraftDirty({ draft, baseline: submitted.current }))
        guard.markSaved();
      setBaseline(submitted.current);
    },
  });
  /** What the running save sent: the form may change again before it answers. */
  const submitted = useRef<PolicyDraft | null>(null);
  const gate = mode === "create" ? createMutation : updateMutation;
  const saving = createMutation.isPending || updateMutation.isPending;

  const errors = derivePolicyErrors({ draft });
  const issues = policyIssues({ errors, draft });

  // Who the chain reaches that cannot acknowledge beyond the alerts sent to them. A
  // failed or denied check shows nothing rather than a false all-clear: the
  // same list also comes back from the save.
  const levelsKey = useDebouncedValue(
    issues.length === 0 ? JSON.stringify(levelInputsFromDraft({ draft })) : "",
    400,
  );
  const previewLevels = useMemo(
    () =>
      levelsKey === ""
        ? null
        : (JSON.parse(levelsKey) as ReturnType<typeof levelInputsFromDraft>),
    [levelsKey],
  );
  const warningsRead = client.previewPolicyWarnings.useGatedQuery(
    { levels: previewLevels ?? [], policyId: policy?.id },
    { enabled: previewLevels !== null && previewLevels.length > 0 },
  );
  const warnings =
    previewLevels !== null && warningsRead.state === "ready"
      ? warningsRead.data
      : [];
  const [savedWarnings, setSavedWarnings] = useState<PolicyWarning[]>([]);
  const shownWarnings = warnings.length > 0 ? warnings : savedWarnings;
  const sections = useMemo(
    () =>
      [
        { id: "general", title: "Basics" },
        { id: "levels", title: "Steps" },
        { id: "alerts", title: "Which problems alert" },
      ] as const satisfies ReadonlyArray<{
        id: PolicySectionId;
        title: string;
      }>,
    [],
  );
  const editor = useEditorSections<PolicySectionId>({
    prefix: "ep",
    sections,
    issues,
  });

  const dirty = isPolicyDraftDirty({ draft, baseline });
  const guard = useUnsavedChangesGuard({ dirty });
  const show = <T,>(value: T | undefined): T | undefined =>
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
    const levels = levelInputsFromDraft({ draft });
    if (policy) {
      submitted.current = draft;
      updateMutation.mutate({
        id: policy.id,
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        repeatCount: draft.repeatCount,
        levels,
        minSeverity: draft.minSeverity,
        problemKindIds: draft.problemKindIds,
      });
      return;
    }
    createMutation.mutate({
      name: draft.name.trim(),
      description: draft.description.trim() || undefined,
      repeatCount: draft.repeatCount,
      levels,
      minSeverity: draft.minSeverity,
      problemKindIds: draft.problemKindIds,
      teamId: draft.ownerTeamId ?? undefined,
    });
  };
  useSaveShortcut({ onSave: save, pending: saving, enabled: gate.allowed });

  const cancel = async () => {
    if (!(await guard.confirmDiscard())) return;
    guard.markSaved();
    void navigate(listHref);
  };

  const saveFailure = createMutation.error ?? updateMutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? userFacingErrorText({
          error: saveFailure,
          fallback: "Could not save the escalation policy.",
        })
      : undefined;
  // Before the first save only the field that was changed and left says what is wrong.
  const nameError = touched ? errors.name : show(errors.name);

  return (
    <PageLayout
      title={editorTitle({ kind: "escalation policy", mode, name: policy?.name })}
      subtitle="Decide who is alerted first, and who next when nobody answers."
      maxWidth="full"
      allowed={gate.allowed}
      loading={gate.accessLoading}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("general")}
          description="A name people recognize, and whether all steps run again when nobody answers."
          summary={`${draft.name.trim() || "No name yet"}. ${describeChain({ draft })}`}
        >
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor={policyFieldAnchors.name} required>
              Name
            </Label>
            <Input
              id={policyFieldAnchors.name}
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              onBlur={() => {
                if (draft.name !== baseline.name) setTouched(true);
              }}
              placeholder="Production incidents"
              autoFocus={mode === "create"}
              aria-invalid={nameError ? true : undefined}
            />
            <FormError>{nameError}</FormError>
          </div>
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor="ep-description" optional>Description</Label>
            <Input
              id="ep-description"
              value={draft.description}
              onChange={(event) => update({ description: event.target.value })}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:max-w-xs">
            <Label htmlFor="ep-repeat">Repeat all steps</Label>
            <NumberInput
              id="ep-repeat"
              value={draft.repeatCount}
              onValueChange={(value) => update({ repeatCount: value ?? 0 })}
              min={0}
              max={10}
              integer
              unit={draft.repeatCount === 1 ? "time" : "times"}
            />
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
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("levels")}
          description="Step 1 is alerted at once. If nobody acknowledges within its wait, the next step is alerted too."
          summary={describeChain({ draft })}
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                update({ levels: [...draft.levels, newLevelDraft()] })
              }
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add step
            </Button>
          }
        >
          <div id={policyFieldAnchors.levels} className="space-y-3">
            {draft.levels.map((level, index) => (
              <LevelCard
                key={level.key}
                level={level}
                index={index}
                start={stepStart({ draft, index })}
                isLast={index === draft.levels.length - 1}
                repeatCount={draft.repeatCount}
                error={show(errors.level[level.key])}
                schedules={schedules ?? []}
                teams={teams ?? []}
                flows={
                  flowsRead.state === "ready" ? flowsRead.data.flows : null
                }
                flowsFailure={
                  flowsRead.state === "error"
                    ? { error: flowsRead.error, retry: () => void flowsRead.refetch() }
                    : undefined
                }
                nameOf={targetName}
                onNamePicked={(id, name) =>
                  setPickedNames((previous) => new Map(previous).set(id, name))
                }
                onChange={(patch) => setLevel(level.key, patch)}
                onRemove={() =>
                  update({
                    levels: draft.levels.filter((l) => l.key !== level.key),
                  })
                }
              />
            ))}
            <FormError>{show(errors.levels)}</FormError>
            <UnreachablePeople warnings={shownWarnings} />
            <PeopleWarnings
              warnings={shownWarnings.filter((w) => w.kind === "cannot-operate-pages")}
              title="can only acknowledge alerts sent to them"
              description="They are alerted and can acknowledge the alerts sent to them, but not others from Home, and they cannot resolve any. Give them the right to respond to on-call alerts to change that."
            />
          </div>
        </EditorSection>

        <EditorSection
          {...editor.sectionProps("alerts")}
          description="A problem that does not alert stays a normal notification. One that gets worse alerts when it reaches the minimum. Alerts raised by a person or an automation always go out."
          summary={alertFilterSummary({ filter: draft }) ?? "Every problem"}
        >
          <div className="grid grid-cols-1 gap-2 sm:max-w-xs">
            <Label htmlFor="ep-min-severity">Minimum severity</Label>
            <Select
              value={draft.minSeverity}
              onValueChange={(next) =>
                update({ minSeverity: AlertMinSeveritySchema.parse(next) })
              }
            >
              <SelectTrigger id="ep-min-severity">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AlertMinSeveritySchema.options.map((severity) => (
                  <SelectItem key={severity} value={severity}>
                    {ALERT_MIN_SEVERITY_LABELS[severity]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div id={policyFieldAnchors.kinds} className="grid grid-cols-1 gap-2">
            <Label>Kinds of problems</Label>
            <SegmentedControl
              ariaLabel="Kinds of problems"
              size="sm"
              value={draft.problemKindIds === null ? "all" : "some"}
              onValueChange={(next) =>
                update({
                  problemKindIds:
                    next === "all" ? null : (baseline.problemKindIds ?? []),
                })
              }
              options={[
                { value: "all", label: "All kinds" },
                { value: "some", label: "Only some" },
              ]}
            />
            {draft.problemKindIds === null ? (
              <p className="text-sm text-muted-foreground">
                Kinds added by plugins you install later alert too.
              </p>
            ) : (
              <KindPicker
                read={kindsRead}
                selected={draft.problemKindIds}
                onChange={(problemKindIds) => update({ problemKindIds })}
              />
            )}
            <FormError>{show(errors.kinds)}</FormError>
          </div>
        </EditorSection>

        <FormError>{saveError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Create escalation policy"
          summary={[describeChain({ draft })]}
          issues={issues}
          dirty={dirty}
          pending={saving}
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
      </EditorBody>
    </PageLayout>
  );
}

const KindPicker: React.FC<{
  read: GatedRead<ProblemKindInfo[]> & { refetch: () => unknown };
  selected: string[];
  onChange: (selected: string[]) => void;
}> = ({ read, selected, onChange }) => {
  if (read.state === "loading" || read.state === "idle") {
    return <Skeleton className="h-24 w-full" />;
  }
  if (read.state === "denied") {
    return (
      <p className="text-sm text-muted-foreground">
        You may not see the kinds of problems, so they stay as they are.
      </p>
    );
  }
  if (read.state === "error") {
    return (
      <QueryErrorState
        compact
        error={read.error}
        resource="the kinds of problems"
        onRetry={() => void read.refetch()}
      />
    );
  }
  return (
    <ul className="divide-y divide-border rounded-md border border-border bg-card">
      {kindChoices({ installed: read.data, selected }).map((kind) => (
        <li key={kind.kindId}>
          <Label className="flex min-w-0 cursor-pointer items-center gap-2 px-3 py-2 font-normal">
            <Checkbox
              checked={selected.includes(kind.kindId)}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? [...selected, kind.kindId]
                    : selected.filter((id) => id !== kind.kindId),
                )
              }
            />
            <span
              className={
                kind.installed
                  ? "min-w-0 break-words"
                  : "min-w-0 break-words text-muted-foreground"
              }
            >
              {kind.label}
            </span>
          </Label>
        </li>
      ))}
    </ul>
  );
};

const DEFAULT_FLOW = "default";

const LevelCard: React.FC<{
  level: LevelDraft;
  index: number;
  /** When this step is alerted, counted from the start: "15 min later". */
  start: string;
  /** The last step has no next one: it starts over or gives up. */
  isLast: boolean;
  repeatCount: number;
  error?: string;
  schedules: ReadonlyArray<{ id: string; name: string }>;
  teams: ReadonlyArray<{ id: string; name: string }>;
  /** The call flows the caller may read; null while loading, failed or denied. */
  flows: ReadonlyArray<{ id: string; name: string; isDefault: boolean }> | null;
  /** Set when the call flows could not be loaded. */
  flowsFailure?: { error: unknown; retry: () => void };
  nameOf: (kind: EscalationTargetKind, id: string) => string;
  onNamePicked: (id: string, name: string) => void;
  onChange: (patch: Partial<LevelDraft>) => void;
  onRemove: () => void;
}> = ({
  level,
  index,
  start,
  isLast,
  repeatCount,
  error,
  schedules,
  teams,
  flows,
  flowsFailure,
  nameOf,
  onNamePicked,
  onChange,
  onRemove,
}) => {
  const [kind, setKind] = useState<EscalationTargetKind>("schedule");
  const prefix = `ep-level-${level.key}`;
  const defaultFlowName = flows?.find((flow) => flow.isDefault)?.name;
  const add = (id: string | undefined) => {
    if (!id || level.targets.some((t) => t.kind === kind && t.id === id))
      return;
    onChange({ targets: [...level.targets, { kind, id }] });
  };
  return (
    <Panel
      id={policyFieldAnchors.level(level.key)}
      padding="lg"
      className="space-y-3"
    >
      <Subheading
        actions={
          <DeleteIconButton
            type="button"
            label={`Remove step ${index + 1}`}
            onClick={onRemove}
          />
        }
      >
        Step {index + 1}
      </Subheading>
      <p className="text-sm text-muted-foreground">{start}</p>
      <div className="grid grid-cols-1 gap-2 sm:max-w-xs">
        <Label htmlFor={`${prefix}-timeout`}>
          {isLast
            ? repeatCount > 0
              ? "Wait this long before starting over"
              : "Wait this long before giving up"
            : `Wait this long before step ${index + 2}`}
        </Label>
        <NumberInput
          id={`${prefix}-timeout`}
          value={level.timeoutMinutes}
          onValueChange={(value) => onChange({ timeoutMinutes: value ?? 15 })}
          min={1}
          max={1440}
          integer
          unit="minutes"
        />
      </div>
      {(flows !== null || flowsFailure) && (
        <div className="grid grid-cols-1 gap-2 sm:max-w-sm">
          <Label htmlFor={`${prefix}-flow`}>Call flow</Label>
          {flows === null ? (
            <QueryErrorState
              compact
              error={flowsFailure?.error}
              resource="the call flows"
              hint="The default call flow is used."
              onRetry={flowsFailure?.retry}
            />
          ) : (
            <Select
              value={level.callFlowId ?? DEFAULT_FLOW}
              onValueChange={(next) =>
                onChange({ callFlowId: next === DEFAULT_FLOW ? null : next })
              }
            >
              <SelectTrigger
                id={`${prefix}-flow`}
                aria-label={`Call flow for step ${index + 1}`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={DEFAULT_FLOW}>
                  {defaultFlowName
                    ? `Use the default call flow (currently ${defaultFlowName})`
                    : "Use the default call flow"}
                </SelectItem>
                {flows.map((flow) => (
                  <SelectItem key={flow.id} value={flow.id}>
                    {flow.name}
                  </SelectItem>
                ))}
                {level.callFlowId &&
                  !flows.some((flow) => flow.id === level.callFlowId) && (
                    <SelectItem value={level.callFlowId}>
                      A call flow you cannot see
                    </SelectItem>
                  )}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-2">
        <Label>Alerts</Label>
        {level.targets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nobody yet. Add a schedule, a person or a team.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {level.targets.map((target) => (
              <li
                key={`${target.kind}:${target.id}`}
                className="flex min-w-0 items-center gap-2 px-3 py-1.5 text-sm"
              >
                <span className="w-16 shrink-0 text-xs text-muted-foreground">
                  {TARGET_KIND_LABELS[target.kind]}
                </span>
                <span className="min-w-0 flex-1 break-words">
                  {nameOf(target.kind, target.id)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  aria-label={`Remove ${nameOf(target.kind, target.id)}`}
                  onClick={() =>
                    onChange({
                      targets: level.targets.filter(
                        (t) => !(t.kind === target.kind && t.id === target.id),
                      ),
                    })
                  }
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <SegmentedControl
          ariaLabel={`Who to add to step ${index + 1}`}
          size="sm"
          value={kind}
          onValueChange={setKind}
          options={[
            { value: "schedule", label: "Schedule" },
            { value: "user", label: "Person" },
            { value: "team", label: "Team" },
          ]}
        />
        {kind === "user" ? (
          <UserPicker
            aria-label={`Add a person to step ${index + 1}`}
            value={null}
            excludeIds={
              new Set(
                level.targets.filter((t) => t.kind === "user").map((t) => t.id),
              )
            }
            onChange={(userId, name) => {
              if (!userId) return;
              if (name) onNamePicked(userId, name);
              add(userId);
            }}
          />
        ) : (
          <Select value="" onValueChange={add}>
            <SelectTrigger aria-label={`Add a ${kind} to step ${index + 1}`}>
              <SelectValue placeholder={`Add a ${kind}`} />
            </SelectTrigger>
            <SelectContent>
              {(kind === "schedule" ? schedules : teams).map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <FormError>{error}</FormError>
    </Panel>
  );
};

export const PolicyEditorPage = wrapInSuspense(PolicyEditorPageContent);

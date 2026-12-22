import React, { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AlertTriangle, ListOrdered, Plus, Trash2, X } from "lucide-react";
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
  type EscalationPolicyDetail,
  type EscalationTargetKind,
  type PolicyWarning,
} from "@checkstack/oncall-common";
import { AuthApi } from "@checkstack/auth-common";
import { VoiceApi } from "@checkstack/voice-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  EditorBody,
  EditorSaveBar,
  EditorSection,
  EmptyState,
  FormError,
  IconButton,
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
import { UserPicker } from "../components/UserPicker";
import {
  TARGET_KIND_LABELS,
  derivePolicyErrors,
  describeChain,
  draftFromPolicy,
  isPolicyDraftDirty,
  levelInputsFromDraft,
  newLevelDraft,
  newPolicyDraft,
  policyFieldAnchors,
  policyIssues,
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
    { enabled: !!policyId, gcTime: 0 },
  );
  const policy = readyData(read) ?? undefined;
  useBreadcrumbLabel({
    routeId: oncallRoutes.routes.policyEdit.id,
    label: policy?.name,
  });

  if (!policyId) return <PolicyEditorForm mode="create" />;
  if (read.state === "loading") {
    return (
      <PageLayout title="Escalation policy" loading>
        <div />
      </PageLayout>
    );
  }
  if (read.state === "error") {
    return (
      <PageLayout title="Escalation policy">
        <QueryErrorState
          error={read.error}
          resource="the policy"
          onRetry={() => void read.refetch()}
        />
      </PageLayout>
    );
  }
  if (read.state === "denied") {
    return (
      <PageLayout title="Escalation policy" allowed={false}>
        <div />
      </PageLayout>
    );
  }
  if (!policy) {
    return (
      <PageLayout title="Policy not found">
        <EmptyState
          icon={<ListOrdered className="size-10" />}
          title="Policy not found"
          description="It may have been deleted."
        />
      </PageLayout>
    );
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

  const [baseline] = useState<PolicyDraft>(() =>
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
    toast: { ok: "Policy created", fail: "Failed to create the policy" },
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
    toast: { ok: "Policy saved", fail: "Failed to save the policy" },
    gateInput: { id: policy?.id ?? "" },
    onSuccess: (saved) => {
      setSavedWarnings(saved.warnings);
      guard.markSaved();
    },
  });
  const gate = mode === "create" ? createMutation : updateMutation;
  const saving = createMutation.isPending || updateMutation.isPending;

  const errors = derivePolicyErrors({ draft });
  const issues = policyIssues({ errors, draft });

  // Who the chain reaches that cannot acknowledge beyond their own pages. A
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
        { id: "levels", title: "Levels" },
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
  const show = <T,>(value: T | undefined): T | undefined =>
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
    const levels = levelInputsFromDraft({ draft });
    if (policy) {
      updateMutation.mutate({
        id: policy.id,
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        repeatCount: draft.repeatCount,
        levels,
      });
      return;
    }
    createMutation.mutate({
      name: draft.name.trim(),
      description: draft.description.trim() || undefined,
      repeatCount: draft.repeatCount,
      levels,
      teamId: draft.ownerTeamId ?? undefined,
    });
  };
  useSaveShortcut({ onSave: save, enabled: gate.allowed });

  const cancel = async () => {
    if (!(await guard.confirmDiscard())) return;
    guard.markSaved();
    void navigate(listHref);
  };

  const saveFailure = createMutation.error ?? updateMutation.error;
  const saveError =
    saveFailure && submitAttempted && !ownerTeamError
      ? extractErrorMessage(saveFailure, "Could not save.")
      : undefined;
  const nameError = show(errors.name);

  return (
    <PageLayout
      title={mode === "create" ? "New escalation policy" : "Escalation policy"}
      subtitle={
        mode === "create"
          ? "Decide who is reached first, and who next when nobody answers."
          : policy?.name
      }
      maxWidth="full"
      allowed={gate.allowed}
      loading={gate.accessLoading}
    >
      <EditorBody index={editor.indexProps}>
        <EditorSection
          {...editor.sectionProps("general")}
          description="A name people recognize, and whether the whole chain runs again when nobody answers."
          summary={`${draft.name.trim() || "No name yet"} - ${describeChain({ draft })}`}
        >
          <div className="grid gap-2">
            <Label htmlFor={policyFieldAnchors.name} required>
              Name
            </Label>
            <Input
              id={policyFieldAnchors.name}
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              onBlur={() => setTouched(true)}
              placeholder="Production incidents"
              autoFocus={mode === "create"}
              aria-invalid={nameError ? true : undefined}
            />
            <FormError>{nameError}</FormError>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ep-description">Description</Label>
            <Input
              id="ep-description"
              value={draft.description}
              onChange={(event) => update({ description: event.target.value })}
            />
          </div>
          <div className="grid gap-2 sm:max-w-xs">
            <Label htmlFor="ep-repeat">Repeat the whole chain</Label>
            <NumberInput
              id="ep-repeat"
              value={draft.repeatCount}
              onChange={(value) => update({ repeatCount: value ?? 0 })}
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
          description="Level 1 is reached first. If nobody acknowledges within its wait, the next level is reached too."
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
              Add level
            </Button>
          }
        >
          <div id={policyFieldAnchors.levels} className="space-y-3">
            {draft.levels.map((level, index) => (
              <LevelCard
                key={level.key}
                level={level}
                index={index}
                isLast={index === draft.levels.length - 1}
                repeatCount={draft.repeatCount}
                error={show(errors.level[level.key])}
                schedules={schedules ?? []}
                teams={teams ?? []}
                flows={
                  flowsRead.state === "ready" ? flowsRead.data.flows : null
                }
                flowsFailed={flowsRead.state === "error"}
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
            {shownWarnings.length > 0 && (
              <Alert variant="warning" role="status">
                <AlertIcon>
                  <AlertTriangle />
                </AlertIcon>
                <AlertContent>
                <AlertTitle>
                  {shownWarnings.length === 1
                    ? "One person cannot acknowledge beyond their own pages"
                    : `${shownWarnings.length} people cannot acknowledge beyond their own pages`}
                </AlertTitle>
                <AlertDescription>
                  They are paged and can acknowledge each page they are paged
                  on, but not from Home triage, and they cannot resolve pages.
                  Give them the page operate permission to change that.
                </AlertDescription>
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {shownWarnings.map((warning) => (
                    <li key={warning.userId}>
                      {warning.name ?? "Unknown person"}
                    </li>
                  ))}
                </ul>
                </AlertContent>
              </Alert>
            )}
          </div>
        </EditorSection>

        <FormError>{saveError}</FormError>

        <EditorSaveBar
          mode={mode}
          createLabel="Create policy"
          saveLabel="Save changes"
          summary={[describeChain({ draft })]}
          issues={issues}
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
              Back to all policies
            </Link>
          </p>
        )}
      </EditorBody>
    </PageLayout>
  );
}

const DEFAULT_FLOW = "default";

const LevelCard: React.FC<{
  level: LevelDraft;
  index: number;
  /** The last level has no next level: it repeats the chain or gives up. */
  isLast: boolean;
  repeatCount: number;
  error?: string;
  schedules: ReadonlyArray<{ id: string; name: string }>;
  teams: ReadonlyArray<{ id: string; name: string }>;
  /** The call flows the caller may read; null while loading, failed or denied. */
  flows: ReadonlyArray<{ id: string; name: string; isDefault: boolean }> | null;
  flowsFailed: boolean;
  nameOf: (kind: EscalationTargetKind, id: string) => string;
  onNamePicked: (id: string, name: string) => void;
  onChange: (patch: Partial<LevelDraft>) => void;
  onRemove: () => void;
}> = ({
  level,
  index,
  isLast,
  repeatCount,
  error,
  schedules,
  teams,
  flows,
  flowsFailed,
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
          <IconButton
            type="button"
            label={`Remove level ${index + 1}`}
            icon={<Trash2 />}
            size="md"
            onClick={onRemove}
          />
        }
      >
        Level {index + 1}
      </Subheading>
      <div className="grid gap-2 sm:max-w-xs">
        <Label htmlFor={`${prefix}-timeout`}>
          {isLast
            ? repeatCount > 0
              ? "Wait this long before starting over"
              : "Wait this long before giving up"
            : `Wait this long before level ${index + 2}`}
        </Label>
        <NumberInput
          id={`${prefix}-timeout`}
          value={level.timeoutMinutes}
          onChange={(value) => onChange({ timeoutMinutes: value ?? 15 })}
          min={1}
          max={1440}
          integer
          unit="minutes"
        />
      </div>
      {(flows !== null || flowsFailed) && (
        <div className="grid gap-2 sm:max-w-sm">
          <Label htmlFor={`${prefix}-flow`}>Call flow</Label>
          {flows === null ? (
            <p className="text-sm text-muted-foreground">
              The call flows could not be loaded. The default call flow is used.
            </p>
          ) : (
            <Select
              value={level.callFlowId ?? DEFAULT_FLOW}
              onValueChange={(next) =>
                onChange({ callFlowId: next === DEFAULT_FLOW ? null : next })
              }
            >
              <SelectTrigger
                id={`${prefix}-flow`}
                aria-label={`Call flow for level ${index + 1}`}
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
      <div className="grid gap-2">
        <Label>Reaches</Label>
        {level.targets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nobody yet. Add a schedule, a person or a team.
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {level.targets.map((target) => (
              <li
                key={`${target.kind}:${target.id}`}
                className="flex min-w-0 items-center gap-2 px-3 py-1.5 text-sm"
              >
                <span className="w-16 shrink-0 text-xs text-muted-foreground">
                  {TARGET_KIND_LABELS[target.kind]}
                </span>
                <span className="flex-1 truncate">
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
          ariaLabel={`Kind of target for level ${index + 1}`}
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
            aria-label={`Add a person to level ${index + 1}`}
            value={undefined}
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
            <SelectTrigger aria-label={`Add a ${kind} to level ${index + 1}`}>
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

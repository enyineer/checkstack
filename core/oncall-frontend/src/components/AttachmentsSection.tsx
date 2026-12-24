import React, { useMemo, useState } from "react";
import { userFacingErrorText, doneText } from "@checkstack/common";
import {
  QueryErrorState,
  Button,
  DeleteIconButton,
  FormError,
  Input,
  Label,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  QueryBoundary,
  FormGrid,
  FormRow,
  Panel,
} from "@checkstack/ui";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { ScopedResourcePicker } from "@checkstack/auth-frontend";
import { AuthApi } from "@checkstack/auth-common";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  oncallAccess,
  oncallResourceTypes,
  type Attachment,
  type AttachmentTargetKind,
} from "@checkstack/oncall-common";
import { OncallApi } from "../api";

const KIND_LABELS: Record<AttachmentTargetKind, string> = {
  system: "System",
  group: "Group",
  team: "Team",
};
const NO_POLICY = "none";
const NO_SECRET = "none";

/**
 * Where a schedule answers "who is on call": systems, groups and teams. A
 * system's own attachment wins over its groups', which win over the team that
 * owns it. Adding and removing apply right away.
 */
export const AttachmentsSection: React.FC<{
  scheduleId: string;
  /** The schedule's provider can raise alerts, so a service key may be named. */
  canRaiseAlerts?: boolean;
}> = ({ scheduleId, canRaiseAlerts = false }) => {
  const client = usePluginClient(OncallApi);
  const catalogClient = usePluginClient(CatalogApi);
  const authClient = usePluginClient(AuthApi);

  const attachmentsRead = client.listAttachmentsForSchedule.useGatedQuery({
    scheduleId,
  });
  // Names only label rows: a failed or denied read falls back to the id.
  const systems = readyData(catalogClient.listSystems.useGatedQuery({}));
  const groups = readyData(catalogClient.listGroups.useGatedQuery({}));
  const teams = readyData(authClient.getTeams.useGatedQuery());
  const policies = readyData(client.listPolicies.useGatedQuery());
  // Only the secrets THIS caller may use as a service key (the save is checked
  // against the same rule), so the picker never offers one that gets refused.
  const usableSecretsRead = client.listUsableServiceSecrets.useGatedQuery();
  const usableSecrets = readyData(usableSecretsRead) ?? [];

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of systems?.systems ?? []) map.set(`system:${s.id}`, s.name);
    for (const g of groups ?? []) map.set(`group:${g.id}`, g.name);
    for (const t of teams ?? []) map.set(`team:${t.id}`, t.name);
    return map;
  }, [systems, groups, teams]);
  const policyName = (id: string | null): string | undefined =>
    id
      ? (policies?.find((p) => p.id === id)?.name ?? "Unknown policy")
      : undefined;

  // Detaching needs the same right as attaching: manage on the system or group
  // (team-scoped managers included), or on this schedule for a team.
  const accessApi = useApi(accessApiRef);
  const attached = readyData(attachmentsRead) ?? [];
  const idsOf = (target: AttachmentTargetKind): string[] =>
    attached.filter((a) => a.targetKind === target).map((a) => a.targetId);
  const systemAccess = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: idsOf("system"),
  });
  const groupAccess = accessApi.useResourceAccess({
    accessRule: catalogAccess.group.manage,
    objectType: catalogResourceTypes.group,
    resourceIds: idsOf("group"),
  });
  const scheduleAccess = accessApi.useResourceAccess({
    accessRule: oncallAccess.schedule.manage,
    objectType: oncallResourceTypes.schedule,
    resourceIds: [scheduleId],
  });
  const canDetach = (attachment: Attachment): boolean =>
    attachment.targetKind === "system"
      ? systemAccess.canAccess(attachment.targetId)
      : attachment.targetKind === "group"
        ? groupAccess.canAccess(attachment.targetId)
        : scheduleAccess.canAccess(scheduleId);

  const [kind, setKind] = useState<AttachmentTargetKind>("system");
  const [targetId, setTargetId] = useState<string | null>(null);
  const [policyId, setPolicyId] = useState<string | null>(null);
  const [serviceSecret, setServiceSecret] = useState<string | null>(null);
  const [priority, setPriority] = useState("");
  const [escalationTarget, setEscalationTarget] = useState("");

  const done = () => {
    setTargetId(null);
    setPolicyId(null);
    setServiceSecret(null);
    setPriority("");
    setEscalationTarget("");
  };
  const toast = { ok: doneText({ thing: "Schedule", done: "added" }), fail: "Could not add the schedule" };
  const setSystem = client.setSystemAttachment.useGatedMutation({
    toast,
    gateInput: { systemId: targetId ?? "" },
    onSuccess: done,
  });
  const setGroup = client.setGroupAttachment.useGatedMutation({
    toast,
    gateInput: { groupId: targetId ?? "" },
    onSuccess: done,
  });
  const setTeam = client.setTeamAttachment.useGatedMutation({
    toast,
    gateInput: { scheduleId },
    onSuccess: done,
  });
  const removeToast = { ok: doneText({ thing: "Schedule", done: "removed" }), fail: "Could not remove the schedule" };
  const removeSystem = client.removeSystemAttachment.useGatedMutation({
    toast: removeToast,
    gateInput: { systemId: "" },
  });
  const removeGroup = client.removeGroupAttachment.useGatedMutation({
    toast: removeToast,
    gateInput: { groupId: "" },
  });
  const removeTeam = client.removeTeamAttachment.useGatedMutation({
    toast: removeToast,
    gateInput: { scheduleId },
  });

  const active =
    kind === "system" ? setSystem : kind === "group" ? setGroup : setTeam;
  const mutationError = active.error
    ? userFacingErrorText({
        error: active.error,
        fallback: "Could not add the schedule.",
      })
    : undefined;

  const attach = () => {
    if (!targetId) return;
    const common = {
      scheduleId,
      policyId,
      externalServiceSecret: canRaiseAlerts ? serviceSecret : null,
      externalPriority:
        canRaiseAlerts && serviceSecret ? priority.trim() || null : null,
      externalEscalationTarget:
        canRaiseAlerts && serviceSecret
          ? escalationTarget.trim() || null
          : null,
    };
    if (kind === "system") setSystem.mutate({ systemId: targetId, ...common });
    else if (kind === "group")
      setGroup.mutate({ groupId: targetId, ...common });
    else setTeam.mutate({ teamId: targetId, ...common });
  };
  const detach = (attachment: Attachment) => {
    if (attachment.targetKind === "system") {
      removeSystem.mutate({ systemId: attachment.targetId });
    } else if (attachment.targetKind === "group") {
      removeGroup.mutate({ groupId: attachment.targetId });
    } else {
      removeTeam.mutate({ teamId: attachment.targetId, scheduleId });
    }
  };

  return (
    <div className="space-y-4">
      <QueryBoundary
        query={attachmentsRead}
        resource="where the schedule is used"
        kind="table"
      >
        {(attachments) =>
          attachments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Not used anywhere yet. Add a system, a group or a team, so
              Checkstack knows who to alert for it.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border bg-card">
              {attachments.map((attachment) => {
                const name =
                  names.get(
                    `${attachment.targetKind}:${attachment.targetId}`,
                  ) ?? "Hidden or deleted";
                const policy = policyName(attachment.policyId);
                return (
                  <li
                    key={attachment.id}
                    className="flex min-w-0 items-center gap-3 px-3 py-2 text-sm"
                  >
                    <span className="w-14 shrink-0 text-xs text-muted-foreground">
                      {KIND_LABELS[attachment.targetKind]}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{name}</div>
                      {(policy || attachment.hasServiceSecret) && (
                        <div className="truncate text-xs text-muted-foreground">
                          {[
                            policy && `Escalation policy: ${policy}`,
                            attachment.hasServiceSecret &&
                              "Alerts are also sent to the other tool",
                          ]
                            .filter(Boolean)
                            .join(". ")}
                        </div>
                      )}
                    </div>
                    {canDetach(attachment) && (
                      <DeleteIconButton
                        type="button"
                        size="sm"
                        label={`Remove ${name}`}
                        onClick={() => detach(attachment)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryBoundary>

      <Panel padding="lg" className="space-y-3">
        <SegmentedControl
          ariaLabel="Use it for"
          value={kind}
          onValueChange={(next) => {
            setKind(next);
            setTargetId(null);
          }}
          options={[
            { value: "system", label: "System" },
            { value: "group", label: "Group" },
            { value: "team", label: "Team" },
          ]}
        />
        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor="oc-attach-target" required>
            {KIND_LABELS[kind]}
          </Label>
          {kind === "team" ? (
            <Select value={targetId ?? null} onValueChange={setTargetId}>
              <SelectTrigger id="oc-attach-target" aria-label="Team">
                <SelectValue placeholder="Choose a team" />
              </SelectTrigger>
              <SelectContent>
                {(teams ?? []).map((team) => (
                  <SelectItem key={team.id} value={team.id}>
                    {team.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <ScopedResourcePicker
              id="oc-attach-target"
              resourceType={
                kind === "system"
                  ? catalogResourceTypes.system
                  : catalogResourceTypes.group
              }
              action="manage"
              noun={kind}
              value={targetId}
              onValueChange={setTargetId}
            />
          )}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <Label htmlFor="oc-attach-policy" optional>Escalation policy</Label>
          <Select
            value={policyId ?? NO_POLICY}
            onValueChange={(next) =>
              setPolicyId(next === NO_POLICY ? null : next)
            }
          >
            <SelectTrigger id="oc-attach-policy" aria-label="Escalation policy">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_POLICY}>None, only the people on this schedule</SelectItem>
              {(policies ?? []).map((policy) => (
                <SelectItem key={policy.id} value={policy.id}>
                  {policy.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canRaiseAlerts && (
          <div className="grid grid-cols-1 gap-2">
            <Label htmlFor="oc-attach-secret" optional>
              Alert service key
            </Label>
            <Select
              value={serviceSecret ?? NO_SECRET}
              onValueChange={(next) =>
                setServiceSecret(next === NO_SECRET ? null : next)
              }
            >
              <SelectTrigger
                id="oc-attach-secret"
                aria-label="Alert service key"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SECRET}>Do not send alerts there</SelectItem>
                {usableSecrets.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {usableSecretsRead.state === "error" ? (
              <QueryErrorState
                compact
                className="text-xs"
                error={usableSecretsRead.error}
                resource="the secrets you may use"
                onRetry={() => void usableSecretsRead.refetch()}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                {usableSecrets.length === 0
                  ? "You may not use any secret as a service key. Ask an administrator for the right to use secrets."
                  : "On-call alerts are also sent to the tool this schedule comes from, with this secret as the service key, and closed there too."}
              </p>
            )}
          </div>
        )}
        {canRaiseAlerts && serviceSecret && (
          <FormGrid>
            <FormRow label="Alert priority" optional htmlFor="oc-attach-priority">
              <Input
                id="oc-attach-priority"
                value={priority}
                maxLength={100}
                placeholder="For example P1"
                onChange={(event) => setPriority(event.target.value)}
              />
            </FormRow>
            <FormRow label="Escalate to" optional htmlFor="oc-attach-escalation">
              <Input
                id="oc-attach-escalation"
                value={escalationTarget}
                maxLength={200}
                placeholder="Policy or team in the other tool"
                onChange={(event) => setEscalationTarget(event.target.value)}
              />
            </FormRow>
          </FormGrid>
        )}
        <FormError>{mutationError}</FormError>
        <Button
          type="button"
          onClick={attach}
          disabled={!targetId || active.isPending || !active.allowed}
        >
          Add
        </Button>
        {!active.allowed && !active.accessLoading && targetId && (
          <p className="text-xs text-muted-foreground">
            You cannot change this {kind}, so you cannot use a schedule for it.
          </p>
        )}
      </Panel>
    </div>
  );
};

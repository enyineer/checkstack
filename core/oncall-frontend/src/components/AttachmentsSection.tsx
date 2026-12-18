import React, { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { extractErrorMessage } from "@checkstack/common";
import {
  Button,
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
  LoadingSpinner,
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
  const [targetId, setTargetId] = useState<string | undefined>();
  const [policyId, setPolicyId] = useState<string | null>(null);
  const [serviceSecret, setServiceSecret] = useState<string | null>(null);
  const [priority, setPriority] = useState("");
  const [escalationTarget, setEscalationTarget] = useState("");

  const done = () => {
    setTargetId(undefined);
    setPolicyId(null);
    setServiceSecret(null);
    setPriority("");
    setEscalationTarget("");
  };
  const toast = { ok: "Attached", fail: "Failed to attach" };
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
  const removeToast = { ok: "Detached", fail: "Failed to detach" };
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
    ? extractErrorMessage(active.error, "Could not attach the schedule.")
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
        resource="attachments"
        loading={
          <div className="flex justify-center p-4">
            <LoadingSpinner />
          </div>
        }
      >
        {(attachments) =>
          attachments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Not attached anywhere yet. Attach it to a system, a group or a
              team so their pages show who is on call.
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
                    className="flex items-center gap-3 px-3 py-2 text-sm"
                  >
                    <span className="w-16 text-xs text-muted-foreground">
                      {KIND_LABELS[attachment.targetKind]}
                    </span>
                    <span className="flex-1 truncate font-medium">{name}</span>
                    {policy && (
                      <span className="text-xs text-muted-foreground">
                        Policy: {policy}
                      </span>
                    )}
                    {attachment.hasServiceSecret && (
                      <span className="text-xs text-muted-foreground">
                        Alert hand-off on
                      </span>
                    )}
                    {canDetach(attachment) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Detach ${name}`}
                        onClick={() => detach(attachment)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryBoundary>

      <div className="space-y-3 rounded-md border border-border bg-card p-4">
        <SegmentedControl
          ariaLabel="Attach to"
          value={kind}
          onValueChange={(next) => {
            setKind(next);
            setTargetId(undefined);
          }}
          options={[
            { value: "system", label: "System" },
            { value: "group", label: "Group" },
            { value: "team", label: "Team" },
          ]}
        />
        <div className="grid gap-2">
          <Label htmlFor="oc-attach-target" required>
            {KIND_LABELS[kind]}
          </Label>
          {kind === "team" ? (
            <Select value={targetId ?? ""} onValueChange={setTargetId}>
              <SelectTrigger id="oc-attach-target" aria-label="Team">
                <SelectValue placeholder="Pick a team" />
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
              onChange={setTargetId}
            />
          )}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="oc-attach-policy">Escalation policy (optional)</Label>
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
              <SelectItem value={NO_POLICY}>This schedule only</SelectItem>
              {(policies ?? []).map((policy) => (
                <SelectItem key={policy.id} value={policy.id}>
                  {policy.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canRaiseAlerts && (
          <div className="grid gap-2">
            <Label htmlFor="oc-attach-secret">
              Alert service key (optional)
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
                <SelectItem value={NO_SECRET}>No alert hand-off</SelectItem>
                {usableSecrets.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {usableSecretsRead.state === "error"
                ? "The list of secrets you may use could not be loaded."
                : usableSecrets.length === 0
                  ? "You may not use any secret as a service key. Ask an administrator for the secret use permission."
                  : "Pages for the target are also raised in the schedule's provider with this secret as the service key, and closed with the page."}
            </p>
          </div>
        )}
        {canRaiseAlerts && serviceSecret && (
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="oc-attach-priority">
                Alert priority (optional)
              </Label>
              <Input
                id="oc-attach-priority"
                value={priority}
                maxLength={100}
                placeholder="For example P1"
                onChange={(event) => setPriority(event.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="oc-attach-escalation">
                Escalation target (optional)
              </Label>
              <Input
                id="oc-attach-escalation"
                value={escalationTarget}
                maxLength={200}
                placeholder="Policy or team in the provider"
                onChange={(event) => setEscalationTarget(event.target.value)}
              />
            </div>
          </div>
        )}
        <FormError>{mutationError}</FormError>
        <Button
          type="button"
          onClick={attach}
          disabled={!targetId || active.isPending || !active.allowed}
        >
          Attach
        </Button>
        {!active.allowed && !active.accessLoading && targetId && (
          <p className="text-xs text-muted-foreground">
            You cannot manage this {kind}, so you cannot attach a schedule to
            it.
          </p>
        )}
      </div>
    </div>
  );
};

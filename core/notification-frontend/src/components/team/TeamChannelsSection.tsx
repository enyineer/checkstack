import { useMemo, useState } from "react";
import { Link } from "react-router";
import { BellOff, Hash, Pencil, Plus, Send, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmationModal,
  DynamicForm,
  Input,
  Label,
  LoadingSpinner,
  MarkdownBlock,
  QueryErrorState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TimeOfDayInput,
  Toggle,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import type { TeamDetailSectionContext } from "@checkstack/auth-frontend";
import {
  NotificationApi,
  type DeliveryMode,
  type TeamChannel,
  type TeamChannelCodeResult,
  type TeamChannelSchedule,
} from "@checkstack/notification-common";
import {
  codeResultMessage,
  confirmFailureMessage,
  describePending,
  describeTeamSchedule,
  editPatch,
  mergePickedAddress,
  teamChannelStatus,
  toEditDraft,
  validateEditDraft,
  type TeamChannelEditDraft,
} from "./teamChannels.logic";
import { listTimeZones, MODE_LABEL } from "../deliverySchedule.logic";

const MODES: DeliveryMode[] = ["instant", "hourly", "daily"];

/**
 * A team page section (Settings > Teams and access > a team): the team's
 * shared notification channels and what the team follows. Managers and
 * notification admins edit them; the team's other members see them read-only
 * (`getTeamChannelAccess`); everyone else gets nothing, as the backend refuses
 * them too.
 */
export function TeamChannelsSection({ teamId, teamName }: TeamDetailSectionContext) {
  const client = usePluginClient(NotificationApi);
  const access = client.getTeamChannelAccess.useGatedQuery({ teamId });
  if (access.state === "error") {
    return (
      <QueryErrorState
        error={access.error}
        resource="the team's channels"
        onRetry={() => void access.refetch()}
      />
    );
  }
  if (access.state !== "ready" || !access.data.canView) return null;
  const readOnly = !access.data.canManage;
  return (
    <>
      <TeamChannelsCard teamId={teamId} teamName={teamName} readOnly={readOnly} />
      <TeamFollowsCard teamId={teamId} readOnly={readOnly} />
    </>
  );
}

function TeamChannelsCard({
  teamId,
  teamName,
  readOnly,
}: {
  teamId: string;
  teamName: string;
  readOnly: boolean;
}) {
  const client = usePluginClient(NotificationApi);
  const channels = client.listTeamChannels.useGatedQuery({ teamId });
  const [adding, setAdding] = useState(false);
  const [codeFor, setCodeFor] = useState<{ id: string; challengeId?: string; note?: string }>();

  const onCodeSent = ({ id, result }: { id: string; result: TeamChannelCodeResult }) => {
    const { message } = codeResultMessage(result);
    setCodeFor({
      id,
      challengeId: result.status === "sent" ? result.challengeId : undefined,
      note: message,
    });
  };

  return (
    <Card className="bg-card">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Hash className="h-4 w-4" aria-hidden />
          Channels
        </CardTitle>
        {!adding && !readOnly && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            Add channel
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Shared destinations for {teamName}: a Slack, Discord or Telegram channel, a webhook or a
          shared mailbox. Everyone in the channel sees the alerts this team can see. Each channel
          delivers instantly or as an hourly or daily digest, with its own quiet hours.
          {readOnly && " Only the team's managers can change them."}
        </p>

        {adding && (
          <AddTeamChannelForm
            teamId={teamId}
            onCancel={() => setAdding(false)}
            onCreated={({ id, result }) => {
              setAdding(false);
              onCodeSent({ id, result });
            }}
          />
        )}

        {channels.state === "denied" || channels.state === "idle" ? null : channels.state ===
          "loading" ? (
          <LoadingSpinner />
        ) : channels.state === "error" ? (
          <QueryErrorState
            error={channels.error}
            resource="the team's channels"
            onRetry={() => void channels.refetch()}
          />
        ) : channels.data.length === 0 ? (
          !adding && (
            <p className="text-sm text-muted-foreground">
              {readOnly
                ? "This team has no channels yet."
                : "This team has no channels yet. Add one to send the team's alerts to a shared place."}
            </p>
          )
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {channels.data.map((channel) => (
              <TeamChannelRow
                key={channel.id}
                teamId={teamId}
                readOnly={readOnly}
                channel={channel}
                code={codeFor?.id === channel.id ? codeFor : undefined}
                onCodeSent={(result) => onCodeSent({ id: channel.id, result })}
                onVerified={() => setCodeFor(undefined)}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function TeamChannelRow({
  teamId,
  readOnly,
  channel,
  code,
  onCodeSent,
  onVerified,
}: {
  teamId: string;
  readOnly: boolean;
  channel: TeamChannel;
  code?: { challengeId?: string; note?: string };
  onCodeSent: (result: TeamChannelCodeResult) => void;
  onVerified: () => void;
}) {
  const client = usePluginClient(NotificationApi);
  const status = teamChannelStatus(channel);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();

  const update = client.updateTeamChannel.useMutation({
    toast: { fail: "Could not change the channel" },
  });
  const remove = client.deleteTeamChannel.useMutation({
    toast: { ok: "Channel removed", fail: "Could not remove the channel" },
  });
  const send = client.sendTeamChannelCode.useMutation({
    toast: { fail: "Could not send a code" },
  });
  const confirm = client.confirmTeamChannel.useMutation({
    toast: { fail: "Could not check the code" },
  });

  const sendCode = async () => {
    setError(undefined);
    setTyped("");
    onCodeSent(await send.mutateAsync({ id: channel.id }));
  };

  const submitCode = async () => {
    if (!code?.challengeId) return;
    const result = await confirm.mutateAsync({
      id: channel.id,
      challengeId: code.challengeId,
      code: typed.trim(),
    });
    if (result.ok) {
      setError(undefined);
      onVerified();
    } else {
      setError(confirmFailureMessage(result));
    }
  };

  const badgeVariant =
    status.kind === "active" ? "outline" : status.kind === "off" ? "secondary" : "destructive";
  const pending = describePending(channel.pendingCount);

  return (
    <li className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{channel.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {channel.strategyDisplayName} · {channel.destination}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {describeTeamSchedule(channel.schedule)}
            {pending && ` · ${pending}`}
          </p>
        </div>
        <Badge variant={badgeVariant} title={status.hint}>
          {status.label}
        </Badge>
        {!readOnly && channel.verified && (
          <Toggle
            checked={channel.enabled}
            disabled={update.isPending || !channel.strategyAvailable}
            onCheckedChange={(enabled) => update.mutate({ id: channel.id, enabled })}
            aria-label={`Deliver to ${channel.name}`}
          />
        )}
        {!readOnly && !channel.verified && channel.strategyAvailable && (
          <Button size="sm" variant="secondary" disabled={send.isPending} onClick={() => void sendCode()}>
            <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {code ? "Send again" : "Send code"}
          </Button>
        )}
        {!readOnly && (
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Edit ${channel.name}`}
              disabled={!channel.strategyAvailable}
              onClick={() => setEditing((open) => !open)}
            >
              <Pencil className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove ${channel.name}`}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{status.hint}</p>

      {editing && (
        <EditTeamChannelForm
          teamId={teamId}
          channel={channel}
          onClose={() => setEditing(false)}
          onCodeSent={(result) => {
            setEditing(false);
            setError(undefined);
            setTyped("");
            onCodeSent(result);
          }}
        />
      )}

      {!readOnly && !channel.verified && code && (
        <div className="space-y-2 rounded-md border border-border bg-surface-inset p-3">
          {code.note && <p className="text-xs text-muted-foreground">{code.note}</p>}
          {code.challengeId && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void submitCode();
              }}
            >
              <Input
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                aria-label={`Code for ${channel.name}`}
                className="w-40"
              />
              <Button size="sm" type="submit" disabled={confirm.isPending || typed.trim() === ""}>
                Verify
              </Button>
            </form>
          )}
          {error && <p className="text-xs text-status-down-text">{error}</p>}
        </div>
      )}

      <ConfirmationModal
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          remove.mutate({ id: channel.id });
          setConfirmDelete(false);
        }}
        title="Remove channel"
        message={`${channel.name} stops receiving the team's alerts. What the team follows stays.`}
        confirmText="Remove"
        variant="danger"
        isLoading={remove.isPending}
      />
    </li>
  );
}

function AddTeamChannelForm({
  teamId,
  onCancel,
  onCreated,
}: {
  teamId: string;
  onCancel: () => void;
  onCreated: (args: { id: string; result: TeamChannelCodeResult }) => void;
}) {
  const client = usePluginClient(NotificationApi);
  const strategiesRead = client.listTeamChannelStrategies.useGatedQuery({ teamId });
  const strategies = readyData(strategiesRead);
  const [strategyId, setStrategyId] = useState<string>();
  const [name, setName] = useState("");
  const [address, setAddress] = useState<Record<string, unknown>>({});
  const [valid, setValid] = useState(false);
  const [query, setQuery] = useState("");

  const strategy = useMemo(
    () => (strategies ?? []).find((s) => s.qualifiedId === strategyId),
    [strategies, strategyId],
  );
  // Picker options: an unreadable search leaves the address to type in.
  const searchOptions = readyData(
    client.searchTeamDestinations.useGatedQuery(
      { teamId, strategyQualifiedId: strategyId ?? "", query },
      { enabled: strategy?.supportsSearch === true },
    ),
  );
  const create = client.createTeamChannel.useMutation({
    toast: { fail: "Could not add the channel" },
  });

  const submit = async () => {
    if (!strategyId) return;
    const created = await create.mutateAsync({
      teamId,
      strategyQualifiedId: strategyId,
      name: name.trim(),
      address,
    });
    onCreated({ id: created.id, result: created.code });
  };

  if (strategiesRead.state === "loading") return <LoadingSpinner />;
  if (strategiesRead.state === "error" || strategiesRead.state === "denied") {
    return (
      <div className="space-y-2">
        <QueryErrorState
          error={
            strategiesRead.state === "error"
              ? strategiesRead.error
              : new Error("You are not allowed to list the team channel types.")
          }
          resource="the channel types"
          onRetry={() => void strategiesRead.refetch()}
        />
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Close
        </Button>
      </div>
    );
  }
  if ((strategies ?? []).length === 0) {
    return (
      <div className="rounded-md border border-border bg-surface-inset p-3 text-sm text-muted-foreground">
        No delivery channel that serves teams is turned on. Ask an admin to set one up under
        Notifications.
        <div className="mt-2">
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Close
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-3 rounded-md border border-border bg-surface-inset p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Type</span>
          <Select
            value={strategyId ?? ""}
            onValueChange={(id) => {
              setStrategyId(id);
              setAddress({});
              setQuery("");
            }}
          >
            <SelectTrigger aria-label="Channel type">
              <SelectValue placeholder="Choose a channel type" />
            </SelectTrigger>
            <SelectContent>
              {(strategies ?? []).map((s) => (
                <SelectItem key={s.qualifiedId} value={s.qualifiedId}>
                  {s.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">Name</span>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="#payments-alerts"
            maxLength={100}
          />
        </label>
      </div>

      {strategy && (
        <div className="space-y-3">
          {strategy.instructions && (
            <div className="rounded-md border border-border bg-surface p-3">
              <MarkdownBlock size="sm">{strategy.instructions}</MarkdownBlock>
            </div>
          )}
          {strategy.supportsSearch && (
            <div className="space-y-2">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search destinations"
                aria-label="Search destinations"
              />
              <ul className="max-h-40 overflow-y-auto rounded-md border border-border bg-card">
                {(searchOptions ?? []).map((option) => (
                  <li key={option.label}>
                    <button
                      type="button"
                      className="w-full px-3 py-1.5 text-left text-sm hover:bg-hover"
                      onClick={() => {
                        setAddress(mergePickedAddress({ current: address, picked: option.address }));
                        if (name.trim() === "") setName(option.label);
                      }}
                    >
                      {option.label}
                      {option.description && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          {option.description}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DynamicForm
            schema={strategy.addressSchema}
            value={address}
            onChange={setAddress}
            onValidChange={setValid}
          />
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        A 6-digit code is sent to the channel. Type it here to start delivery.
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={!strategy || !valid || name.trim() === "" || create.isPending}
        >
          Add and send code
        </Button>
      </div>
    </form>
  );
}

function TeamFollowsCard({ teamId, readOnly }: { teamId: string; readOnly: boolean }) {
  const client = usePluginClient(NotificationApi);
  const follows = client.listTeamFollows.useGatedQuery({ teamId });
  const unfollow = client.unfollowTeam.useMutation({
    toast: { fail: "Could not change what the team follows" },
  });

  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle className="text-base">Following</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          What the team&apos;s channels hear about.
          {readOnly
            ? " Only the team's managers can change it."
            : " To add something, open its Follow menu and pick this team under Follow for a team."}{" "}
          A team only receives alerts about what it can read.
        </p>
        {follows.state === "denied" || follows.state === "idle" ? null : follows.state ===
          "loading" ? (
          <LoadingSpinner />
        ) : follows.state === "error" ? (
          <QueryErrorState
            error={follows.error}
            resource="what the team follows"
            onRetry={() => void follows.refetch()}
          />
        ) : follows.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">The team does not follow anything yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {follows.data.map((follow) => (
              <li
                key={`${follow.targetTypeId}/${follow.resourceKey}`}
                className="flex items-center gap-3 px-3 py-2"
              >
                {follow.mode === "mute" && (
                  <BellOff className="h-4 w-4 text-muted-foreground" aria-label="Muted" />
                )}
                <div className="min-w-0 flex-1">
                  {follow.href ? (
                    <Link to={follow.href} className="truncate text-sm text-link hover:underline">
                      {follow.label}
                    </Link>
                  ) : (
                    <p className="truncate text-sm">{follow.label}</p>
                  )}
                  <p className="text-xs text-muted-foreground">{follow.targetLabel}</p>
                </div>
                {!readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={unfollow.isPending}
                  onClick={() =>
                    unfollow.mutate({
                      teamId,
                      targetTypeId: follow.targetTypeId,
                      resourceKey: follow.resourceKey,
                    })
                  }
                >
                  {follow.mode === "mute" ? "Unmute" : "Unfollow"}
                </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Edit a channel in place: name, schedule and address. A changed address is
 * unverified at once and gets a fresh code, exactly like a new channel (the
 * row then shows the code input). Secret address fields arrive blank: leave
 * them blank to keep the stored value.
 */
function EditTeamChannelForm({
  teamId,
  channel,
  onClose,
  onCodeSent,
}: {
  teamId: string;
  channel: TeamChannel;
  onClose: () => void;
  onCodeSent: (result: TeamChannelCodeResult) => void;
}) {
  const client = usePluginClient(NotificationApi);
  // The channel's own type (address form); absent only if it cannot be read.
  const strategies = readyData(client.listTeamChannelStrategies.useGatedQuery({ teamId }));
  const strategy = useMemo(
    () => (strategies ?? []).find((s) => s.qualifiedId === channel.strategyQualifiedId),
    [strategies, channel.strategyQualifiedId],
  );
  const [draft, setDraft] = useState<TeamChannelEditDraft>(() => toEditDraft(channel));
  const [query, setQuery] = useState("");
  // Picker options: an unreadable search leaves the address to type in.
  const searchOptions = readyData(
    client.searchTeamDestinations.useGatedQuery(
      { teamId, strategyQualifiedId: channel.strategyQualifiedId, query },
      { enabled: strategy?.supportsSearch === true },
    ),
  );
  const update = client.updateTeamChannel.useMutation({
    toast: { ok: "Channel saved", fail: "Could not change the channel" },
  });

  const setAddress = (address: Record<string, unknown>) =>
    setDraft((current) => ({ ...current, address, addressTouched: true }));
  const problem = validateEditDraft(draft);
  const patch = editPatch({ channel, draft });

  const submit = async () => {
    if (!patch || problem) return;
    const result = await update.mutateAsync(patch);
    if (result.code) onCodeSent(result.code);
    else onClose();
  };

  return (
    <form
      className="space-y-3 rounded-md border border-border bg-surface-inset p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label className="block space-y-1 text-sm">
        <span className="text-xs font-medium text-muted-foreground">Name</span>
        <Input
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          maxLength={100}
        />
      </label>

      <TeamScheduleFields
        schedule={draft.schedule}
        onChange={(schedule) => setDraft({ ...draft, schedule })}
      />

      {strategy && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Address</p>
          {strategy.supportsSearch && (
            <div className="space-y-2">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search destinations"
                aria-label="Search destinations"
              />
              <ul className="max-h-40 overflow-y-auto rounded-md border border-border bg-card">
                {(searchOptions ?? []).map((option) => (
                  <li key={option.label}>
                    <button
                      type="button"
                      className="w-full px-3 py-1.5 text-left text-sm hover:bg-hover"
                      onClick={() =>
                        setAddress(mergePickedAddress({ current: draft.address, picked: option.address }))
                      }
                    >
                      {option.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DynamicForm schema={strategy.addressSchema} value={draft.address} onChange={setAddress} />
          <p className="text-xs text-muted-foreground">
            Secret fields (webhook URLs, tokens) are not shown: leave them blank to keep them. A
            changed address stops delivery until you confirm the code sent there.
          </p>
        </div>
      )}

      {problem && <p className="text-xs text-status-down-text">{problem}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!patch || !!problem || update.isPending}>
          Save
        </Button>
      </div>
    </form>
  );
}

/** Instant or digest delivery and quiet hours of one team channel. */
function TeamScheduleFields({
  schedule,
  onChange,
}: {
  schedule: TeamChannelSchedule;
  onChange: (schedule: TeamChannelSchedule) => void;
}) {
  const { quietHours } = schedule;
  const zones = useMemo(
    () => listTimeZones({ include: quietHours.timeZone }),
    [quietHours.timeZone],
  );
  const setQuiet = (patch: Partial<TeamChannelSchedule["quietHours"]>) =>
    onChange({ ...schedule, quietHours: { ...quietHours, ...patch } });

  return (
    <div className="space-y-3 rounded-md border border-border bg-card p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label>Delivery</Label>
          <Select
            value={schedule.mode}
            onValueChange={(mode) => onChange({ ...schedule, mode: mode as DeliveryMode })}
          >
            <SelectTrigger aria-label="Delivery">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {MODE_LABEL[mode]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {schedule.mode === "daily" && (
          <div className="space-y-1">
            <Label>Send the daily digest at</Label>
            <TimeOfDayInput
              value={schedule.dailyAt}
              onChange={(dailyAt) => {
                if (dailyAt) onChange({ ...schedule, dailyAt });
              }}
            />
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label>Quiet hours</Label>
        <Toggle
          checked={quietHours.enabled}
          onCheckedChange={(enabled) => setQuiet({ enabled })}
          aria-label="Quiet hours"
        />
      </div>
      {quietHours.enabled && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>From</Label>
            <TimeOfDayInput
              value={quietHours.start}
              onChange={(start) => {
                if (start) setQuiet({ start });
              }}
            />
          </div>
          <div className="space-y-1">
            <Label>Until</Label>
            <TimeOfDayInput
              value={quietHours.end}
              onChange={(end) => {
                if (end) setQuiet({ end });
              }}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label>Time zone</Label>
            <Select value={quietHours.timeZone} onValueChange={(timeZone) => setQuiet({ timeZone })}>
              <SelectTrigger aria-label="Time zone">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {zones.map((zone) => (
                  <SelectItem key={zone} value={zone}>
                    {zone}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <span className="text-sm">Always deliver critical alerts</span>
            <Toggle
              checked={quietHours.criticalBypass}
              onCheckedChange={(criticalBypass) => setQuiet({ criticalBypass })}
              aria-label="Always deliver critical alerts"
            />
          </div>
        </div>
      )}
    </div>
  );
}

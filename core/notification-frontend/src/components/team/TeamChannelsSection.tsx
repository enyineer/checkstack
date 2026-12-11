import { useMemo, useState } from "react";
import { Link } from "react-router";
import { BellOff, Hash, Plus, Send, Trash2 } from "lucide-react";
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
  LoadingSpinner,
  MarkdownBlock,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import type { TeamDetailSectionContext } from "@checkstack/auth-frontend";
import {
  NotificationApi,
  type TeamChannel,
  type TeamChannelCodeResult,
} from "@checkstack/notification-common";
import {
  codeResultMessage,
  confirmFailureMessage,
  teamChannelStatus,
} from "./teamChannels.logic";

/**
 * A team page section (Settings > Teams and access > a team): the team's
 * shared notification channels and what the team follows. Shown to the
 * team's managers and notification admins only (`getTeamChannelAccess`);
 * everyone else gets nothing, as the backend refuses them too.
 */
export function TeamChannelsSection({ teamId, teamName }: TeamDetailSectionContext) {
  const client = usePluginClient(NotificationApi);
  const access = client.getTeamChannelAccess.useQuery({ teamId });
  if (!access.data?.canManage) return null;
  return (
    <>
      <TeamChannelsCard teamId={teamId} teamName={teamName} />
      <TeamFollowsCard teamId={teamId} />
    </>
  );
}

function TeamChannelsCard({ teamId, teamName }: { teamId: string; teamName: string }) {
  const client = usePluginClient(NotificationApi);
  const channels = client.listTeamChannels.useQuery({ teamId });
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
        {!adding && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            Add channel
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Shared destinations for {teamName}: a Slack, Discord or Telegram channel, a webhook or a
          shared mailbox. Everyone in the channel sees the alerts this team can see. Delivery is
          instant: quiet hours and digests do not apply to teams.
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

        {channels.isLoading ? (
          <LoadingSpinner />
        ) : (channels.data ?? []).length === 0 ? (
          !adding && (
            <p className="text-sm text-muted-foreground">
              This team has no channels yet. Add one to send the team&apos;s alerts to a shared
              place.
            </p>
          )
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {(channels.data ?? []).map((channel) => (
              <TeamChannelRow
                key={channel.id}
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
  channel,
  code,
  onCodeSent,
  onVerified,
}: {
  channel: TeamChannel;
  code?: { challengeId?: string; note?: string };
  onCodeSent: (result: TeamChannelCodeResult) => void;
  onVerified: () => void;
}) {
  const client = usePluginClient(NotificationApi);
  const status = teamChannelStatus(channel);
  const [confirmDelete, setConfirmDelete] = useState(false);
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

  return (
    <li className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{channel.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {channel.strategyDisplayName} · {channel.destination}
          </p>
        </div>
        <Badge variant={badgeVariant} title={status.hint}>
          {status.label}
        </Badge>
        {channel.verified && (
          <Toggle
            checked={channel.enabled}
            disabled={update.isPending || !channel.strategyAvailable}
            onCheckedChange={(enabled) => update.mutate({ id: channel.id, enabled })}
            aria-label={`Deliver to ${channel.name}`}
          />
        )}
        {!channel.verified && channel.strategyAvailable && (
          <Button size="sm" variant="secondary" disabled={send.isPending} onClick={() => void sendCode()}>
            <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {code ? "Send again" : "Send code"}
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          aria-label={`Remove ${channel.name}`}
          onClick={() => setConfirmDelete(true)}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{status.hint}</p>

      {!channel.verified && code && (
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
  const strategies = client.listTeamChannelStrategies.useQuery({ teamId });
  const [strategyId, setStrategyId] = useState<string>();
  const [name, setName] = useState("");
  const [address, setAddress] = useState<Record<string, unknown>>({});
  const [valid, setValid] = useState(false);
  const [query, setQuery] = useState("");

  const strategy = useMemo(
    () => (strategies.data ?? []).find((s) => s.qualifiedId === strategyId),
    [strategies.data, strategyId],
  );
  const search = client.searchTeamDestinations.useQuery(
    { teamId, strategyQualifiedId: strategyId ?? "", query },
    { enabled: strategy?.supportsSearch === true },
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

  if (strategies.isLoading) return <LoadingSpinner />;
  if ((strategies.data ?? []).length === 0) {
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
              {(strategies.data ?? []).map((s) => (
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
                {(search.data ?? []).map((option) => (
                  <li key={option.label}>
                    <button
                      type="button"
                      className="w-full px-3 py-1.5 text-left text-sm hover:bg-hover"
                      onClick={() => {
                        setAddress(option.address);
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

function TeamFollowsCard({ teamId }: { teamId: string }) {
  const client = usePluginClient(NotificationApi);
  const follows = client.listTeamFollows.useQuery({ teamId });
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
          What the team&apos;s channels hear about. To add something, open its Follow menu and
          pick this team under Follow for a team. A team only receives alerts about what it can
          read.
        </p>
        {follows.isLoading ? (
          <LoadingSpinner />
        ) : (follows.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">The team does not follow anything yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {(follows.data ?? []).map((follow) => (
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
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

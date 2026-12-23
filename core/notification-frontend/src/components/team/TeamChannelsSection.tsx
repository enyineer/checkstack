import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { BellOff, Hash, Pencil, Plus, Trash} from "lucide-react";
import { lucideIconSchema, resolveRoute } from "@checkstack/common";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmationModal,
  DynamicIcon,
  formatRelativeTime,
  LoadingSpinner,
  QueryErrorState,
  linkClass,
  cn,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import type { TeamDetailSectionContext } from "@checkstack/auth-common";
import {
  NotificationApi,
  notificationRoutes,
  type TeamChannel,
  type TeamChannelStrategy,
} from "@checkstack/notification-common";
import { describePending, describeTeamSchedule, teamChannelStatus } from "./teamChannels.logic";

/**
 * A team page section (Settings > Teams and access > a team): the team's
 * shared notification channels and what the team follows. Managers and
 * notification admins add, edit and remove channels (each on its own page);
 * the team's other members see them read-only (`getTeamChannelAccess`);
 * everyone else gets nothing, as the backend refuses them too.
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
  const navigate = useNavigate();
  const channels = client.listTeamChannels.useGatedQuery({ teamId });
  // Only managers may list the channel types; their icons mark the rows.
  const strategies = readyData(
    client.listTeamChannelStrategies.useGatedQuery({ teamId }, { enabled: !readOnly }),
  );

  return (
    <Card className="bg-card">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Hash className="h-4 w-4" aria-hidden />
          Channels
        </CardTitle>
        {!readOnly && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              void navigate(resolveRoute(notificationRoutes.routes.teamChannelNew, { teamId }))
            }
          >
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
          <p className="text-sm text-muted-foreground">
            {readOnly
              ? "This team has no channels yet."
              : "This team has no channels yet. Add one to send the team's alerts to a shared place."}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {channels.data.map((channel) => (
              <TeamChannelRow
                key={channel.id}
                teamId={teamId}
                readOnly={readOnly}
                channel={channel}
                strategy={strategies?.find((entry) => entry.qualifiedId === channel.strategyQualifiedId)}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** One channel of the list: what it is, its state, Edit and Remove. */
function TeamChannelRow({
  teamId,
  readOnly,
  channel,
  strategy,
}: {
  teamId: string;
  readOnly: boolean;
  channel: TeamChannel;
  strategy: TeamChannelStrategy | undefined;
}) {
  const client = usePluginClient(NotificationApi);
  const navigate = useNavigate();
  const status = teamChannelStatus(channel);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = client.deleteTeamChannel.useGatedMutation({
    gateInput: { id: channel.id },
    toast: { ok: "Channel removed", fail: "Could not remove the channel" },
  });

  const badgeVariant =
    status.kind === "active" ? "outline" : status.kind === "off" ? "secondary" : "destructive";
  const pending = describePending(channel.pendingCount);

  return (
    <li className="space-y-1 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <DynamicIcon
          name={lucideIconSchema.parse(strategy?.icon ?? "Hash")}
          className="h-5 w-5 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{channel.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {channel.strategyDisplayName} · {channel.destination}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {describeTeamSchedule(channel.schedule)}
            {pending && ` · ${pending}`}
            {channel.lastDeliveredAt && ` · Last delivery ${formatRelativeTime(channel.lastDeliveredAt)}`}
          </p>
        </div>
        <Badge variant={badgeVariant} title={status.hint}>
          {status.label}
        </Badge>
        {!readOnly && remove.allowed && (
          <>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Edit ${channel.name}`}
              disabled={!channel.strategyAvailable}
              onClick={() =>
                void navigate(
                  resolveRoute(notificationRoutes.routes.teamChannelEdit, {
                    teamId,
                    channelId: channel.id,
                  }),
                )
              }
            >
              <Pencil className="h-4 w-4" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove ${channel.name}`}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash className="h-4 w-4" aria-hidden />
            </Button>
          </>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{status.hint}</p>

      <ConfirmationModal
        open={confirmDelete}
        onOpenChange={() => setConfirmDelete(false)}
        onConfirm={() => {
          remove.mutate({ id: channel.id });
          setConfirmDelete(false);
        }}
        title="Remove channel"
        description={`${channel.name} stops receiving the team's alerts. What the team follows stays.`}
        confirmLabel="Remove"
        tone="danger"
        pending={remove.isPending}
      />
    </li>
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
                    <Link to={follow.href} className={cn(linkClass, "truncate text-sm")}>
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

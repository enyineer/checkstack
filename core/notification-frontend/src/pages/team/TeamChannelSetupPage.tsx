import React from "react";
import { Link, useParams } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { isRefusal, readyData, usePluginClient } from "@checkstack/frontend-api";
import { authRoutes } from "@checkstack/auth-common";
import { NotificationApi, notificationRoutes } from "@checkstack/notification-common";
import { NotFound, EmptyState, LoadingSkeleton, PageLayout, QueryErrorState, linkClass } from "@checkstack/ui";
import { TeamChannelSetupForm, teamPagePath } from "../../components/team/TeamChannelSetupForm";

/**
 * Add or edit one of a team's notification channels on its own page
 * (`/settings/team-channels/:teamId/new`, `.../:channelId`),
 * below the team's page in the breadcrumbs. Only the team's managers and
 * notification admins may open it (`getTeamChannelAccess`; the backend refuses
 * everyone else too).
 */
export const TeamChannelSetupPage: React.FC = () => {
  const { teamId = "", channelId } = useParams<{ teamId: string; channelId: string }>();
  const mode: "create" | "edit" = channelId ? "edit" : "create";
  const title = mode === "create" ? "New team channel" : "Edit team channel";
  const client = usePluginClient(NotificationApi);

  const accessRead = client.getTeamChannelAccess.useGatedQuery({ teamId }, { keepOnError: true });
  const strategiesRead = client.listTeamChannelStrategies.useGatedQuery({ teamId }, { keepOnError: true });
  // `gcTime: 0`: the editor seeds its draft from this read once, so a cached
  // pre-save copy must never race that seed when the page is reopened.
  const channelsRead = client.listTeamChannels.useGatedQuery(
    { teamId },
    { enabled: mode === "edit", gcTime: 0, keepOnError: true },
  );
  const access = readyData(accessRead);
  const strategies = readyData(strategiesRead);
  const channels = readyData(channelsRead);
  const channel = channels?.find((entry) => entry.id === channelId);

  // The server refuses a team the caller may not see the way it refuses one that
  // does not exist, and so does the page.
  const refused = [accessRead, strategiesRead, channelsRead].some(
    (read) => read.state === "error" && isRefusal(read.error),
  );
  if (refused) {
    return (
      <NotFound
        subject="team"
        backTo={{ label: "teams", to: resolveRoute(authRoutes.routes.teams) }}
      />
    );
  }

  const failed =
    accessRead.state === "error"
      ? { read: accessRead, resource: "your access to the team's channels" }
      : strategiesRead.state === "error"
        ? { read: strategiesRead, resource: "the channel types" }
        : mode === "edit" && channelsRead.state === "error"
          ? { read: channelsRead, resource: "the team's channels" }
          : undefined;
  if (failed?.read.state === "error") {
    return (
      <PageLayout title={title}>
        <QueryErrorState
          error={failed.read.error}
          resource={failed.resource}
          onRetry={() => void failed.read.refetch()}
        />
      </PageLayout>
    );
  }

  if (access !== undefined && !access.canManage) {
    return (
      <PageLayout title={title} allowed={false} loading={false}>
        {null}
      </PageLayout>
    );
  }
  if (
    access === undefined ||
    strategies === undefined ||
    (mode === "edit" && channels === undefined && channelsRead.state !== "denied")
  ) {
    return (
      <PageLayout title={title} loading>
        <LoadingSkeleton kind="form" />
      </PageLayout>
    );
  }

  const backLink = (
    // sentence-link: ends the explanation
    <Link to={teamPagePath({ teamId })} className={linkClass}>
      Back to the team
    </Link>
  );
  if (mode === "edit" && !channel) {
    return (
      <NotFound
        subject="channel"
        backTo={{ label: "the team", to: teamPagePath({ teamId }) }}
      />
    );
  }
  if (mode === "edit" && channel && !strategies.some((s) => s.qualifiedId === channel.strategyQualifiedId)) {
    return (
      <PageLayout title={channel.name}>
        <EmptyState
          title={`${channel.strategyDisplayName} is not available`}
          description={
            <>
              An admin turned this channel type off, or it is no longer installed, so the channel
              cannot be changed. Ask a notification admin to turn it on under{" "}
              <Link to={resolveRoute(notificationRoutes.routes.routing)} className={linkClass}>
                Notification routing
              </Link>
              . {backLink}
            </>
          }
        />
      </PageLayout>
    );
  }
  if (mode === "create" && strategies.length === 0) {
    return (
      <PageLayout title={title}>
        <EmptyState
          title="No channel type is turned on for teams"
          description={
            <>
              A notification admin turns channel types on under{" "}
              <Link to={resolveRoute(notificationRoutes.routes.routing)} className={linkClass}>
                Notification routing
              </Link>
              . {backLink}
            </>
          }
        />
      </PageLayout>
    );
  }

  return (
    <TeamChannelSetupForm
      mode={mode}
      teamId={teamId}
      strategies={strategies}
      channel={channel}
      allowed={access.canManage}
    />
  );
};

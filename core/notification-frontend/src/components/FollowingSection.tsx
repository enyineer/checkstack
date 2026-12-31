import { useMemo } from "react";
import { Link } from "react-router";
import {
  Badge,
  LoadingSpinner,
  QueryBoundary,
  SettingsSection,
  Subheading,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  FOLLOW_EVERYTHING,
  NotificationApi,
  pluginMetadata as notificationPluginMetadata,
  type MyFollow,
} from "@checkstack/notification-common";
import { TipBanner } from "@checkstack/tips-frontend";
import { FollowButton } from "./follow/FollowButton";
import { FollowStatesProvider } from "./follow/FollowStates";
import { groupFollows } from "./followingList.logic";

const IMPORTANCE_TEXT: Record<MyFollow["minImportance"], string> = {
  info: "",
  warning: "Warnings and critical",
  critical: "Critical only",
};

/**
 * Settings > Personal > Notification settings > Following: everything you follow or muted,
 * grouped by kind, plus following everything at once.
 */
export const FollowingSection = () => {
  const client = usePluginClient(NotificationApi);
  const followsRead = client.listMyFollows.useGatedQuery();
  // Badge labels only: without them a badge says "Other alerts".
  const alertTypes = readyData(
    client.listAlertTypes.useGatedQuery(undefined, { staleTime: 5 * 60_000 }),
  );
  const titleOf = useMemo(
    () => new Map((alertTypes ?? []).map((t) => [t.alertTypeId, t.title])),
    [alertTypes],
  );
  // Rendered inside the QueryBoundary below, which handles every other state.
  const follows = readyData(followsRead);
  const groups = useMemo(() => groupFollows(follows ?? []), [follows]);
  const subjects = useMemo(
    () =>
      (follows ?? []).map((f) => ({ targetTypeId: f.targetTypeId, resourceKey: f.resourceKey })),
    [follows],
  );

  return (
    <div className="space-y-6">
      <TipBanner
        plugin={notificationPluginMetadata}
        id="following.intro"
        gate={{ open: "Personal follows: every signed-in user may do what it explains." }}
        title="Follow what you care about"
        description="Use the Follow button wherever something is shown: a system, a group, an incident, a health check, a satellite. Following a group covers its systems, and a system covers its incidents. Mute one thing to stop hearing about it through what you follow."
      />

      <SettingsSection
        id="subscriptions"
        title="Everything"
        description="Follow all alerts of the types you choose, wherever they happen. You only hear about what you can see."
      >
        <FollowButton everything />
      </SettingsSection>

      <SettingsSection
        id="following"
        title="Following"
        description="What you follow or muted. A muted alert stops reaching you from that item, even through a group you follow. Open an item, or change it from its bell."
      >
        <QueryBoundary
          query={followsRead}
          resource="what you follow"
          loading={<LoadingSpinner />}
          empty={
            <p className="text-sm text-muted-foreground">
              You do not follow anything yet. Use the Follow button on a system, group, incident or
              any other page.
            </p>
          }
        >
          {() => (
          <FollowStatesProvider items={subjects}>
            <div className="space-y-6">
              {groups.map(({ heading, follows: list }) => (
                <div key={heading}>
                  {groups.length > 1 && (
                    <Subheading variant="label" className="mb-2">{heading}</Subheading>
                  )}
                  <ul className="divide-y divide-border rounded-md border border-border bg-card">
                    {list.map((follow) => (
                      <FollowRow key={`${follow.targetTypeId}/${follow.resourceKey}`} follow={follow} titleOf={titleOf} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </FollowStatesProvider>
          )}
        </QueryBoundary>
      </SettingsSection>
    </div>
  );
};

/**
 * One followed or muted thing: its name links to its page (when its target
 * declares one), the badges say what you get, and its Follow menu changes it.
 */
function FollowRow({ follow, titleOf }: { follow: MyFollow; titleOf: Map<string, string> }) {
  const isEverything = follow.targetTypeId === FOLLOW_EVERYTHING.targetTypeId;
  return (
    <li className="flex items-center justify-between gap-4 px-3 py-2">
      <div className="min-w-0">
        {follow.href ? (
          <Link to={follow.href} className={cn(standaloneLinkClass, "block text-sm font-medium [overflow-wrap:anywhere]")}>
            {follow.label}
          </Link>
        ) : (
          <p className="text-sm font-medium [overflow-wrap:anywhere]">{follow.label}</p>
        )}
        <div className="mt-1 flex flex-wrap gap-1">
          {follow.mode === "mute" ? (
            // Name what is muted: a mute of one alert type still lets the
            // rest through what you follow.
            follow.alertTypeIds === null ? (
              <Badge variant="secondary">All alerts muted</Badge>
            ) : (
              follow.alertTypeIds.map((id) => (
                <Badge key={id} variant="secondary">
                  {titleOf.get(id) ?? "Other alerts"} muted
                </Badge>
              ))
            )
          ) : follow.alertTypeIds === null ? (
            <Badge variant="secondary">All alerts</Badge>
          ) : (
            follow.alertTypeIds.map((id) => (
              <Badge key={id} variant="secondary">
                {titleOf.get(id) ?? "Other alerts"}
              </Badge>
            ))
          )}
          {follow.mode === "follow" && IMPORTANCE_TEXT[follow.minImportance] && (
            <Badge variant="outline">{IMPORTANCE_TEXT[follow.minImportance]}</Badge>
          )}
        </div>
      </div>
      {isEverything ? (
        <FollowButton everything compact />
      ) : (
        <FollowButton
          target={{ id: follow.targetTypeId }}
          resourceKey={follow.resourceKey}
          label={follow.label}
          compact
        />
      )}
    </li>
  );
}

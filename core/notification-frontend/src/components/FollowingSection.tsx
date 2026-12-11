import { useMemo } from "react";
import { BellOff, BellRing } from "lucide-react";
import { Badge, Button, LoadingSpinner, SettingsSection } from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  NotificationApi,
  pluginMetadata as notificationPluginMetadata,
  type MyFollow,
} from "@checkstack/notification-common";
import { TipBanner } from "@checkstack/tips-frontend";
import { FollowButton } from "./follow/FollowButton";

const IMPORTANCE_TEXT: Record<MyFollow["minImportance"], string> = {
  info: "",
  warning: "Warnings and up",
  critical: "Critical only",
};

/**
 * Settings > Notifications > Following: everything you follow or muted,
 * grouped by kind, plus following everything at once.
 */
export const FollowingSection = () => {
  const client = usePluginClient(NotificationApi);
  const { data: follows = [], isLoading } = client.listMyFollows.useQuery();
  const { data: alertTypes = [] } = client.listAlertTypes.useQuery(undefined, {
    staleTime: 5 * 60_000,
  });
  const titleOf = useMemo(
    () => new Map(alertTypes.map((t) => [t.alertTypeId, t.title])),
    [alertTypes],
  );
  const unfollow = client.unfollow.useMutation({
    toast: { fail: "Could not update what you follow" },
  });

  const groups = useMemo(() => {
    const byKind = new Map<string, MyFollow[]>();
    for (const follow of follows) {
      const list = byKind.get(follow.targetLabel) ?? [];
      list.push(follow);
      byKind.set(follow.targetLabel, list);
    }
    return [...byKind.entries()];
  }, [follows]);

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
        description="Follow every alert of some kinds, wherever it happens (you only hear about what you can see)."
      >
        <FollowButton everything />
      </SettingsSection>

      <SettingsSection
        id="following"
        title="Following"
        description="What you follow or muted. A muted alert stops reaching you from that item, even through a group you follow. Change one from its Follow button."
      >
        {isLoading ? (
          <LoadingSpinner />
        ) : follows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            You do not follow anything yet. Use the Follow button on a system, group, incident or
            any other page.
          </p>
        ) : (
          <div className="space-y-6">
            {groups.map(([kind, list]) => (
              <div key={kind}>
                <h3 className="mb-2 text-xs font-medium capitalize text-muted-foreground">{kind}</h3>
                <ul className="divide-y divide-border rounded-md border border-border bg-card">
                  {list.map((follow) => (
                    <li
                      key={`${follow.targetTypeId}/${follow.resourceKey}`}
                      className="flex items-center justify-between gap-4 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {follow.mode === "mute" ? (
                          <BellOff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                        ) : (
                          <BellRing className="size-4 shrink-0 text-primary" aria-hidden />
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{follow.label}</p>
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {follow.mode === "mute" ? (
                              // Name what is muted: a mute of one alert type
                              // still lets the rest through what you follow.
                              follow.alertTypeIds === null ? (
                                <Badge variant="secondary">All alerts muted</Badge>
                              ) : (
                                follow.alertTypeIds.map((id) => (
                                  <Badge key={id} variant="secondary">
                                    {titleOf.get(id) ?? id} muted
                                  </Badge>
                                ))
                              )
                            ) : follow.alertTypeIds === null ? (
                              <Badge variant="secondary">All alerts</Badge>
                            ) : (
                              follow.alertTypeIds.map((id) => (
                                <Badge key={id} variant="secondary">
                                  {titleOf.get(id) ?? id}
                                </Badge>
                              ))
                            )}
                            {follow.mode === "follow" && IMPORTANCE_TEXT[follow.minImportance] && (
                              <Badge variant="outline">{IMPORTANCE_TEXT[follow.minImportance]}</Badge>
                            )}
                          </div>
                        </div>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={unfollow.isPending}
                        onClick={() =>
                          unfollow.mutate({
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
              </div>
            ))}
          </div>
        )}
      </SettingsSection>
    </div>
  );
};

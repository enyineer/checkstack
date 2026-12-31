import React from "react";
import { Bell, BellOff } from "lucide-react";
import { Button, QueryErrorState, Skeleton } from "@checkstack/ui";
import { usePluginClient, useApi, accessApiRef } from "@checkstack/frontend-api";
import { AnomalyApi, parseFieldPath } from "@checkstack/anomaly-common";
import { mutesOfField } from "./mutedFields.logic";

/**
 * Detail panel rendered for the anomaly alert type inside a system's Follow
 * menu (`FollowDetailsSlot`). Lists the system's currently tracked anomaly
 * fields with per-field mute toggles. Mutes survive unfollowing (they're a
 * separate per-(systemId, fieldPath) record).
 *
 * The list is built from existing baselines + active anomalies — fields
 * the user has never seen activity on aren't shown to avoid an
 * unbounded picker. A user who needs to mute proactively can do it from
 * the "Mute" button of an anomaly on the system page.
 */
export const AnomalyFieldMuteList: React.FC<{
  /** The followed system's id (the `catalog.system` resource key). */
  resourceKey: string;
}> = ({ resourceKey: systemId }) => {
  const anomalyClient = usePluginClient(AnomalyApi);
  // Muting is a per-user preference for logged-in users only; anonymous
  // visitors (e.g. reaching this via a direct link) get no mute controls.
  const accessApi = useApi(accessApiRef);
  const { isAuthenticated: canMute } = accessApi.useIsAuthenticated();

  // Notification mute is a per-user concern orthogonal to global suppression,
  // so the mute-management list must include suppressed rows — otherwise a
  // field that is both suppressed and muted would lose its unmute affordance.
  const anomaliesRead = anomalyClient.getAnomalies.useGatedQuery(
    { systemId, limit: 50, suppression: "all" },
    { staleTime: 30_000 },
  );
  const anomalies =
    anomaliesRead.state === "ready" ? anomaliesRead.data : undefined;

  // The caller's own mutes (signed-in only). Denied (a guest) means "no mutes
  // to show", not a failure; a FAILED read is surfaced below.
  const mutesRead = anomalyClient.listAnomalyNotificationMutes.useGatedQuery(
    { systemId },
    { staleTime: 30_000 },
  );
  const mutes = mutesRead.state === "ready" ? mutesRead.data : undefined;

  const mutedFields = React.useMemo(
    () => new Set((mutes ?? []).map((m) => m.fieldPath)),
    [mutes],
  );
  const isSystemMuted = mutedFields.has("");

  const muteMutation = anomalyClient.muteAnomalyNotification.useMutation({
    toast: { fail: "Could not mute the notifications" },
  });
  const unmuteMutation = anomalyClient.unmuteAnomalyNotification.useMutation({
    toast: { fail: "Could not unmute the notifications" },
  });

  const isPending = muteMutation.isPending || unmuteMutation.isPending;

  // Distinct fieldPaths from anomalies so the list reflects what the user
  // would actually be paged about. Plus the mutes that cover none of them,
  // because the user should still see and be able to unmute them.
  const fieldPaths = React.useMemo(() => {
    const set = new Set<string>();
    for (const a of anomalies ?? []) set.add(a.fieldPath);
    const covering = new Set(
      [...set].flatMap((fieldPath) =>
        mutesOfField({ mutedPaths: mutedFields, fieldPath }),
      ),
    );
    for (const fp of mutedFields) if (fp !== "" && !covering.has(fp)) set.add(fp);
    return [...set].toSorted();
  }, [anomalies, mutedFields]);

  const handleToggle = (fieldPath: string) => {
    const mutes = mutesOfField({ mutedPaths: mutedFields, fieldPath });
    for (const path of mutes) unmuteMutation.mutate({ systemId, fieldPath: path });
    if (mutes.length === 0) muteMutation.mutate({ systemId, fieldPath });
  };

  // A failed read must never fall through to "No anomalies yet".
  if (anomaliesRead.state === "error") {
    return (
      <QueryErrorState
        error={anomaliesRead.error}
        resource="anomalies"
        onRetry={() => void anomaliesRead.refetch()}
      />
    );
  }
  if (mutesRead.state === "error") {
    return (
      <QueryErrorState
        error={mutesRead.error}
        resource="notification mutes"
        onRetry={() => void mutesRead.refetch()}
      />
    );
  }
  if (anomaliesRead.state === "denied") return <></>;
  if (anomaliesRead.state !== "ready" || mutesRead.state === "loading") {
    return <Skeleton variant="text" />;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          Mute the whole system or single values. This stays when you unfollow
          and follow again.
        </span>
        {canMute && (
          <Button
            type="button"
            variant={isSystemMuted ? "secondary" : "primary"}
            size="sm"
            className="gap-1"
            disabled={isPending}
            onClick={() => handleToggle("")}
          >
            {isSystemMuted ? (
              <>
                <BellOff className="h-3 w-3" /> System muted
              </>
            ) : (
              <>
                <Bell className="h-3 w-3" /> Mute system
              </>
            )}
          </Button>
        )}
      </div>

      {fieldPaths.length === 0 ? (
        <div className="text-xs text-muted-foreground">
          No anomalies yet. Once there is one, you can mute its value here.
        </div>
      ) : (
        <div className="flex flex-col divide-y rounded-md border bg-surface">
          {fieldPaths.map((fp) => {
            const { label, source } = parseFieldPath(fp);
            const muted =
              isSystemMuted ||
              mutesOfField({ mutedPaths: mutedFields, fieldPath: fp }).length > 0;
            return (
              <div
                key={fp}
                className="flex items-center justify-between px-3 py-1.5 text-xs"
              >
                <span className="min-w-0 break-words">
                  {label}
                  {source && <span className="text-muted-foreground"> · {source}</span>}
                </span>
                {canMute && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10 shrink-0"
                    disabled={isPending || isSystemMuted}
                    title={muted ? `Unmute ${label}` : `Mute ${label}`}
                    aria-label={muted ? `Unmute ${label}` : `Mute ${label}`}
                    onClick={() => handleToggle(fp)}
                  >
                    {muted ? (
                      <BellOff className="h-3 w-3" />
                    ) : (
                      <Bell className="h-3 w-3" />
                    )}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

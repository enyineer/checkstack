import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { SloApi } from "../api";
import { formatDistanceToNow } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@checkstack/ui";
import { Trophy } from "lucide-react";
import {
  ACHIEVEMENT_META,
  FALLBACK_ACHIEVEMENT_ICON,
} from "./achievement-meta";

interface MilestoneFeedProps {
  limit?: number;
}

/**
 * Organization-wide milestone feed showing recent achievement unlocks.
 * Fetches from getRecentMilestones and renders a chronological feed.
 */
export const MilestoneFeed: React.FC<MilestoneFeedProps> = ({
  limit = 10,
}) => {
  const sloClient = usePluginClient(SloApi);

  const { data } = sloClient.getRecentMilestones.useGatedQuery({ limit });

  const milestones = data?.milestones;

  if (!milestones || milestones.length === 0) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
            <Trophy className="w-4 h-4" />
            Recent milestones
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-sm text-muted-foreground text-center py-4">
            No milestones achieved yet
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm text-muted-foreground flex items-center gap-2">
          <Trophy className="w-4 h-4" />
          Recent milestones
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {milestones.map((milestone, index) => {
            const meta = ACHIEVEMENT_META[milestone.achievement];
            const Icon = meta?.icon ?? FALLBACK_ACHIEVEMENT_ICON;
            const label = meta?.label ?? milestone.achievement;

            return (
              <div
                key={`${milestone.systemId}-${milestone.achievement}-${index}`}
                className="flex items-start gap-3"
              >
                <Icon
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{label}</div>
                  <div className="text-xs text-muted-foreground">
                    {milestone.systemName ?? milestone.systemId}
                    <span className="mx-1">·</span>
                    {formatDistanceToNow(new Date(milestone.unlockedAt), {
                      addSuffix: true,
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
};

import React from "react";
import { Award } from "lucide-react";
import { Badge, formatDate } from "@checkstack/ui";
import {
  ACHIEVEMENT_META,
  FALLBACK_ACHIEVEMENT_ICON,
} from "./achievement-meta";

interface AchievementBadgeProps {
  achievement: string;
  unlockedAt: Date;
}

/**
 * Renders an achievement badge with icon, label, and tooltip description.
 */
export const AchievementBadge: React.FC<AchievementBadgeProps> = ({
  achievement,
  unlockedAt,
}) => {
  const meta = ACHIEVEMENT_META[achievement];
  const label = meta?.label ?? achievement;
  const Icon = meta?.icon ?? FALLBACK_ACHIEVEMENT_ICON;
  const description = meta?.description ?? "";

  return (
    <div className="group relative inline-flex" title={description}>
      <Badge variant="outline" className="gap-1.5 cursor-default">
        <Icon className="size-3.5" aria-hidden="true" />
        <span>{label}</span>
      </Badge>
      {/* Tooltip on hover */}
      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-10">
        <div className="bg-popover border border-border rounded-md shadow-float px-3 py-2 text-xs whitespace-nowrap">
          <div className="font-medium">{label}</div>
          <div className="text-muted-foreground">{description}</div>
          <div className="text-muted-foreground mt-1">
            {formatDate(unlockedAt)}
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * Renders a placeholder for systems with no achievements yet.
 */
export const NoAchievements: React.FC = () => (
  <div className="flex items-center gap-2 text-sm text-muted-foreground">
    <Award className="w-4 h-4" />
    <span>No achievements unlocked yet</span>
  </div>
);

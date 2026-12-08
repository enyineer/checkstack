import {
  Award,
  Gem,
  Lock,
  OctagonX,
  PiggyBank,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";

export interface AchievementMeta {
  label: string;
  icon: LucideIcon;
  description: string;
}

/** Shown for an achievement id this build does not know about. */
export const FALLBACK_ACHIEVEMENT_ICON: LucideIcon = Award;

/** Display metadata per achievement id (icons are lucide, never emoji). */
export const ACHIEVEMENT_META: Record<string, AchievementMeta> = {
  first_steps: {
    label: "First steps",
    icon: Target,
    description: "First SLO defined",
  },
  iron_uptime: {
    label: "Iron uptime",
    icon: Shield,
    description: "7-day compliance streak",
  },
  diamond_uptime: {
    label: "Diamond uptime",
    icon: Gem,
    description: "30-day compliance streak",
  },
  budget_miser: {
    label: "Budget miser",
    icon: PiggyBank,
    description: ">90% budget remaining at window end",
  },
  clean_sheet: {
    label: "Clean sheet",
    icon: Sparkles,
    description: "Zero downtime in the rolling window",
  },
  nines_club: {
    label: "Nines club",
    icon: Trophy,
    description: "99.99% availability over 365 days",
  },
  cascade_breaker: {
    label: "Cascade breaker",
    icon: OctagonX,
    description: "Upstream resolved before SLO impact",
  },
  full_coverage: {
    label: "Full coverage",
    icon: Lock,
    description: "3+ SLOs configured on a system",
  },
  rapid_recovery: {
    label: "Rapid recovery",
    icon: Zap,
    description: "SLO compliance restored within 5 min",
  },
};

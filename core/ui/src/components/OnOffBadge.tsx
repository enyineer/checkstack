import { cn } from "../utils";

export interface OnOffBadgeProps {
  /** Whether the thing is switched on. */
  on: boolean;
  /** `sm` for table cells and cards, `md` (default) next to a title. */
  size?: "sm" | "md";
  className?: string;
}

/**
 * Whether something is switched on, in words: "On" or "Off". The one way to say
 * it for a sign-in method, a channel, a token or an automation.
 *
 * It is never green: green means "it works", and a thing that is switched on can
 * be broken. When it is known whether it works, show a `StatusBadge` next to
 * this one. A health check that stops for a while says "Paused" (`StatusBadge
 * status="paused"`), because it keeps its place and its history.
 */
export const OnOffBadge = ({ on, size = "md", className }: OnOffBadgeProps) => (
  <span
    className={cn(
      "inline-flex shrink-0 items-center whitespace-nowrap font-medium leading-none",
      size === "sm" ? "text-xs" : "text-sm",
      on ? "text-foreground" : "text-muted-foreground",
      className,
    )}
  >
    {on ? "On" : "Off"}
  </span>
);

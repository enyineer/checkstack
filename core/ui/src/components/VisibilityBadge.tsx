import React from "react";
import { Lock, Eye } from "lucide-react";
import { Badge } from "./Badge";
import { cn } from "../utils";

/** The audiences of an update or a link, in words. */
const VISIBILITY_LABEL: Record<string, string> = {
  public: "Public",
  logged_in: "Signed-in users",
  internal: "Internal",
};

/**
 * The ONE word for who may see an update or a link: badge, picker and edit
 * history all say the same. Takes a plain string because the history carries
 * the stored value; an audience this version does not know reads as words, not
 * as a raw value.
 */
export function visibilityLabel({ visibility }: { visibility: string }): string {
  return VISIBILITY_LABEL[visibility] ?? visibility.replaceAll(/[_-]+/g, " ");
}

/**
 * Marks a non-public status update or link (incidents, maintenances). Renders
 * nothing for `public` items (the default) so the timeline stays quiet;
 * `logged_in` and `internal` items get an eye or a lock plus a word, so the
 * audience never reads by color alone.
 *
 * Accepts a plain string so it can be reused as a `renderBadge` callback (which
 * hands back the raw visibility value) without a cast.
 */
export const VisibilityBadge: React.FC<{ visibility: string }> = ({
  visibility,
}) => {
  if (visibility !== "internal" && visibility !== "logged_in") return null;
  const isInternal = visibility === "internal";
  const Icon = isInternal ? Lock : Eye;
  return (
    <Badge
      as="span"
      size="sm"
      variant="outline"
      className="gap-1 whitespace-nowrap"
      title={
        isInternal
          ? "Internal note, visible only to managers"
          : "Visible only to people who are signed in"
      }
    >
      <Icon
        className={cn(
          "size-3 shrink-0",
          isInternal ? "text-status-warn" : "text-status-info",
        )}
        aria-hidden
      />
      {visibilityLabel({ visibility })}
    </Badge>
  );
};

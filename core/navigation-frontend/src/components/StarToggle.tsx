import { Star } from "lucide-react";
import { usePageContext, usePluginClient } from "@checkstack/frontend-api";
import { NavigationApi, navTargetKey } from "@checkstack/navigation-common";
import { extractErrorMessage } from "@checkstack/common";
import { cn, focusRing, useToast } from "@checkstack/ui";
import { useCurrentTarget, useStarred } from "../hooks";

/**
 * Star / unstar the current page (BreadcrumbActionsSlot). Shown only on
 * pages that opt in (`recent` on the route) and for signed-in users.
 */
export function StarToggle() {
  const target = useCurrentTarget();
  const { items, signedIn } = useStarred();
  const page = usePageContext();
  const client = usePluginClient(NavigationApi);
  const toast = useToast();
  const onError = (error: unknown) =>
    toast.error(extractErrorMessage(error, "Could not update starred"));
  const star = client.star.useMutation({ onError });
  const unstar = client.unstar.useMutation({ onError });

  const label = page.trail.at(-1);
  if (!signedIn || !target || !label) return null;
  const key = navTargetKey({ target });
  const starred = items.some((item) => item.key === key);
  const pending = star.isPending || unstar.isPending;

  return (
    <button
      type="button"
      aria-pressed={starred}
      disabled={pending}
      onClick={() =>
        starred ? unstar.mutate({ key }) : star.mutate({ target, label })
      }
      title={starred ? "Remove from starred" : "Add to starred"}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60",
        starred && "text-link",
        focusRing,
      )}
    >
      <Star
        className={cn("h-3.5 w-3.5", starred && "fill-current")}
        aria-hidden
      />
      {starred ? "Starred" : "Star"}
    </button>
  );
}

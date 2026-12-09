import { Sparkles, X } from "lucide-react";
import { Button, cn, focusRing } from "@checkstack/ui";
import { REASON_LABEL, type PromptItemData } from "./view-types";

/**
 * The "new for you" prompt: small, dismissable, batches everything new. Shown
 * at most once per session by its container.
 */
export function TourPromptView({
  items,
  onShow,
  onLater,
  onNeverAgain,
  onDismiss,
  className,
}: {
  items: readonly PromptItemData[];
  onShow: (props: { chapterId: string }) => void;
  onLater: (props: { chapterId: string }) => void;
  onNeverAgain: (props: { chapterId: string }) => void;
  /** Close the prompt: every item snoozes (Later). */
  onDismiss: () => void;
  className?: string;
}): React.ReactElement {
  return (
    <section
      role="region"
      aria-label="New for you"
      className={cn(
        "w-[22rem] max-w-[calc(100vw-2rem)] rounded-[var(--d-card-r)] border border-border bg-card p-3 shadow-float",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Sparkles className="size-4 text-muted-foreground" aria-hidden />
          New for you
        </h2>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Ask me later"
          className={cn(
            "rounded p-0.5 text-muted-foreground hover:bg-hover hover:text-foreground",
            focusRing,
          )}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <ul className="mt-2 flex flex-col gap-3">
        {items.map((item) => (
          <li
            key={item.chapterId}
            className="flex flex-col gap-1 border-t border-border pt-2 first:border-t-0 first:pt-0"
          >
            <p className="text-sm font-semibold text-foreground">
              {item.title}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {REASON_LABEL[item.reason]}
              </span>
            </p>
            <p className="text-sm text-muted-foreground">{item.promise}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => onShow({ chapterId: item.chapterId })}
                aria-label={`Show me: ${item.title}`}
              >
                Show me
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onLater({ chapterId: item.chapterId })}
                aria-label={`Later: ${item.title}`}
              >
                Later
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onNeverAgain({ chapterId: item.chapterId })}
                aria-label={`Don't ask again: ${item.title}`}
              >
                Don't ask again
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

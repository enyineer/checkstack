import { Button, QueryErrorState } from "@checkstack/ui";
import { ArrowUp } from "lucide-react";
import type { OlderPages } from "../lib/useOlderPages";

/** Above the list: go back to the newest page once it has something new. */
export function NewerItemsButton({
  pages,
  noun,
}: {
  pages: Pick<OlderPages<unknown>, "hasNewer" | "showNewest">;
  /** Plural, e.g. "lines". */
  noun: string;
}) {
  if (!pages.hasNewer) return null;
  return (
    <div className="flex justify-center">
      <Button variant="secondary" size="sm" onClick={pages.showNewest}>
        <ArrowUp className="size-4" />
        Show new {noun}
      </Button>
    </div>
  );
}

/** Below the list: "Load older", or where the list ends. */
export function LoadOlderFooter({
  pages,
  noun,
}: {
  pages: Pick<
    OlderPages<unknown>,
    "hasOlder" | "loading" | "error" | "loadOlder"
  >;
  /** Plural, e.g. "lines". */
  noun: string;
}) {
  if (pages.error) {
    return (
      <QueryErrorState
        compact
        error={pages.error}
        resource={`older ${noun}`}
        onRetry={() => void pages.loadOlder()}
      />
    );
  }
  return (
    <div className="flex justify-center">
      {pages.hasOlder ? (
        <Button
          variant="secondary"
          onClick={() => void pages.loadOlder()}
          disabled={pages.loading}
        >
          {pages.loading ? "Loading..." : "Load older"}
        </Button>
      ) : (
        <span className="py-2 text-xs text-muted-foreground">
          End of results
        </span>
      )}
    </div>
  );
}

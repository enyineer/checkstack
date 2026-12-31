import React from "react";
import { cn } from "../utils";
import { Skeleton } from "./Skeleton";

/** What the page will look like once it has loaded. */
export type LoadingKind = "table" | "cards" | "detail" | "form";

/** When a loading frame says that it is still at work. */
const STILL_LOADING_AFTER_MS = 3000;

/**
 * "Still loading..." after three seconds, for a loading frame of your own. The
 * line keeps its place from the start, so nothing moves when it appears.
 */
export function StillLoading({ className }: { className?: string }): React.ReactElement {
  const [slow, setSlow] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => setSlow(true), STILL_LOADING_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className={cn("min-h-5 text-center text-sm text-muted-foreground", className)}>
      {slow && "Still loading..."}
    </p>
  );
}

const box = "rounded-lg border border-border bg-card";

/** The rows a table is made of, without its box: for a table that has one. */
export function TableSkeletonRows({ rows = 5 }: { rows?: number }): React.ReactElement {
  return (
    <div aria-hidden="true" className="divide-y divide-border">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex min-h-[var(--d-row)] items-center gap-4 px-4 py-2">
          <Skeleton variant="text" className="w-2/5" />
          <Skeleton variant="text" className="hidden w-1/5 sm:block" />
          <Skeleton variant="text" className="ml-auto w-16" />
        </div>
      ))}
    </div>
  );
}

const FRAMES: Record<LoadingKind, () => React.ReactElement> = {
  table: () => (
    <div className="space-y-3">
      <Skeleton className="h-8 w-full max-w-xs" />
      <div className={cn(box, "overflow-hidden")}>
        <TableSkeletonRows />
      </div>
    </div>
  ),
  cards: () => (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Skeleton variant="card" />
      <Skeleton variant="card" />
      <Skeleton variant="card" />
    </div>
  ),
  detail: () => (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-5 w-40" />
      </div>
      <Skeleton variant="card" />
      <Skeleton variant="card" className="h-48" />
    </div>
  ),
  form: () => (
    <div className={cn(box, "space-y-6 p-4")}>
      {[0, 1, 2].map((index) => (
        <div key={index} className="space-y-2">
          <Skeleton variant="text" className="w-32" />
          <Skeleton className="h-8 w-full" />
        </div>
      ))}
      <Skeleton className="h-8 w-32" />
    </div>
  ),
};

/**
 * LoadingSkeleton - the one look of a page or section that is loading, by what
 * it will become. After three seconds it says "Still loading...". `QueryBoundary
 * kind` renders it; use it directly only where no boundary fits.
 */
export function LoadingSkeleton({
  kind,
  className,
}: {
  kind: LoadingKind;
  className?: string;
}): React.ReactElement {
  return (
    <div role="status" aria-busy="true" aria-label="Loading" className={cn("space-y-3", className)}>
      {FRAMES[kind]()}
      <StillLoading />
    </div>
  );
}

import { Skeleton } from "@checkstack/ui";

/**
 * Content-area placeholder shown while a route page chunk loads (and during
 * access checks). It mirrors a typical page's header + body so the app shell
 * stays put and only the content region streams in - no full-page spinner and
 * no layout jump when the real page resolves.
 */
export function PageSkeleton() {
  return (
    <div
      className="flex flex-col gap-6 p-1"
      role="status"
      aria-busy="true"
      aria-label="Loading"
    >
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton variant="text" className="w-72 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton variant="card" />
        <Skeleton variant="card" />
        <Skeleton variant="card" />
      </div>
      <Skeleton variant="chart" />
    </div>
  );
}

/**
 * Full-screen shell placeholder for the brief window before the providers
 * mount. With the inlined bootstrap this is rarely reached on the admin origin
 * (config is read synchronously); it covers the dev server / a seeded
 * cross-origin baseUrl, where the runtime config is still fetched. Approximates
 * the sidebar + top bar + content so first paint looks like the app rather than
 * a bare spinner.
 */
export function ShellSkeleton() {
  return (
    <div
      className="flex h-screen overflow-hidden bg-background"
      role="status"
      aria-busy="true"
      aria-label="Loading Checkstack"
    >
      <div className="hidden w-56 shrink-0 flex-col gap-2 border-r border-border bg-surface p-3 md:flex">
        <div className="mb-3 flex items-center gap-2">
          <Skeleton className="h-6 w-6 rounded-md" />
          <Skeleton className="h-5 w-24" />
        </div>
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center gap-3 border-b border-border bg-surface px-4">
          <Skeleton className="h-8 w-full max-w-md rounded-md" />
          <div className="ml-auto flex gap-2">
            <Skeleton className="h-8 w-8 rounded-md" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
        </div>
        <main className="flex-1 overflow-y-auto p-4 md:p-8">
          <div className="mx-auto w-full max-w-7xl">
            <PageSkeleton />
          </div>
        </main>
      </div>
    </div>
  );
}

import React from "react";
import { Trash2 } from "lucide-react";
import type { AdapterInfo, NamespaceInfo } from "@checkstack/storage-common";
import { Badge, Button, formatBytes, formatDateTime, IdText} from "@checkstack/ui";

export interface UsageSectionProps {
  namespaces: readonly NamespaceInfo[];
  adapters: readonly AdapterInfo[];
  canChange: boolean;
  busy: boolean;
  onCleanUp(args: { namespace: NamespaceInfo }): void;
}

const adapterName = ({
  adapters,
  id,
}: {
  adapters: readonly AdapterInfo[];
  id: string;
}) => adapters.find((adapter) => adapter.id === id)?.displayName ?? "Unknown adapter";

/** What each feature keeps, split by adapter, with its clean-up. */
export const UsageSection: React.FC<UsageSectionProps> = ({
  namespaces,
  adapters,
  canChange,
  busy,
  onCleanUp,
}) => (
  <div className="space-y-3">
    {namespaces.map((namespace) => (
      <article
        key={namespace.id}
        aria-label={namespace.description}
        className="rounded-md border border-border bg-card p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-bold">{namespace.title}</h3>
            <IdText value={namespace.id} kind="key" className="text-xs text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {namespace.description}
            </p>
          </div>
          <Badge variant="outline">
            {namespace.sizeClass === "small" ? "Small files" : "Large files"}
          </Badge>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Files</dt>
            <dd className="font-medium">{namespace.objects}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Size</dt>
            <dd className="font-medium">{formatBytes(namespace.bytes)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">New files go to</dt>
            <dd className="font-medium">
              {namespace.activeAdapterId
                ? adapterName({ adapters, id: namespace.activeAdapterId })
                : "Nowhere yet"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Last clean-up</dt>
            <dd className="font-medium">
              {namespace.gc.lastRunAt
                ? `${formatDateTime(namespace.gc.lastRunAt)}: ${namespace.gc.lastDeleted} deleted (${formatBytes(namespace.gc.lastBytesReclaimed)})`
                : "Never"}
            </dd>
          </div>
        </dl>
        {namespace.byAdapter.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2 text-sm">
            {namespace.byAdapter.map((usage) => (
              <li
                key={usage.adapterId}
                className="rounded border border-border bg-surface-inset px-2 py-1"
              >
                {adapterName({ adapters, id: usage.adapterId })}:{" "}
                {usage.objects} {usage.objects === 1 ? "file" : "files"},{" "}
                {formatBytes(usage.bytes)}
              </li>
            ))}
          </ul>
        )}
        {canChange && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={!namespace.gcAvailable || busy}
              onClick={() => onCleanUp({ namespace })}
            >
              <Trash2 className="size-4" aria-hidden />
              Clean up unused files
            </Button>
            {!namespace.gcAvailable && (
              <span className="text-xs text-muted-foreground">
                This feature does not say which files it still uses, so nothing
                is ever deleted from it.
              </span>
            )}
          </div>
        )}
      </article>
    ))}
  </div>
);

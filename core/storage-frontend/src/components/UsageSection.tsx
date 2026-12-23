import React from "react";
import { Trash2 } from "lucide-react";
import type { AdapterInfo, NamespaceInfo } from "@checkstack/storage-common";
import {
  Badge,
  Button,
  formatBytes,
  formatDateTime,
  FactList,
  Panel,
  Subheading,
  NoValue,
} from "@checkstack/ui";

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
      <Panel
        key={namespace.id}
        role="article"
        padding="lg"
        aria-label={namespace.description}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <Subheading>{namespace.title}</Subheading>
            <p className="text-sm text-muted-foreground">
              {namespace.description}
            </p>
          </div>
          <Badge variant="outline">
            {namespace.sizeClass === "small" ? "Small files" : "Large files"}
          </Badge>
        </div>
        <FactList
          layout="stacked"
          columns={4}
          className="mt-3"
          facts={[
            { label: "Files", value: <span className="font-medium">{namespace.objects}</span> },
            { label: "Size", value: <span className="font-medium">{formatBytes(namespace.bytes)}</span> },
            {
              label: "New files go to",
              value: (
                <span className="font-medium">
                  {namespace.activeAdapterId
                    ? adapterName({ adapters, id: namespace.activeAdapterId })
                    : "Nowhere yet"}
                </span>
              ),
            },
            {
              label: "Last clean-up",
              value: (
                <span className="font-medium">
                  {namespace.gc.lastRunAt
                    ? `${formatDateTime(namespace.gc.lastRunAt)}: ${namespace.gc.lastDeleted} deleted (${formatBytes(namespace.gc.lastBytesReclaimed)})`
                    : <NoValue word="Never" />}
                </span>
              ),
            },
          ]}
        />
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
      </Panel>
    ))}
  </div>
);

import React from "react";
import { Check, X } from "lucide-react";
import type { AdapterInfo } from "@checkstack/storage-common";
import {
  Badge,
  Button,
  Panel,
  Subheading,
} from "@checkstack/ui";

export interface AdapterLibraryProps {
  adapters: readonly AdapterInfo[];
  /** Adapter ids in use, by class label (for the "in use" badge). */
  inUse: ReadonlyMap<string, string[]>;
  canChange: boolean;
  onSetup(args: { adapterId: string }): void;
}

const sharedLabel = {
  yes: "Shared by all instances",
  verify: "Shared only on a shared mount (checked)",
  no: "One instance only",
} as const;

/** One card per installed adapter: what it needs, its trade-offs and its setup link. */
export const AdapterLibrary: React.FC<AdapterLibraryProps> = ({
  adapters,
  inUse,
  canChange,
  onSetup,
}) => (
  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
    {adapters.map((adapter) => {
      const used = inUse.get(adapter.id) ?? [];
      const hasForm =
        Object.keys(
          (adapter.configSchema.properties as
            Record<string, unknown> | undefined) ?? {},
        ).length > 0;
      return (
        <Panel
          key={adapter.id}
          role="article"
          padding="lg"
          className="flex flex-col gap-3"
          aria-label={adapter.displayName}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <Subheading>{adapter.displayName}</Subheading>
            <div className="flex flex-wrap gap-1">
              {used.map((label) => (
                <Badge key={label}>In use: {label}</Badge>
              ))}
              <Badge variant={adapter.configured ? "outline" : "destructive"}>
                {adapter.configured ? "Configured" : "Needs setup"}
              </Badge>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{adapter.description}</p>
          <div className="flex flex-wrap gap-1">
            <Badge variant="outline">
              {adapter.sizeClasses.length === 2
                ? "Small and large files"
                : "Small files only"}
            </Badge>
            <Badge variant="outline">
              {sharedLabel[adapter.capabilities.sharedAcrossPods]}
            </Badge>
            {adapter.capabilities.supportsMultipart && (
              <Badge variant="outline">Multipart upload</Badge>
            )}
          </div>
          <section>
            <Subheading headingLevel={4}>Requirements</Subheading>
            <ul className="list-disc pl-5 text-sm text-muted-foreground">
              {adapter.requirements.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
          <div className="grid gap-3 sm:grid-cols-2">
            <section>
              <Subheading headingLevel={4}>Pros</Subheading>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {adapter.pros.map((line) => (
                  <li key={line} className="flex gap-1.5">
                    <Check
                      className="mt-0.5 size-3.5 shrink-0 text-status-up-text"
                      aria-hidden
                    />
                    {line}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <Subheading headingLevel={4}>Cons</Subheading>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {adapter.cons.map((line) => (
                  <li key={line} className="flex gap-1.5">
                    <X
                      className="mt-0.5 size-3.5 shrink-0 text-status-down-text"
                      aria-hidden
                    />
                    {line}
                  </li>
                ))}
              </ul>
            </section>
          </div>
          {canChange && (
            <div className="mt-auto">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onSetup({ adapterId: adapter.id })}
              >
                {hasForm
                  ? adapter.configured
                    ? "Edit settings"
                    : "Set up"
                  : "View details"}
              </Button>
            </div>
          )}
        </Panel>
      );
    })}
  </div>
);

import React from "react";
import { readyData, type GatedRead } from "@checkstack/frontend-api";
import type { BackendConfigDto } from "@checkstack/secrets-common";
import {
  Button,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  LoadingSpinner,
  StatusGlyph,
  formatRelativeTime,
} from "@checkstack/ui";
import { BackendConfigCard } from "./BackendConfigCard";
import { storageStatusLine } from "./secretsDisplay.logic";

/**
 * The one-line storage status under the page header ("Storage: Local
 * encrypted store - ready") with a "Change storage" action
 * that opens the backend form (and Test connection) in a drawer. The form
 * mounts only while the drawer is open and the config has loaded, so it
 * re-seeds from the saved config each time.
 *
 * A failed config read says so (with a retry) instead of loading forever; a
 * caller who may not read it gets no strip.
 */
export const StorageStatusStrip: React.FC<{
  read: GatedRead<BackendConfigDto>;
  onError: (message: string | null) => void;
}> = ({ read, onError }) => {
  const [open, setOpen] = React.useState(false);
  if (read.state === "denied") return null;
  if (read.state === "error") {
    return (
      <section
        id="section-storage"
        aria-label="Storage"
        className="flex scroll-mt-4 flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border bg-card px-3.5 py-2.5 text-sm"
      >
        <StatusGlyph status="nodata" size={10} />
        <span>
          <strong>Storage:</strong> the storage status could not be loaded.
        </span>
        <div className="flex-1" />
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => void read.refetch()}
        >
          Retry
        </Button>
      </section>
    );
  }
  const config = readyData(read);
  const line = storageStatusLine({
    config,
    formatAgo: (date) => formatRelativeTime(date),
  });
  return (
    <section
      id="section-storage"
      aria-label="Storage"
      className="flex scroll-mt-4 flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border bg-card px-3.5 py-2.5 text-sm"
    >
      <StatusGlyph status={line.status} size={10} />
      <span>
        <strong>Storage:</strong> {line.backendLabel} · {line.state}
        {line.checked ? ` · ${line.checked}` : ""}
      </span>
      <div className="flex-1" />
      <Button type="button" variant="link" size="sm" onClick={() => setOpen(true)}>
        Change storage
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent size="lg">
          <SheetHeader>
            <SheetTitle>Change storage</SheetTitle>
            <SheetDescription>
              Where secret values are kept: the local encrypted store or an
              external secret store. Test the connection before you rely on it.
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            {config ? (
              <BackendConfigCard config={config} onError={onError} />
            ) : (
              <LoadingSpinner />
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </section>
  );
};

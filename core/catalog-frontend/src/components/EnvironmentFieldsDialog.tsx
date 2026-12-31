import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FactList,
  Panel,
  DialogCancel,
} from "@checkstack/ui";
import type { Environment } from "../api";
import { toFieldEntries } from "./environment-access.logic";

interface EnvironmentFieldsDialogProps {
  /** The environment to show, or undefined when the dialog is closed. */
  environment: Environment | undefined;
  onClose: () => void;
}

/**
 * Read-only view of an environment's key/value custom fields. Offered to
 * everyone who can see an environment but cannot edit it (a team user who
 * attaches their systems to another team's environment, or any viewer of a
 * GitOps-locked one), so they can see which `{{ environment.<key> }}` values
 * their health checks will resolve to.
 */
export const EnvironmentFieldsDialog: React.FC<
  EnvironmentFieldsDialogProps
> = ({ environment, onClose }) => {
  const entries = toFieldEntries(environment?.metadata);
  return (
    <Dialog
      open={environment !== undefined}
      onOpenChange={(isOpen) => !isOpen && onClose()}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{environment?.name ?? "Environment"}</DialogTitle>
          <DialogDescription>
            {environment?.description ??
              "Custom fields available to health-check templates of attached systems."}
          </DialogDescription>
        </DialogHeader>
        {entries.length === 0 ? (
          <p className="rounded-md border border-border bg-card px-3 py-4 text-sm text-muted-foreground">
            This environment has no custom fields.
          </p>
        ) : (
          <Panel>
            <FactList
              divided
              mono
              size="sm"
              labelWidth="10rem"
              facts={entries.map((entry) => ({
                key: entry.key,
                label: (
                  <code className="[overflow-wrap:anywhere]" title={`{{ environment.${entry.key} }}`}>
                    {entry.key}
                  </code>
                ),
                value: <span className="[overflow-wrap:anywhere]">{entry.value}</span>,
              }))}
            />
          </Panel>
        )}
        <DialogFooter>
          <DialogCancel onClick={onClose}>Close</DialogCancel>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

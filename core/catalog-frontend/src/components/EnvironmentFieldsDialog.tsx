import React from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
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
      <DialogContent size="default">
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
          <div className="overflow-hidden rounded-md border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.key}>
                    <TableCell className="align-top">
                      <code
                        className="font-mono text-xs"
                        title={`{{ environment.${entry.key} }}`}
                      >
                        {entry.key}
                      </code>
                    </TableCell>
                    <TableCell className="break-all font-mono text-xs">
                      {entry.value}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

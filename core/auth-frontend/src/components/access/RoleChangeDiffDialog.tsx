import React from "react";
import { AlertTriangle, Minus, Plus } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
} from "@checkstack/ui";
import type { DiffGroup, RoleDiffModel } from "./role-preview.logic";

export interface RoleChangeDiffDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Dialog title, e.g. `Save "On-call"?`. */
  title: string;
  /** The preview, or undefined while it loads. */
  model: RoleDiffModel | undefined;
  saving: boolean;
  /** Why the check or the save failed, shown in the dialog. */
  error?: string;
  confirmLabel?: string;
  onConfirm: () => void;
}

/**
 * The review step before a role is saved: what people gain and lose, how many
 * are affected, every warning and every validation problem with its fix. Save
 * is only possible when the server accepted the draft.
 */
export const RoleChangeDiffDialog: React.FC<RoleChangeDiffDialogProps> = ({
  open,
  onOpenChange,
  title,
  model,
  saving,
  error,
  confirmLabel = "Save changes",
  onConfirm,
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent size="lg">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          Review what this change does before it is saved.
        </DialogDescription>
      </DialogHeader>

      {model === undefined ? (
        error ? undefined : (
          <p className="text-sm text-muted-foreground">Checking the change...</p>
        )
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-foreground">{model.affectedText}</p>

          {model.issues.length > 0 && (
            <Alert variant="error">
              <AlertIcon>
                <AlertTriangle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>
                  This role cannot be saved yet ({model.issues.length}{" "}
                  {model.issues.length === 1 ? "problem" : "problems"})
                </AlertTitle>
                <ul className="mt-1 flex flex-col gap-2 text-sm">
                  {model.issues.map((issue, index) => (
                    <li key={`${issue.message}-${index}`}>
                      {issue.subject && (
                        <span className="font-medium">{issue.subject}: </span>
                      )}
                      {issue.message}{" "}
                      <span className="text-muted-foreground">
                        Fix: {issue.fix}
                      </span>
                    </li>
                  ))}
                </ul>
              </AlertContent>
            </Alert>
          )}

          {model.warnings.map((warning) => (
            <Alert key={warning} variant="warning">
              <AlertIcon>
                <AlertTriangle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertDescription>{warning}</AlertDescription>
              </AlertContent>
            </Alert>
          ))}

          {model.noAccessChange ? (
            <p className="text-sm text-muted-foreground">
              Access stays the same. Only the name or description changes.
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <DiffColumn
                heading="Gains"
                tone="gain"
                groups={model.gained}
                rules={model.gainedRules}
              />
              <DiffColumn
                heading="Loses"
                tone="loss"
                groups={model.lost}
                rules={model.lostRules}
              />
            </div>
          )}
        </div>
      )}

      <FormError>{error}</FormError>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={saving}
        >
          Back to editing
        </Button>
        <Button
          type="button"
          onClick={onConfirm}
          disabled={model === undefined || !model.canSave || saving}
        >
          {saving ? "Saving..." : confirmLabel}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

const DiffColumn: React.FC<{
  heading: string;
  tone: "gain" | "loss";
  groups: DiffGroup[];
  rules: string[];
}> = ({ heading, tone, groups, rules }) => {
  const Icon = tone === "gain" ? Plus : Minus;
  const count = groups.reduce((n, g) => n + g.capabilities.length, 0);
  return (
    <section
      aria-label={heading}
      className="rounded-[var(--d-card-r)] border border-border bg-surface-inset p-3"
    >
      <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-foreground">
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {heading}
        <span className="text-xs font-normal tabular-nums text-muted-foreground">
          {count}
        </span>
      </h4>
      {count === 0 && rules.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nothing.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((group) => (
            <div key={group.pluginId}>
              <p className="text-xs font-medium text-muted-foreground">
                {group.title}
              </p>
              <ul className="mt-0.5 flex flex-col gap-0.5">
                {group.capabilities.map((capability) => (
                  <li key={capability.id} className="text-sm text-foreground">
                    {capability.title}
                    {capability.adminLevel && (
                      <span className="ml-1.5 text-xs font-medium text-status-degraded-text">
                        admin-level
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {rules.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Access rules
              </p>
              <ul className="mt-0.5 flex flex-col gap-0.5">
                {rules.map((rule) => (
                  <li key={rule} className="font-mono text-xs text-foreground">
                    {rule}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

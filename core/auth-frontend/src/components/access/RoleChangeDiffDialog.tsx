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
  DialogCancel,
  DefinitionName,
  Panel,
  Spinner,
  Subheading,
} from "@checkstack/ui";
import { CapabilityLevelBadge } from "./CapabilityMatrix";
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
          Check what changes. Nothing is saved yet.
        </DialogDescription>
      </DialogHeader>

      {model === undefined ? (
        error ? undefined : (
          <Spinner label="Checking the change..." />
        )
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-foreground">{model.affectedText}</p>

          {model.issues.length > 0 && (
            <Alert tone="danger">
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
            <Alert key={warning} tone="warning">
              <AlertIcon>
                <AlertTriangle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertDescription>{warning}</AlertDescription>
              </AlertContent>
            </Alert>
          ))}

          {model.noChangeText ? (
            <p className="text-sm text-muted-foreground">
              {model.noChangeText}
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <DiffColumn
                heading="Added"
                tone="gain"
                groups={model.gained}
                rules={model.gainedRules}
              />
              <DiffColumn
                heading="Taken away"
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
        <DialogCancel
          onClick={() => onOpenChange(false)}
          disabled={saving}
        >
          Back to editing
        </DialogCancel>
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
    <Panel as="section" surface="inset" aria-label={heading}>
      <Subheading
        headingLevel={4}
        icon={<Icon aria-hidden />}
        count={count}
        className="mb-2"
      >
        {heading}
      </Subheading>
      {count === 0 && rules.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nothing.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="text-xs font-medium text-muted-foreground">
                {group.title}
              </p>
              <ul className="mt-0.5 flex flex-col gap-0.5">
                {group.capabilities.map((capability) => (
                  <li key={capability.id} className="text-sm text-foreground">
                    {capability.title}
                    {capability.level === "admin" && (
                      <>
                        {" "}
                        <CapabilityLevelBadge level="admin" />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {rules.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Detailed permissions
              </p>
              <ul className="mt-0.5 flex flex-col gap-0.5">
                {rules.map((rule) => (
                  <li key={rule} className="text-sm text-foreground">
                    <DefinitionName namespace="accessRule" id={rule} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
};

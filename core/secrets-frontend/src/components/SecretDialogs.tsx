import React from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
  Input,
  Label,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import type { SecretReference } from "@checkstack/secrets-common";
import { hiddenUsageLabel, parseRotateEveryDays } from "./secrets.logic";

/** Create a secret: name, value, description, rotation policy, owner team. */
export function AddSecretDialog({
  open,
  onOpenChange,
  allowGlobal,
  saving,
  error,
  ownerError,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Caller holds the global manage rule (may create an un-owned secret). */
  allowGlobal: boolean;
  saving: boolean;
  error: string | null;
  ownerError: string | null;
  onSubmit: (input: {
    name: string;
    value: string;
    description?: string;
    rotateEveryDays: number | null;
    teamId?: string;
  }) => void;
}): React.ReactElement {
  const [name, setName] = React.useState("");
  const [value, setValue] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [rotateText, setRotateText] = React.useState("");
  const [teamId, setTeamId] = React.useState<string | null>(null);

  // Start blank every time the dialog opens.
  useSeedFormOnOpen(open, () => {
    setName("");
    setValue("");
    setDescription("");
    setRotateText("");
    setTeamId(null);
  });

  const rotate = parseRotateEveryDays({ text: rotateText });
  const canSubmit =
    name.trim() !== "" && value !== "" && rotate.ok && !saving;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add secret</DialogTitle>
          <DialogDescription>
            Reference it anywhere as {"${{ secrets.NAME }}"}. The value is
            stored encrypted and is never shown again.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSubmit || !rotate.ok) return;
            onSubmit({
              name: name.trim(),
              value,
              description: description.trim() || undefined,
              rotateEveryDays: rotate.value,
              teamId: teamId ?? undefined,
            });
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="secret-name">Name</Label>
            <Input
              id="secret-name"
              placeholder="jira_token"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="secret-value">Value</Label>
            <Input
              id="secret-value"
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="new-password"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="secret-description">Description (optional)</Label>
            <Input
              id="secret-description"
              placeholder="What this secret is used for"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="field-rotate-every-days">
              Rotate every (days, optional)
            </Label>
            <Input
              id="field-rotate-every-days"
              inputMode="numeric"
              placeholder="90"
              value={rotateText}
              onChange={(e) => setRotateText(e.target.value)}
            />
            {!rotate.ok && <FormError>{rotate.message}</FormError>}
          </div>
          <div id="field-owner-team">
            <TeamOwnershipPicker
              value={teamId}
              onChange={setTeamId}
              allowGlobal={allowGlobal}
              label="Owner team"
              error={ownerError}
            />
          </div>
          {error && <FormError>{error}</FormError>}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {saving ? "Saving..." : "Add secret"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Rotate a secret's value. Names what the rotation affects first. */
export function RotateSecretDialog({
  name,
  usedByCount,
  saving,
  onClose,
  onSubmit,
}: {
  name: string | null;
  usedByCount: number;
  saving: boolean;
  onClose: () => void;
  onSubmit: (value: string) => void;
}): React.ReactElement {
  const [value, setValue] = React.useState("");
  useSeedFormOnOpen(name !== null, () => setValue(""));

  return (
    <Dialog
      open={name !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rotate {name ?? ""}</DialogTitle>
          <DialogDescription>
            The previous value is overwritten and cannot be recovered.
            {usedByCount > 0 &&
              ` ${usedByCount} ${usedByCount === 1 ? "item uses" : "items use"} this secret and will pick up the new value on their next run.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="rotate-value">New value</Label>
          <Input
            id="rotate-value"
            type="password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="new-password"
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => onSubmit(value)}
            disabled={value === "" || saving}
          >
            {saving ? "Rotating..." : "Rotate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Edit the rotation policy (empty = no policy). */
export function RotationPolicyDialog({
  name,
  current,
  saving,
  onClose,
  onSubmit,
}: {
  name: string | null;
  current: number | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (rotateEveryDays: number | null) => void;
}): React.ReactElement {
  const [text, setText] = React.useState("");
  useSeedFormOnOpen(name !== null, () =>
    setText(current === null ? "" : String(current)),
  );
  const parsed = parseRotateEveryDays({ text });

  return (
    <Dialog
      open={name !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rotation policy for {name ?? ""}</DialogTitle>
          <DialogDescription>
            How often this secret should be rotated. Leave empty for no
            policy.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="policy-days">Rotate every (days)</Label>
          <Input
            id="policy-days"
            inputMode="numeric"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {!parsed.ok && <FormError>{parsed.message}</FormError>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!parsed.ok || saving}
            onClick={() => {
              if (parsed.ok) onSubmit(parsed.value);
            }}
          >
            Save policy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Delete a secret. Lists what still references it; when anything does, the
 * only way through is an explicit "Delete anyway" (force).
 */
export function DeleteSecretDialog({
  name,
  references,
  hidden,
  conflictMessage,
  deleting,
  onClose,
  onDelete,
}: {
  name: string | null;
  references: SecretReference[];
  hidden: number;
  /** Server refusal (CONFLICT) to show, when the plain delete was refused. */
  conflictMessage: string | null;
  deleting: boolean;
  onClose: () => void;
  onDelete: (force: boolean) => void;
}): React.ReactElement {
  const inUse = references.length > 0 || hidden > 0 || conflictMessage !== null;
  const hiddenLabel = hiddenUsageLabel({ hidden });

  return (
    <Dialog
      open={name !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {name ?? ""}</DialogTitle>
          <DialogDescription>
            {inUse
              ? "This secret is still in use. Everything below fails to resolve it after the delete."
              : "Nothing references this secret. The value is removed permanently."}
          </DialogDescription>
        </DialogHeader>
        {references.length > 0 && (
          <ul className="max-h-56 space-y-1 overflow-auto rounded-md border border-border bg-inset p-2 text-sm">
            {references.map((reference) => (
              <li
                key={`${reference.objectType}:${reference.objectId}:${reference.fieldPath ?? ""}`}
                className="flex items-center justify-between gap-2"
              >
                <span className="truncate">
                  {reference.href ? (
                    <a className="text-link hover:underline" href={reference.href}>
                      {reference.objectName}
                    </a>
                  ) : (
                    reference.objectName
                  )}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {reference.kindLabel}
                </span>
              </li>
            ))}
          </ul>
        )}
        {hiddenLabel && (
          <p className="text-sm text-muted-foreground">Also {hiddenLabel}.</p>
        )}
        {conflictMessage && <FormError>{conflictMessage}</FormError>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleting}
            onClick={() => onDelete(inUse)}
          >
            {inUse ? "Delete anyway" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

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
  FormRow,
  Input,
  useSeedFormOnOpen,
} from "@checkstack/ui";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import type { SecretReference } from "@checkstack/secrets-common";
import { ReferenceLink } from "./ReferenceLink";
import { hiddenUsageLabel, parseRotateEveryDays } from "./secrets.logic";
import { deriveAddSecretErrors, hasAddSecretErrors } from "./secret-dialogs.logic";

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
  const [submitAttempted, setSubmitAttempted] = React.useState(false);

  // Start blank every time the dialog opens.
  useSeedFormOnOpen(open, () => {
    setName("");
    setValue("");
    setDescription("");
    setRotateText("");
    setTeamId(null);
    setSubmitAttempted(false);
  });

  const errors = deriveAddSecretErrors({ name, value, rotateText });
  const nameError = submitAttempted ? errors.name : undefined;
  const valueError = submitAttempted ? errors.value : undefined;
  // A malformed rotation period shows as you type: it is optional, so it
  // only ever complains about what you entered.
  const rotateError = errors.rotateEveryDays;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Top-anchored: inline errors and the team picker change the height
          while the dialog is open. */}
      <DialogContent size="default" anchor="top">
        <DialogHeader>
          <DialogTitle>Add secret</DialogTitle>
          <DialogDescription>
            Pick it by name wherever a secret is needed. The value is stored
            encrypted and is never shown again.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitAttempted(true);
            if (saving || hasAddSecretErrors(errors)) return;
            const rotate = parseRotateEveryDays({ text: rotateText });
            onSubmit({
              name: name.trim(),
              value,
              description: description.trim() || undefined,
              rotateEveryDays: rotate.ok ? rotate.value : null,
              teamId: teamId ?? undefined,
            });
          }}
        >
          <FormRow
            label="Name"
            htmlFor="secret-name"
            required
            hint="Letters, digits, underscores and hyphens, starting with a letter."
            error={nameError}
          >
            <Input
              id="secret-name"
              placeholder="JIRA_TOKEN"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              aria-invalid={nameError ? true : undefined}
              autoFocus
            />
          </FormRow>
          <FormRow label="Value" htmlFor="secret-value" required error={valueError}>
            <Input
              id="secret-value"
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="new-password"
              aria-invalid={valueError ? true : undefined}
            />
          </FormRow>
          <FormRow
            label="Description"
            htmlFor="secret-description"
            hint="Optional. What the secret is for, so others know before they rotate it."
          >
            <Input
              id="secret-description"
              placeholder="What this secret is used for"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormRow>
          <FormRow
            label="Rotate every (days)"
            htmlFor="field-rotate-every-days"
            hint="Optional. The secret shows as overdue when it goes this many days without a rotation."
            error={rotateError}
          >
            <Input
              id="field-rotate-every-days"
              inputMode="numeric"
              placeholder="90"
              value={rotateText}
              onChange={(e) => setRotateText(e.target.value)}
              aria-invalid={rotateError ? true : undefined}
            />
          </FormRow>
          <div id="field-owner-team">
            <TeamOwnershipPicker
              value={teamId}
              onChange={setTeamId}
              allowGlobal={allowGlobal}
              label="Owner team"
              error={ownerError}
            />
          </div>
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Adding..." : "Add secret"}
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
  error,
  onClose,
  onSubmit,
}: {
  name: string | null;
  usedByCount: number;
  saving: boolean;
  /** Why the last rotate failed (server error), shown above the buttons. */
  error: string | null;
  onClose: () => void;
  onSubmit: (value: string) => void;
}): React.ReactElement {
  const [value, setValue] = React.useState("");
  const [submitAttempted, setSubmitAttempted] = React.useState(false);
  useSeedFormOnOpen(name !== null, () => {
    setValue("");
    setSubmitAttempted(false);
  });
  const valueError =
    submitAttempted && value === "" ? "Enter the new value." : undefined;

  return (
    <Dialog
      open={name !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="default">
        <DialogHeader>
          <DialogTitle>Rotate {name ?? ""}</DialogTitle>
          <DialogDescription>
            The previous value is overwritten and cannot be recovered.
            {usedByCount > 0 &&
              ` ${usedByCount} ${usedByCount === 1 ? "item uses" : "items use"} this secret and will pick up the new value on their next run.`}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitAttempted(true);
            if (saving || value === "") return;
            onSubmit(value);
          }}
        >
          {/* One line is always reserved for the error, so showing it moves
              nothing and the centred dialog keeps still. */}
          <FormRow label="New value" htmlFor="rotate-value">
            <Input
              id="rotate-value"
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoComplete="new-password"
              aria-invalid={valueError ? true : undefined}
              aria-describedby="rotate-value-error"
              autoFocus
            />
            <p
              id="rotate-value-error"
              role={valueError ? "alert" : undefined}
              className="min-h-5 text-sm text-destructive"
            >
              {valueError}
            </p>
          </FormRow>
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Rotating..." : "Rotate"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Edit the rotation policy (empty = no policy). */
export function RotationPolicyDialog({
  name,
  current,
  saving,
  error,
  onClose,
  onSubmit,
}: {
  name: string | null;
  current: number | null;
  saving: boolean;
  /** Why the last save failed (server error), shown above the buttons. */
  error: string | null;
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
      {/* Top-anchored: the range error appears while you type. */}
      <DialogContent size="default" anchor="top">
        <DialogHeader>
          <DialogTitle>Rotation policy for {name ?? ""}</DialogTitle>
          <DialogDescription>
            How often this secret should be rotated. Leave empty for no
            policy.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (saving || !parsed.ok) return;
            onSubmit(parsed.value);
          }}
        >
          <FormRow
            label="Rotate every (days)"
            htmlFor="policy-days"
            hint="A whole number between 1 and 3650."
            error={parsed.ok ? undefined : parsed.message}
          >
            <Input
              id="policy-days"
              inputMode="numeric"
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={parsed.ok ? undefined : true}
              autoFocus
            />
          </FormRow>
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save policy"}
            </Button>
          </DialogFooter>
        </form>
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
      <DialogContent size="default">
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
                  <ReferenceLink reference={reference} />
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
          <Button type="button" variant="secondary" onClick={onClose} disabled={deleting}>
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

import { requiredMessage } from "@checkstack/common";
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
  SaveChangesButton,
  DialogCancel,
} from "@checkstack/ui";
import { TeamOwnershipPicker } from "@checkstack/auth-frontend";
import { parseRotateEveryDays } from "./secrets.logic";
import { deriveAddSecretErrors, hasAddSecretErrors } from "./secret-dialogs.logic";

/** Create a secret: name, value, description, replacement schedule, owning team. */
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
  // A malformed number of days shows as you type: it is optional, so it
  // only ever complains about what you entered.
  const rotateError = errors.rotateEveryDays;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Top-anchored: inline errors and the team picker change the height
          while the dialog is open. */}
      <DialogContent size="md" anchor="top">
        <DialogHeader>
          <DialogTitle>New secret</DialogTitle>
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
            optional
            hint="What the secret is for, so others know before they replace it."
          >
            <Input
              id="secret-description"
              placeholder="What this secret is used for"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormRow>
          <FormRow
            label="Replace every (days)"
            htmlFor="field-rotate-every-days"
            optional
            hint="The secret shows as overdue when its value gets older than this."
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
              label="Owning team"
              error={ownerError}
            />
          </div>
          <FormError>{error}</FormError>
          <DialogFooter>
            <DialogCancel
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >Cancel</DialogCancel>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating..." : "Create secret"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Replace a secret's value. Says first what the new value affects. */
export function ReplaceValueDialog({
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
  /** Why the last try failed (server error), shown above the buttons. */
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
    submitAttempted && value === "" ? requiredMessage({ field: "the new value" }) : undefined;

  return (
    <Dialog
      open={name !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Replace the value of {name ?? ""}</DialogTitle>
          <DialogDescription>
            The old value is gone for good.
            {usedByCount > 0 &&
              ` ${usedByCount} ${usedByCount === 1 ? "item uses" : "items use"} this secret and ${usedByCount === 1 ? "gets" : "get"} the new value the next time it is needed.`}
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
              nothing and the centered dialog keeps still. */}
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
            <div className="min-h-5">
              <FormError id="rotate-value-error">{valueError}</FormError>
            </div>
          </FormRow>
          <FormError>{error}</FormError>
          <DialogFooter>
            <DialogCancel onClick={onClose} disabled={saving}>Cancel</DialogCancel>
            <Button type="submit" disabled={saving}>
              {saving ? "Replacing..." : "Replace value"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Edit how often the value should be replaced (empty = no schedule). */
export function ReplacementScheduleDialog({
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
      <DialogContent size="md" anchor="top">
        <DialogHeader>
          <DialogTitle>Replacement schedule for {name ?? ""}</DialogTitle>
          <DialogDescription>
            Checkstack marks the secret as due when it is time for a new value.
            Leave this empty for no schedule.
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
            label="Replace every (days)"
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
            <DialogCancel onClick={onClose} disabled={saving}>Cancel</DialogCancel>
            <SaveChangesButton
              dirty={!parsed.ok || parsed.value !== current}
              pending={saving}
            />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

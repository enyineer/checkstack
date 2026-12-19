import React from "react";
import { ChevronDown, KeyRound } from "lucide-react";
import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import { AuthApi } from "@checkstack/auth-common";
import { SecretCreate } from "./SecretCreate";

/**
 * The reads {@link SecretPicker} makes (the owning-team picker of "New secret...").
 * A slot filler that renders the picker lists them in its `optionalReads`.
 */
export const secretPickerReads = [
  AuthApi.contract.getMyTeams,
  AuthApi.contract.getMyManagingTeams,
] as const;

/** The secrets whose name contains `query` (case-insensitive). */
export function matchSecretNames({
  names,
  query,
}: {
  names: readonly string[];
  query: string;
}): string[] {
  const needle = query.trim().toLowerCase();
  return names.filter((name) => name.toLowerCase().includes(needle));
}

export interface SecretPickerProps {
  /** The stored secrets the caller may pick (`useSecretNames`). */
  secretNames: readonly string[];
  /** Called with the picked (or just created) secret's name. */
  onPick: (name: string) => void;
  /** Accessible name of the trigger. */
  label: string;
  /**
   * `icon` is a key button (insert a reference into a field); `field` shows the
   * current choice like a select (bind a name to a secret).
   */
  variant?: "icon" | "field";
  /** The current choice, shown by the `field` variant. */
  value?: string;
  /** Shown by the `field` variant while nothing is chosen. */
  placeholder?: string;
  /** Hint on the trigger while the picker is unavailable. */
  unavailableHint?: string;
  /** Whether the "New secret..." form is offered (it still needs the caller's permission). */
  canCreate?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** DOM id of the trigger (a `FormRow` label points at it). */
  id?: string;
}

/**
 * The one secret picker: search the stored secrets, pick one, or create a new
 * one inline ("New secret..." asks for the owning team when the caller may
 * create secrets only through a team grant). The secret's value is never shown.
 */
export const SecretPicker: React.FC<SecretPickerProps> = ({
  secretNames,
  onPick,
  label,
  variant = "icon",
  value,
  placeholder = "Choose a secret",
  unavailableHint,
  canCreate = true,
  disabled = false,
  invalid = false,
  id,
}) => {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const matches = matchSecretNames({ names: secretNames, query });
  const pick = (name: string) => {
    onPick(name);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        {variant === "icon" ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0"
            id={id}
            aria-label={label}
            title={disabled && unavailableHint ? unavailableHint : label}
            disabled={disabled}
          >
            <KeyRound className="h-4 w-4" aria-hidden />
          </Button>
        ) : (
          <Button
            type="button"
            variant="secondary"
            className="w-full justify-between font-normal"
            id={id}
            // Names the field and its choice, so the visible text is part of the accessible name.
            aria-label={`${label}: ${value || placeholder}`}
            aria-invalid={invalid ? true : undefined}
            disabled={disabled}
          >
            <span className={value ? "truncate font-mono text-xs" : "truncate text-muted-foreground"}>
              {value || placeholder}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-2 bg-popover p-2" align="end">
        <Input
          aria-label="Search secrets"
          placeholder="Search secrets"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {secretNames.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">No secrets yet.</p>
        ) : matches.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">No secret matches.</p>
        ) : (
          <ul className="max-h-56 space-y-0.5 overflow-y-auto" aria-label="Stored secrets">
            {matches.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                  onClick={() => pick(name)}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate font-mono text-xs">{name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {canCreate && !disabled && <SecretCreate existing={secretNames} onCreated={pick} />}
      </PopoverContent>
    </Popover>
  );
};

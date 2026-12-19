import React from "react";
import { KeyRound } from "lucide-react";
import {
  Button,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import { SecretCreate } from "./SecretCreate";
import { useFlowEditor } from "./flow-context";

/**
 * "Insert secret": pick one of the stored secrets; the field gets
 * `${{ env.NAME }}` and the flow's secret mapping is updated for you. The
 * secret's value is never shown here.
 */
export const SecretInsert: React.FC<{
  /** Called with the text to put into the field. */
  onInsert: (reference: string) => void;
  label: string;
}> = ({ onInsert, label }) => {
  const { secretNames, canInsertSecrets, referenceSecret, disabled } = useFlowEditor();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const matches = secretNames.filter((name) =>
    name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const unavailable = disabled || !canInsertSecrets;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="shrink-0"
          aria-label={label}
          title={
            canInsertSecrets ? label : "Secrets cannot be changed in this form."
          }
          disabled={unavailable}
        >
          <KeyRound className="h-4 w-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-2 bg-popover p-2" align="end">
        <Input
          aria-label="Search secrets"
          placeholder="Search secrets"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {secretNames.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">
            No secrets yet.
          </p>
        ) : matches.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">No secret matches.</p>
        ) : (
          <ul className="max-h-56 space-y-0.5 overflow-y-auto" aria-label="Stored secrets">
            {matches.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
                  onClick={() => {
                    onInsert(referenceSecret({ secretName: name }));
                    setOpen(false);
                  }}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="truncate font-mono text-xs">{name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!unavailable && (
          <SecretCreate
            existing={secretNames}
            onCreated={(name) => {
              onInsert(referenceSecret({ secretName: name }));
              setOpen(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
};

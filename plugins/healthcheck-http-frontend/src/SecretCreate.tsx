import React from "react";
import { Plus } from "lucide-react";
import { extractErrorMessage } from "@checkstack/common";
import { rpcApiRef, useOptionalApi, usePluginClient } from "@checkstack/frontend-api";
import { Button, Input, Label } from "@checkstack/ui";
import { SecretsApi, secretNameSchema } from "@checkstack/secrets-common";

/** Why a secret name is not usable, or `undefined` when it is. */
export function secretNameProblem({ name }: { name: string }): string | undefined {
  if (name === "") return "Enter a name.";
  const parsed = secretNameSchema.safeParse(name);
  return parsed.success ? undefined : parsed.error.issues[0]?.message;
}

const Section: React.FC<{
  existing: readonly string[];
  onCreated: (name: string) => void;
}> = ({ existing, onCreated }) => {
  const client = usePluginClient(SecretsApi);
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | undefined>();
  const create = client.createSecret.useGatedMutation({
    onSuccess: ({ name: created }) => {
      setOpen(false);
      setName("");
      setValue("");
      onCreated(created);
    },
    onError: (failure) => setError(extractErrorMessage(failure)),
  });
  // A caller who cannot create secrets never sees the option.
  if (!create.allowed) return null;
  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-full justify-start"
        onClick={() => setOpen(true)}
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        New secret...
      </Button>
    );
  }
  const problem =
    name === ""
      ? undefined
      : (secretNameProblem({ name }) ??
        (existing.includes(name) ? "A secret with this name already exists." : undefined));
  const ready = name !== "" && value !== "" && problem === undefined && !create.isPending;
  return (
    <form
      className="space-y-2 border-t border-border pt-2"
      aria-label="New secret"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        setError(undefined);
        create.mutate({ name, value });
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="new-secret-name">Name</Label>
        <Input
          id="new-secret-name"
          value={name}
          placeholder="api_password"
          invalid={problem !== undefined}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
        {problem && (
          <p className="text-xs text-destructive" role="alert">
            {problem}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="new-secret-value">Value</Label>
        <Input
          id="new-secret-value"
          type="password"
          value={value}
          autoComplete="new-password"
          onChange={(event) => setValue(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">Stored encrypted. It is never shown again.</p>
      </div>
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!ready}>
          Create and insert
        </Button>
      </div>
    </form>
  );
};

/**
 * "New secret...": name and value, created through the secrets plugin's own
 * `createSecret` with the caller's permissions, then inserted. Renders nothing
 * where there is no RPC (a story) or the caller may not create secrets.
 */
export const SecretCreate: React.FC<{
  existing: readonly string[];
  onCreated: (name: string) => void;
}> = (props) => {
  const rpc = useOptionalApi(rpcApiRef);
  return rpc ? <Section {...props} /> : null;
};

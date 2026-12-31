import React from "react";
import { Plus } from "lucide-react";
import { requiredMessage, userFacingErrorText } from "@checkstack/common";
import {
  accessApiRef,
  rpcApiRef,
  useApi,
  useOptionalApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  Button,
  CancelButton,
  FormRow,
  Input,
  FormError,
} from "@checkstack/ui";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
} from "@checkstack/auth-frontend";
import {
  SecretsApi,
  secretNameSchema,
  secretsAccess,
  secretsResourceTypes,
} from "@checkstack/secrets-common";

/** Why a secret name is not usable, or `undefined` when it is. */
export function secretNameProblem({ name }: { name: string }): string | undefined {
  if (name === "") return requiredMessage({ field: "name" });
  const parsed = secretNameSchema.safeParse(name);
  return parsed.success ? undefined : parsed.error.issues[0]?.message;
}

/**
 * Whether the inline form can submit. A caller without the global manage rule
 * creates through a team grant, so an owning team must be picked first (the
 * server rejects an un-owned create from them).
 */
export function canSubmitSecret({
  name,
  value,
  problem,
  pending,
  allowGlobal,
  teamId,
}: {
  name: string;
  value: string;
  problem: string | undefined;
  pending: boolean;
  allowGlobal: boolean;
  teamId: string | null;
}): boolean {
  return name !== "" && value !== "" && problem === undefined && !pending && (allowGlobal || teamId !== null);
}

const Section: React.FC<{
  existing: readonly string[];
  onCreated: (name: string) => void;
}> = ({ existing, onCreated }) => {
  const client = usePluginClient(SecretsApi);
  const accessApi = useApi(accessApiRef);
  // The global rule lets the caller create an un-owned secret; without it they
  // may create only through a team grant and must name the owning team.
  const { hasGlobal } = accessApi.useResourceAccess({
    accessRule: secretsAccess.secret.manage,
    objectType: secretsResourceTypes.secret,
    resourceIds: [],
  });
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [value, setValue] = React.useState("");
  const [teamId, setTeamId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | undefined>();
  const [ownerError, setOwnerError] = React.useState<string | null>(null);
  const create = client.createSecret.useGatedMutation({
    onSuccess: ({ name: created }) => {
      setOpen(false);
      setName("");
      setValue("");
      setTeamId(null);
      onCreated(created);
    },
    onError: (failure) => {
      const inline = teamCreateErrorMessage(failure);
      if (inline) setOwnerError(inline);
      else setError(userFacingErrorText({ error: failure, fallback: "Could not create the secret." }));
    },
  });
  // A caller who cannot create secrets (no global rule, no team grant) never sees the option.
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
  const ready = canSubmitSecret({
    name,
    value,
    problem,
    pending: create.isPending,
    allowGlobal: hasGlobal,
    teamId,
  });
  return (
    <form noValidate
      className="space-y-2 border-t border-border pt-2"
      aria-label="New secret"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        setError(undefined);
        setOwnerError(null);
        create.mutate({ name, value, ...(teamId ? { teamId } : {}) });
      }}
    >
      <FormRow label="Name" htmlFor="new-secret-name" error={problem}>
        <Input
          id="new-secret-name"
          value={name}
          placeholder="API_PASSWORD"
          invalid={problem !== undefined}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
      </FormRow>
      <FormRow
        label="Value"
        htmlFor="new-secret-value"
        hint="Stored encrypted. It is never shown again."
      >
        <Input
          id="new-secret-value"
          type="password"
          value={value}
          autoComplete="new-password"
          onChange={(event) => setValue(event.target.value)}
        />
      </FormRow>
      <TeamOwnershipPicker
        value={teamId}
        onChange={setTeamId}
        allowGlobal={hasGlobal}
        label="Owning team"
        error={ownerError}
      />
      {error && (
        <FormError className="text-xs">{error}</FormError>
      )}
      <div className="flex justify-end gap-2">
        <CancelButton size="sm" onClick={() => setOpen(false)} />
        <Button type="submit" size="sm" disabled={!ready}>
          Create and use
        </Button>
      </div>
    </form>
  );
};

/**
 * "New secret...": name, value and owning team, created through the secrets
 * plugin's own `createSecret` with the caller's permissions, then handed back.
 * A global manager may leave the secret un-owned; a caller who may create only
 * through a team grant must pick the owning team. Renders nothing where there
 * is no RPC (a story) or the caller may not create secrets.
 */
export const SecretCreate: React.FC<{
  existing: readonly string[];
  onCreated: (name: string) => void;
}> = (props) => {
  const rpc = useOptionalApi(rpcApiRef);
  return rpc ? <Section {...props} /> : null;
};

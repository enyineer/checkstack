import React from "react";
import { Input } from "@checkstack/ui";
import { KeyRound } from "lucide-react";
import { isValidEnvName, type SecretBinding } from "../logic/import-review.logic";

/**
 * Binds a typed credential to a stored secret: the name the steps read
 * (`${{ env.PASSWORD }}`) and the secret behind it. The secret is picked from
 * the existing names or typed (a secret created next still works), and the
 * value of a secret is never shown.
 */
export const SecretBindRow: React.FC<{
  idPrefix: string;
  binding: SecretBinding;
  onChange: (next: SecretBinding) => void;
  secretNames: readonly string[];
  error?: string;
  disabled?: boolean;
}> = ({ idPrefix, binding, onChange, secretNames, error, disabled }) => {
  const listId = `${idPrefix}-secrets`;
  const envInvalid = !isValidEnvName({ name: binding.envName });
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-secret`} className="flex items-center gap-1 text-xs font-medium">
          <KeyRound className="h-3 w-3" aria-hidden />
          Secret
        </label>
        <Input
          id={`${idPrefix}-secret`}
          list={listId}
          value={binding.secretName}
          placeholder={secretNames.length > 0 ? "Choose or type a secret name" : "Type a secret name"}
          disabled={disabled}
          invalid={error !== undefined && binding.secretName.trim().length === 0}
          onChange={(event) => onChange({ ...binding, secretName: event.target.value })}
        />
        <datalist id={listId}>
          {secretNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </div>
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-env`} className="text-xs font-medium">
          Name in the steps
        </label>
        <Input
          id={`${idPrefix}-env`}
          value={binding.envName}
          className="font-mono"
          disabled={disabled}
          invalid={envInvalid}
          onChange={(event) => onChange({ ...binding, envName: event.target.value })}
        />
        <p className="text-xs text-muted-foreground">
          Steps read it as <code className="font-mono">{`\${{ env.${envInvalid ? "NAME" : binding.envName} }}`}</code>
        </p>
      </div>
      {error && (
        <p className="text-xs text-status-down-text sm:col-span-2" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

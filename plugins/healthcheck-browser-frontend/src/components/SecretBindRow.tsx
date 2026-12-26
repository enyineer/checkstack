import React from "react";
import { FormError, FormGrid, FormRow, Input } from "@checkstack/ui";
import { SecretPicker } from "@checkstack/secrets-frontend";
import { KeyRound } from "lucide-react";
import { isValidEnvName, type SecretBinding } from "../logic/import-review.logic";

/**
 * Binds a typed credential to a stored secret: the name the steps read
 * (`${{ env.PASSWORD }}`) and the secret behind it. The secret is picked with
 * the platform's secret picker (search the stored secrets, or create one
 * inline), and the value of a secret is never shown.
 */
export const SecretBindRow: React.FC<{
  idPrefix: string;
  binding: SecretBinding;
  onChange: (next: SecretBinding) => void;
  secretNames: readonly string[];
  error?: string;
  disabled?: boolean;
}> = ({ idPrefix, binding, onChange, secretNames, error, disabled }) => {
  const envInvalid = !isValidEnvName({ name: binding.envName });
  return (
    <div className="space-y-2">
      <FormGrid columns={2}>
        <FormRow
          label="Secret"
          size="sm"
          icon={<KeyRound className="h-3 w-3" aria-hidden />}
          htmlFor={`${idPrefix}-secret`}
        >
          <SecretPicker
            id={`${idPrefix}-secret`}
            variant="field"
            label="Secret"
            value={binding.secretName}
            placeholder="Choose or create a secret"
            secretNames={secretNames}
            disabled={disabled === true}
            invalid={error !== undefined && binding.secretName.trim().length === 0}
            onPick={(secretName) => onChange({ ...binding, secretName })}
          />
        </FormRow>
        <FormRow
          label="Name in the steps"
          size="sm"
          htmlFor={`${idPrefix}-env`}
          hint={
            <>
              Steps read it as <code className="font-mono">{`\${{ env.${envInvalid ? "NAME" : binding.envName} }}`}</code>
            </>
          }
        >
          <Input
            id={`${idPrefix}-env`}
            value={binding.envName}
            className="font-mono"
            disabled={disabled}
            invalid={envInvalid}
            onChange={(event) => onChange({ ...binding, envName: event.target.value })}
          />
        </FormRow>
      </FormGrid>
      {error && <FormError>{error}</FormError>}
    </div>
  );
};

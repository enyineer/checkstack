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
 *
 * The name is applied when the user leaves the field, never while typing: a
 * half-typed name can be one another step reads.
 */
export const SecretBindRow: React.FC<{
  idPrefix: string;
  binding: SecretBinding;
  onChange: (next: SecretBinding) => void;
  secretNames: readonly string[];
  /** Why this name cannot be used; the name is then not applied. Absent: `error` reports it. */
  checkName?: (envName: string) => string | undefined;
  error?: string;
  disabled?: boolean;
}> = ({ idPrefix, binding, onChange, secretNames, checkName, error, disabled }) => {
  /** What is typed but not applied. */
  const [draft, setDraft] = React.useState<string>();
  const [refused, setRefused] = React.useState<string>();
  const shownName = draft ?? binding.envName;
  const envInvalid = !isValidEnvName({ name: shownName });
  const discardDraft = () => {
    setDraft(undefined);
    setRefused(undefined);
  };
  const applyName = () => {
    if (draft === undefined) return;
    const problem = draft === binding.envName ? undefined : checkName?.(draft);
    setRefused(problem);
    if (problem !== undefined) return;
    setDraft(undefined);
    if (draft !== binding.envName) onChange({ ...binding, envName: draft });
  };
  const shownError = refused ?? error;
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
            onPick={(secretName) => {
              // A name that was refused is not the binding's: the row shows the one that is.
              discardDraft();
              onChange({ ...binding, secretName });
            }}
          />
        </FormRow>
        <FormRow
          label="Name in the steps"
          size="sm"
          htmlFor={`${idPrefix}-env`}
          hint={
            <>
              Steps read it as <code className="font-mono">{`\${{ env.${envInvalid ? "NAME" : shownName} }}`}</code>
            </>
          }
        >
          <Input
            id={`${idPrefix}-env`}
            value={shownName}
            className="font-mono"
            disabled={disabled}
            invalid={envInvalid || refused !== undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setRefused(undefined);
            }}
            onBlur={applyName}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              // Enter applies the name; it does not submit the form around it.
              event.preventDefault();
              applyName();
            }}
          />
        </FormRow>
      </FormGrid>
      {shownError && <FormError>{shownError}</FormError>}
    </div>
  );
};

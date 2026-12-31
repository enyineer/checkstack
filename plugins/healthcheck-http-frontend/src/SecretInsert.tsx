import React from "react";
import { SecretPicker } from "@checkstack/secrets-frontend";
import { useFlowEditor } from "./flow-context";

/**
 * "Insert secret": pick one of the stored secrets (or create one); the field
 * gets `${{ env.NAME }}` and the flow's secret mapping is updated for you. The
 * secret's value is never shown here.
 */
export const SecretInsert: React.FC<{
  /** Called with the text to put into the field. */
  onInsert: (reference: string) => void;
  label: string;
}> = ({ onInsert, label }) => {
  const { secretNames, canInsertSecrets, referenceSecret, disabled } = useFlowEditor();
  return (
    <SecretPicker
      secretNames={secretNames}
      label={label}
      disabled={disabled || !canInsertSecrets}
      unavailableHint="Secrets cannot be changed in this form."
      onPick={(name) => onInsert(referenceSecret({ secretName: name }))}
    />
  );
};

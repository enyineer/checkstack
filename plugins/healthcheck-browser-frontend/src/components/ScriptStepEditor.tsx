import React from "react";
import { CodeEditor } from "@checkstack/ui";
import { SCRIPT_HELP, scriptTypeDefinitions } from "../logic/script-context";

/**
 * The code of a script step: the repository's code editor (the one script
 * checks and automations use) with `page`, `expect`, `vars` and `secrets`
 * typed, so completion and hover work. The script runs inside the sandboxed
 * browser worker.
 */
export const ScriptStepEditor: React.FC<{
  id: string;
  code: string;
  onChange: (code: string) => void;
  /** Secret names the check maps into the steps (their env names). */
  secretNames: readonly string[];
  disabled?: boolean;
}> = ({ id, code, onChange, secretNames, disabled }) => {
  const typeDefinitions = React.useMemo(() => scriptTypeDefinitions({ secretNames }), [secretNames]);
  return (
    <div className="space-y-1.5">
      <CodeEditor
        id={id}
        value={code}
        onValueChange={onChange}
        language="javascript"
        minHeight="180px"
        readOnly={disabled}
        typeDefinitions={typeDefinitions}
      />
      <p className="text-xs text-muted-foreground">{SCRIPT_HELP}</p>
    </div>
  );
};

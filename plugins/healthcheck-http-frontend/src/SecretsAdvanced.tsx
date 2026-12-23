import React from "react";
import {
  Disclosure,
  Panel,
  Subheading,
} from "@checkstack/ui";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { describeSecretEnv, type SecretEnv } from "./secrets.logic";

/**
 * The secrets this flow may read, as the editor keeps them (read only). They
 * are added when you use "Insert secret" and removed when no step uses them.
 */
export const SecretsAdvanced: React.FC<{
  secretEnv: SecretEnv | undefined;
  steps: readonly RequestStep[];
}> = ({ secretEnv, steps }) => {
  const rows = describeSecretEnv({ secretEnv, steps });
  return (
    <Disclosure label="Advanced" summary={rows.length === 0 ? undefined : `${rows.length} secret${rows.length === 1 ? "" : "s"}`}>
      <Panel surface="inset" className="mt-2 space-y-2">
        <Subheading headingLevel={4}>Secrets this flow can read</Subheading>
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            None. Use Insert secret in a URL, header or body to bring in a stored secret.
          </p>
        ) : (
          <ul className="space-y-1 text-xs" aria-label="Secrets of this flow">
            {rows.map((row) => (
              <li key={row.envName} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <code className="[overflow-wrap:anywhere] font-mono">{`\${{ env.${row.envName} }}`}</code>
                <span className="text-muted-foreground">uses</span>
                <span className="[overflow-wrap:anywhere] font-mono">{row.secretName ?? "a custom value"}</span>
                {!row.used && <span className="text-muted-foreground">(no step uses it)</span>}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Managed for you. The values are never shown, and are hidden in traces and run output.
        </p>
      </Panel>
    </Disclosure>
  );
};

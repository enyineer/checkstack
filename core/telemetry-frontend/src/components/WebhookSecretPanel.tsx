import { CopyableValue, Panel } from "@checkstack/ui";
import type { WebhookInfo } from "@checkstack/telemetry-common";

export interface WebhookSecretPanelProps {
  info: WebhookInfo;
}

/**
 * Reveals a webhook endpoint's path and its secret, shown exactly ONCE (the
 * backend keeps only the secret's hash). Used after creating a webhook-mode
 * source and after rotating its secret. The path is a plain copyable value; the
 * secret carries `CopyableValue`'s shown-once warning.
 */
export function WebhookSecretPanel({ info }: WebhookSecretPanelProps) {
  return (
    <Panel surface="inset" padding="lg" className="space-y-3">
      <CopyableValue value={info.path} noun="Webhook URL" />
      <CopyableValue
        value={info.secret}
        noun="Webhook secret"
        shownOnce
        warningMessage="Store this secret securely. It signs requests to the endpoint and will not be shown again."
      />
    </Panel>
  );
}

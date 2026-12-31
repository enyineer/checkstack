import { ShownOnceDialog } from "@checkstack/ui";
import type { PushInfo, TelemetrySignal, WebhookInfo } from "@checkstack/telemetry-common";
import { PushSnippetsPanel } from "./PushSnippetsPanel";

/**
 * The secret a source got when it was created or its secret was replaced. A
 * source is either called on a webhook address or sent to with a token.
 */
export type SourceSecret =
  | { kind: "webhook"; info: WebhookInfo }
  | { kind: "push"; info: PushInfo };

export interface SourceSecretDialogProps {
  secret: SourceSecret;
  /** What the source sends: decides which snippets show. */
  signals: TelemetrySignal[];
  /** The reader is done with it. Forget the secret here. */
  onClose: () => void;
}

/** Shows the token or webhook secret of a source, the one time it exists. */
export function SourceSecretDialog({ secret, signals, onClose }: SourceSecretDialogProps) {
  const onOpenChange = (open: boolean) => {
    if (!open) onClose();
  };
  if (secret.kind === "webhook") {
    const origin = globalThis.window?.location.origin ?? "";
    return (
      <ShownOnceDialog
        open
        onOpenChange={onOpenChange}
        noun="webhook secret"
        value={secret.info.secret}
        hint="The service signs its requests with it. Lost it? Replace the secret to get a new one."
        details={[{ label: "Webhook address", value: `${origin}${secret.info.path}` }]}
      />
    );
  }
  return (
    <ShownOnceDialog
      open
      onOpenChange={onOpenChange}
      noun="source token"
      value={secret.info.token}
      hint="Put it into the tool that sends the data. Lost it? Replace the token to get a new one."
    >
      {({ markCopied }) => (
        <PushSnippetsPanel
          endpoints={secret.info.endpoints}
          signals={signals}
          token={secret.info.token}
          onCopied={markCopied}
        />
      )}
    </ShownOnceDialog>
  );
}

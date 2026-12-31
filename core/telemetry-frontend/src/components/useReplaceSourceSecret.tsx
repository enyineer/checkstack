import { useState, type ReactNode } from "react";
import { KeyRound } from "lucide-react";
import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { useConfirm, type RowActionCommand } from "@checkstack/ui";
import {
  TelemetryApi,
  type SourceTypeDescriptor,
  type TelemetrySignal,
  type TelemetrySource,
} from "@checkstack/telemetry-common";
import { isPushType, isWebhookType } from "../lib/source-form.logic";
import { SourceSecretDialog, type SourceSecret } from "./SourceSecretDialog";

/**
 * "Replace token" for the lists of sources: it asks first, because the old one
 * stops working at once, and then shows the new one. Render `dialog` once.
 */
export function useReplaceSourceSecret(): {
  /** The menu entry of one source. Empty when it has no secret or the reader may not replace it. */
  replaceActions: (props: {
    source: TelemetrySource;
    descriptor: SourceTypeDescriptor;
  }) => RowActionCommand[];
  dialog: ReactNode;
} {
  const client = usePluginClient(TelemetryApi);
  const accessApi = useApi(accessApiRef);
  const { confirmAction } = useConfirm();
  const [shown, setShown] = useState<{ secret: SourceSecret; signals: TelemetrySignal[] }>();
  // A new secret lets a tool send data: an administrator's right for all
  // sources at once, so one answer serves every row.
  const { allowed: canReplaceToken } = accessApi.useProcedureAccess(
    TelemetryApi.contract.rotatePushToken,
  );
  const { allowed: canReplaceWebhook } = accessApi.useProcedureAccess(
    TelemetryApi.contract.rotateWebhookSecret,
  );
  const token = client.rotatePushToken.useMutation();
  const webhook = client.rotateWebhookSecret.useMutation();

  return {
    replaceActions: ({ source, descriptor }) => {
      const push = isPushType(descriptor);
      const allowed = push ? canReplaceToken : isWebhookType(descriptor) && canReplaceWebhook;
      if (!allowed) return [];
      const type = push ? "token" : "webhook secret";
      return [
        {
          label: `Replace ${type}`,
          icon: KeyRound,
          onClick: () =>
            void confirmAction({
              action: "replace",
              type,
              name: `the ${type} of ${source.name}`,
              effect: `The current ${type} stops working at once. Whatever uses it cannot send data until you give it the new one.`,
              run: async () => {
                const secret: SourceSecret = push
                  ? { kind: "push", info: await token.mutateAsync({ id: source.id }) }
                  : { kind: "webhook", info: await webhook.mutateAsync({ id: source.id }) };
                setShown({ secret, signals: descriptor.signals });
              },
            }),
        },
      ];
    },
    dialog: shown && <SourceSecretDialog {...shown} onClose={() => setShown(undefined)} />,
  };
}

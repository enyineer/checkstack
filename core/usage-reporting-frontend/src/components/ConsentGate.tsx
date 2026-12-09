import React from "react";
import {
  useKioskMode,
  usePluginClient,
} from "@checkstack/frontend-api";
import { UsageReportingApi } from "@checkstack/usage-reporting-common";
import { useUsageReportingStatus } from "../hooks";
import { shouldShowConsent } from "../logic/consent-visibility";
import { ConsentDialog } from "./ConsentDialog";

/**
 * Headless shell filler: opens the consent dialog for a platform admin who
 * has not decided yet (first login after install, or after an update that
 * added a category). The choice is required: the dialog cannot be dismissed. The backend only reports `needsDecision` to admins and
 * never when the environment fixes the level.
 */
export function ConsentGate(): React.ReactElement | null {
  const { signedIn, data: status } = useUsageReportingStatus();
  const kiosk = useKioskMode();
  const client = usePluginClient(UsageReportingApi);
  const setLevel = client.setLevel.useMutation();

  const open = shouldShowConsent({
    signedIn,
    kiosk: kiosk.active,
    status,
  });
  if (!open) return null;

  return (
    <ConsentDialog
      open
      onDecide={async (level) => {
        // The mutation refreshes the status, which closes the dialog.
        await setLevel.mutateAsync({ level });
      }}
    />
  );
}

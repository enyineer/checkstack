import { useEffect } from "react";
import type { AppQueryClient } from "@checkstack/frontend-api/host";
import { probeServer, startConnectionRecovery } from "./connection-recovery";

/** Loads failed reads again once the server is back (see `startConnectionRecovery`). */
export function ConnectionRecovery({
  queryClient,
  baseUrl,
}: {
  queryClient: AppQueryClient;
  baseUrl: string;
}): null {
  useEffect(
    () => startConnectionRecovery({ queryClient, probe: () => probeServer({ baseUrl }) }),
    [queryClient, baseUrl],
  );
  return null;
}

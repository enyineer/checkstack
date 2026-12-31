/// <reference lib="dom" />
import { useState, type ReactNode } from "react";
import { AppQueryClient } from "@checkstack/frontend-api/host";
import { QueryClientProvider } from "@tanstack/react-query";

/**
 * A throwaway `QueryClientProvider` for component tests that render a part of
 * the UI which reads query-backed hooks (display names, access) but are not
 * worth a full `renderPlugin`. Retries are off so a failing read fails fast.
 */
export function TestQueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new AppQueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

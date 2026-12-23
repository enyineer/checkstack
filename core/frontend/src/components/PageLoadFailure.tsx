import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { OFFLINE_ERROR_TEXT } from "@checkstack/common/host";
import { backoffMs, useRuntimeConfig } from "@checkstack/frontend-api";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
} from "@checkstack/ui";
import { probeServer } from "./connection-recovery";

/** The first wait before asking again whether the server is back; it doubles. */
const FIRST_WAIT_MS = 2000;

function reloadPage(): void {
  globalThis.location.reload();
}

/**
 * Whether the server is away right now. Once it was away and answers again,
 * `onBack` runs. A server that answers the first question is not the reason for
 * the failure, so `onBack` never runs then: a page that is broken for good
 * cannot reload itself in a loop.
 */
function useServerAway({ onBack }: { onBack: () => void }): boolean {
  const { baseUrl } = useRuntimeConfig();
  const [away, setAway] = useState(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (attempt: number) => {
      const answered = await probeServer({ baseUrl });
      if (stopped) return;
      if (answered) {
        if (attempt > 0) onBack();
        return;
      }
      setAway(true);
      timer = setTimeout(
        () => void ask(attempt + 1),
        backoffMs({ attempt, baseMs: FIRST_WAIT_MS }),
      );
    };
    void ask(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [baseUrl, onBack]);
  return away;
}

/**
 * A page (or the shell) that failed to load or to render. A failed download
 * cannot be repeated in place, so the way out is to load the whole page again.
 * When the download failed because the server is away, this says so and loads
 * the page by itself as soon as the server answers.
 */
export function PageLoadFailure({
  title,
  description,
  reload = reloadPage,
}: {
  title: string;
  description: string;
  /** Replaced in tests. */
  reload?: () => void;
}): React.ReactElement {
  const away = useServerAway({ onBack: reload });
  return (
    <div className="flex h-full items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-md">
        <Alert variant="error">
          <AlertIcon>
            <AlertTriangle className="h-4 w-4" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>{title}</AlertTitle>
            <AlertDescription>
              {away ? `${OFFLINE_ERROR_TEXT} Trying again...` : description}
            </AlertDescription>
            <div className="pt-2">
              <Button variant="secondary" size="sm" onClick={reload}>
                Reload page
              </Button>
            </div>
          </AlertContent>
        </Alert>
      </div>
    </div>
  );
}

import { AlertCircle, RefreshCw } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  CopyButton,
} from "@checkstack/ui";

/**
 * Why there is no answer, once and in full, right under the question. "Try
 * again" asks the same question; it is missing when the failed answer already
 * changed something, because the same question would change it twice.
 */
export function ChatErrorNotice({
  error,
  canRetry,
  onRetry,
}: {
  error: string;
  canRetry: boolean;
  onRetry: () => void;
}) {
  return (
    <Alert tone="danger">
      <AlertIcon>
        <AlertCircle className="h-4 w-4" />
      </AlertIcon>
      <AlertContent className="min-w-0 flex-1 space-y-2">
        <AlertTitle>The assistant could not answer</AlertTitle>
        <AlertDescription className="[overflow-wrap:anywhere]">
          {error}
          {canRetry
            ? null
            : " It already made the changes shown above, so check them before you ask again."}
        </AlertDescription>
        <div className="flex flex-wrap gap-2">
          {canRetry ? (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          ) : null}
          <CopyButton value={error} noun="error" text="Copy" variant="ghost" />
        </div>
      </AlertContent>
    </Alert>
  );
}

/**
 * The server ended the answer on purpose because it is restarting (a rolling
 * deploy). Not a failure: the answer so far is kept and the question is stored.
 */
export function ChatPausedNotice({ onResume }: { onResume: () => void }) {
  return (
    <Alert tone="info">
      <AlertIcon>
        <RefreshCw className="h-4 w-4" />
      </AlertIcon>
      <AlertContent className="min-w-0 flex-1 space-y-2">
        <AlertTitle>The server restarted</AlertTitle>
        <AlertDescription>The answer was paused. Your message is saved.</AlertDescription>
        <Button size="sm" variant="secondary" onClick={onResume}>
          Resume
        </Button>
      </AlertContent>
    </Alert>
  );
}

import React from "react";
import { AlertCircle } from "lucide-react";
import { extractErrorMessage } from "@checkstack/common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "./Alert";
import { cn } from "../utils";
import { Button } from "./Button";

interface QueryErrorStateProps {
  /**
   * The error captured from a failed query (e.g. TanStack Query's `error`).
   * Funnelled through {@link extractErrorMessage} so callers don't have to
   * narrow the type at every call site.
   */
  error: unknown;
  /**
   * Invoked when the user clicks the "Retry" button. Wire this to the
   * underlying `refetch()` of the failing query.
   */
  onRetry: () => void;
  /**
   * Optional resource name to personalise the headline, e.g.
   * `resource="checks"` -> "Could not load checks".
   */
  resource?: string;
  /**
   * `compact`: one muted-destructive line with an inline "Retry" link, for a
   * popover, a picker or a card row where the full Alert is too heavy. The
   * message and `onRetry` contract are the same. Default is the full Alert.
   */
  compact?: boolean;
  className?: string;
}

/**
 * QueryErrorState - canonical inline error UI for failed list / detail
 * queries. Renders an `error`-variant {@link Alert} with the extracted
 * error message and a Retry button.
 */
export const QueryErrorState: React.FC<QueryErrorStateProps> = ({
  error,
  onRetry,
  resource,
  compact = false,
  className,
}) => {
  const message = extractErrorMessage(error);
  const title = resource ? `Could not load ${resource}` : "Something went wrong";

  if (compact) {
    return (
      <p
        role="alert"
        className={cn("text-sm text-destructive", className)}
      >
        {resource ? `${title}. ` : ""}
        {message}{" "}
        <Button variant="link" size="inline" onClick={onRetry}>
          Retry
        </Button>
      </p>
    );
  }

  return (
    <Alert variant="error" className={className}>
      <AlertIcon>
        <AlertCircle className="h-4 w-4" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </AlertContent>
      <Button
        variant="secondary"
        size="sm"
        onClick={onRetry}
        className="shrink-0"
      >
        Retry
      </Button>
    </Alert>
  );
};

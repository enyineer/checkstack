import React from "react";
import { AlertCircle, CloudOff } from "lucide-react";
import {
  GENERIC_ERROR_TEXT,
  loadErrorText,
  userFacingError,
  type UserFacingError,
} from "@checkstack/common";
import { MISSING_ERROR_TEXT, resourceThing } from "@checkstack/common/host";
import { AccessDeniedPanel } from "./AccessDenied";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
} from "./Alert";
import { Button } from "./Button";
import { Disclosure } from "./Disclosure";
import { useShowErrorDetails } from "./errorDetails";
import { cn } from "../utils";

export interface QueryErrorStateProps {
  /**
   * The error of the failed read. It is put into plain words here (see
   * `userFacingError`); never build the sentence yourself.
   */
  error: unknown;
  /**
   * Invoked when the user clicks "Try again". Wire this to the `refetch()` of
   * the failed read. Omit it when trying again cannot help.
   */
  onRetry?: () => void;
  /**
   * What could not be loaded: `resource="systems"` reads "Could not load the
   * systems.". Bring your own first word when "the" is wrong ("your teams",
   * "this run", "what you follow").
   */
  resource?: string;
  /**
   * The whole title, for a public page that should say something else than
   * "Could not load ...": "This status page is not available right now."
   */
  title?: string;
  /**
   * What the failure means for the rest of the page, in one sentence: "The
   * status reflects health checks only."
   */
  hint?: string;
  /**
   * `compact`: one line with an inline "Try again" link, for a popover, a
   * picker or a card row where the full Alert is too heavy. It has no
   * "Details". Default is the full Alert.
   */
  compact?: boolean;
  className?: string;
}

/**
 * The sentence under the title. The server's own words can name what only the
 * people who run Checkstack should read, so everybody else gets the general
 * sentence.
 */
function readableText({
  failure: { kind, message },
  insider,
  publicTitle,
}: {
  failure: Pick<UserFacingError, "kind" | "message">;
  insider: boolean;
  publicTitle: boolean;
}): string {
  // A failed read is asked again by the app itself. The title of a public page
  // has said what is wrong, and its readers do not know what Checkstack is.
  if (kind === "offline") return publicTitle ? "Trying again..." : `${message} Trying again...`;
  if (insider) return message;
  if (kind === "other") return GENERIC_ERROR_TEXT;
  if (kind === "missing") return MISSING_ERROR_TEXT;
  return message;
}

/**
 * QueryErrorState - the one way to say that something could not be loaded.
 *
 * - A server fault, a lost connection and every other failure read as one plain
 *   sentence with "Try again". The raw text is folded away under "Details", for
 *   signed-in people only (`ErrorDetailsProvider`).
 * - A refusal (403) is not a failure: it renders "Access denied" with the way
 *   back and no "Try again", which could not help.
 */
export const QueryErrorState: React.FC<QueryErrorStateProps> = ({
  error,
  onRetry,
  resource,
  title: ownTitle,
  hint,
  compact = false,
  className,
}) => {
  const showDetails = useShowErrorDetails();
  const { kind, message, details } = userFacingError({ error });
  const thing = resource === undefined ? "this" : resourceThing({ resource });
  const title = ownTitle ?? loadErrorText({ thing });
  const text = readableText({ failure: { kind, message }, insider: showDetails, publicTitle: ownTitle !== undefined });

  if (kind === "denied") {
    const denied = `You do not have access to ${thing}.`;
    return compact ? (
      <p className={cn("text-sm text-muted-foreground", className)}>{denied}</p>
    ) : (
      <AccessDeniedPanel reason={denied} ask="Ask an administrator." className={className} />
    );
  }

  if (compact) {
    return (
      <p role="alert" className={cn("text-sm text-destructive", className)}>
        {resource || ownTitle ? `${title} ` : ""}
        {text}
        {hint && ` ${hint}`}
        {onRetry && (
          <>
            {" "}
            <Button variant="link" size="inline" onClick={onRetry}>
              Try again
            </Button>
          </>
        )}
      </p>
    );
  }

  return (
    <Alert tone="danger" className={className}>
      <AlertIcon>
        {kind === "offline" ? (
          <CloudOff className="h-4 w-4" />
        ) : (
          <AlertCircle className="h-4 w-4" />
        )}
      </AlertIcon>
      <AlertContent>
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>
          {text}
          {hint && ` ${hint}`}
        </AlertDescription>
        {showDetails && details && (
          <Disclosure label="Details" className="text-xs">
            <p className="font-mono text-muted-foreground [overflow-wrap:anywhere]">
              {details}
            </p>
          </Disclosure>
        )}
        {onRetry && (
          <div className="pt-2">
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}
      </AlertContent>
    </Alert>
  );
};

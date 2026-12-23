import React from "react";
import { Link } from "react-router";
import {
  useDeclarePageWithoutContent,
  useFindabilityPageEvent,
} from "@checkstack/frontend-api";
import { usePageTitle } from "../hooks/documentTitle";
import { cn } from "../utils";
import { Button } from "./Button";
import { PageWayOut } from "./pageWayOut";

interface MissingPageProps {
  title: string;
  message: string;
  note?: string;
  actions: React.ReactNode;
  className?: string;
}

/** The whole page of something that is not there: one title, one sentence, a way on. */
function MissingPage({
  title,
  message,
  note,
  actions,
  className,
}: MissingPageProps): React.ReactElement {
  usePageTitle(title);
  // No star, no "Live": there is no object to keep and nothing to be fresh.
  useDeclarePageWithoutContent();
  // Counted as a dead end when an admin turned findability telemetry on.
  useFindabilityPageEvent("page.notFound");
  return (
    <div className={cn("w-full max-w-prose space-y-4 pb-8", className)}>
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-foreground">{title}</h1>
        <p className="text-foreground">{message}</p>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}

export interface NotFoundProps {
  /** What is missing, as a singular noun in lower case: `"system"`, `"SLO"`. */
  subject: string;
  /** The list the thing would be in: the button reads "Back to {label}". */
  backTo: {
    /** The list's name as it is written inside a sentence: `"systems"`. */
    label: string;
    to: string;
  };
  className?: string;
}

/**
 * The page of an object that is not there. It REPLACES the page: render it
 * instead of `PageLayout`, never inside it, so nothing of the object (title,
 * star, freshness) stays around it.
 *
 * Render it for a read that was DENIED on that one object too. The text is the
 * same on purpose: a person without access must not learn whether the object
 * exists.
 */
export function NotFound({
  subject,
  backTo,
  className,
}: NotFoundProps): React.ReactElement {
  const name = `${subject.charAt(0).toUpperCase()}${subject.slice(1)}`;
  return (
    <MissingPage
      title={`${name} not found`}
      message={`This ${subject} does not exist or was deleted.`}
      note="You also see this page if you do not have access to it."
      actions={
        <Button asChild>
          <Link to={backTo.to}>Back to {backTo.label}</Link>
        </Button>
      }
      className={className}
    />
  );
}

/** The page of an address that leads nowhere (the app's catch-all route). */
export function PageNotFound({
  className,
}: {
  className?: string;
}): React.ReactElement {
  return (
    <MissingPage
      title="Page not found"
      message="This page does not exist or was moved."
      actions={<PageWayOut />}
      className={className}
    />
  );
}

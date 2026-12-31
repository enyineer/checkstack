import React from "react";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle, linkClass } from "@checkstack/ui";
import { MonitorOff } from "lucide-react";

/** Where the browser images are documented. */
export const BROWSER_DOCS_URL = docsPath({ slug: APP_DOC_SLUGS.runBrowserChecks });

/**
 * Said at the top of the step editor when this server cannot run browser
 * checks (no browser in the image, or a sandbox the node does not allow). The
 * steps can still be edited, but the check does not run here, so the notice says
 * so and what makes it run. The names of the images are in the guide.
 */
export const UnavailableNotice: React.FC<{ reason: string }> = ({ reason }) => (
  <Alert tone="warning" role="alert" data-testid="browser-unavailable">
    <AlertIcon>
      <MonitorOff aria-hidden />
    </AlertIcon>
    <AlertContent>
      <AlertTitle>{reason}</AlertTitle>
      <AlertDescription>
        You can build the steps now. The check runs once an administrator adds a browser, or on a satellite that has
        one.{" "}
        <a className={linkClass} href={BROWSER_DOCS_URL} target="_blank" rel="noreferrer">
          Set up browser checks
        </a>
      </AlertDescription>
    </AlertContent>
  </Alert>
);

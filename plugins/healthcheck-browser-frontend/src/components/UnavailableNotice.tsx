import React from "react";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle } from "@checkstack/ui";
import { MonitorOff } from "lucide-react";

/** Where the browser images are documented. */
export const BROWSER_DOCS_URL = docsPath({ slug: APP_DOC_SLUGS.runBrowserChecks });

/**
 * Said at the top of the step editor when this server cannot run browser
 * checks (no browser in the image, or a sandbox the node does not allow). The
 * steps can still be edited, but the check will not run here, so the notice is
 * explicit and never leaves the user thinking "Test" or the schedule will work.
 */
export const UnavailableNotice: React.FC<{ reason: string }> = ({ reason }) => (
  <Alert variant="warning" role="alert" data-testid="browser-unavailable">
    <AlertIcon>
      <MonitorOff aria-hidden />
    </AlertIcon>
    <AlertContent>
      <AlertTitle>Browser checks cannot run on this server</AlertTitle>
      <AlertDescription className="space-y-1">
        <span className="block">{reason}</span>
        <span className="block">
          You can still build and edit the steps, but Test and scheduled runs will fail until the check runs on a node
          with a browser: use the <strong>checkstack-browser</strong> image, or pick a satellite that runs the{" "}
          <strong>checkstack-satellite-browser</strong> image.{" "}
          <a className="font-medium underline underline-offset-2" href={BROWSER_DOCS_URL} target="_blank" rel="noreferrer">
            Read how to set it up
          </a>
          .
        </span>
      </AlertDescription>
    </AlertContent>
  </Alert>
);

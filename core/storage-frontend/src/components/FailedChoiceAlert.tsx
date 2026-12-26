import React from "react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertTitle,
  Button,
} from "@checkstack/ui";
import type { FailedChoice } from "../useChooseStorage";

/** The chosen option did not pass its test, so files keep going where they went. */
export const FailedChoiceAlert: React.FC<{
  failed: FailedChoice;
  /** Opens its settings; leave it out on the page that shows them already. */
  onSetup?: () => void;
}> = ({ failed, onSetup }) => (
  <Alert tone="danger">
    <AlertContent>
      <AlertTitle>
        {failed.adapter.displayName} did not pass its test, so nothing was
        changed
      </AlertTitle>
      <AlertDescription>
        {failed.reason}
        {onSetup && (
          <div className="mt-2">
            <Button size="sm" variant="secondary" onClick={onSetup}>
              Open its settings
            </Button>
          </div>
        )}
      </AlertDescription>
    </AlertContent>
  </Alert>
);

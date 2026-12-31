import React from "react";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertContent, AlertDescription, AlertIcon } from "@checkstack/ui";
import { coverageWarning, type CoverageInput } from "./situationCoverage.logic";

/** Shown while a source of the situation could not be read. */
export const SituationCoverageWarning: React.FC<CoverageInput> = (coverage) => {
  const text = coverageWarning(coverage);
  if (!text) return null;
  return (
    <Alert tone="warning" className="mb-4" data-testid="situation-coverage-warning">
      <AlertIcon>
        <AlertTriangle className="h-4 w-4" />
      </AlertIcon>
      <AlertContent>
        <AlertDescription>{text}</AlertDescription>
      </AlertContent>
    </Alert>
  );
};

import React from "react";
import { CheckCircle2, ShieldExclamationPoint} from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Disclosure,
  Panel,
  Subheading,
} from "@checkstack/ui";
import type { CheckerResultModel } from "./access-checker.logic";

/**
 * The traced answer of `auth.explainAccess`: allowed or denied, every grant that
 * allows it, every blocker, and the cheapest fix when denied.
 */
export const ExplainResultView: React.FC<{ model: CheckerResultModel }> = ({
  model,
}) => {
  const allowed = model.tone === "allowed";
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      <Alert tone={allowed ? "success" : "danger"}>
        <AlertIcon>
          {allowed ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <ShieldExclamationPoint className="h-4 w-4" />
          )}
        </AlertIcon>
        <AlertContent>
          <AlertTitle>{model.title}</AlertTitle>
          <AlertDescription>{model.summary}</AlertDescription>
        </AlertContent>
      </Alert>

      {model.sources.length > 0 && (
        <section aria-label="Why it is allowed">
          <Subheading headingLevel={4} className="mb-1">
            What allows it
          </Subheading>
          <ul className="flex flex-col gap-1.5">
            {model.sources.map((source, index) => (
              <Panel
                as="li"
                key={`${source.label}-${index}`}
                padding="none"
                className="px-3 py-2 text-sm"
              >
                <span className="font-medium text-foreground">
                  {source.label}.
                </span>{" "}
                <span className="text-muted-foreground">{source.detail}</span>
              </Panel>
            ))}
          </ul>
        </section>
      )}

      {model.blockers.length > 0 && (
        <section aria-label={allowed ? "What narrows it" : "What blocks it"}>
          <Subheading headingLevel={4} className="mb-1">
            {allowed ? "What narrows it" : "What blocks it"}
          </Subheading>
          <ul className="flex flex-col gap-1.5">
            {model.blockers.map((blocker, index) => (
              <Panel
                as="li"
                key={`${blocker.label}-${index}`}
                padding="none"
                className="px-3 py-2 text-sm"
              >
                <span className="font-medium text-foreground">
                  {blocker.label}.
                </span>{" "}
                <span className="text-muted-foreground">{blocker.detail}</span>
              </Panel>
            ))}
          </ul>
        </section>
      )}

      {model.cheapestFix && (
        <section aria-label="How to allow it">
          <Subheading headingLevel={4} className="mb-1">
            How to allow it
          </Subheading>
          <p className="rounded-md border border-border-strong bg-card px-3 py-2 text-sm text-foreground">
            {model.cheapestFix}
          </p>
          {model.otherOptions.length > 0 && (
            <>
              <h5 className="mb-1 mt-3 text-xs font-medium text-muted-foreground">
                Other ways
              </h5>
              <ul className="flex flex-col gap-1">
                {model.otherOptions.map((option, index) => (
                  <li
                    key={`${option.label}-${index}`}
                    className="text-sm text-muted-foreground"
                  >
                    <span className="font-medium text-foreground">
                      {option.label}
                    </span>{" "}
                    {option.detail}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {model.advanced.length > 0 && (
        <Panel padding="none" className="px-3 py-2 text-sm">
          <Disclosure label="Advanced">
            <ul className="mt-2 flex flex-col gap-1 font-mono text-xs text-muted-foreground">
              {model.advanced.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Disclosure>
        </Panel>
      )}
    </div>
  );
};

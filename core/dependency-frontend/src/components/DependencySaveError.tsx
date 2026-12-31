import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { userFacingErrorText } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { useResourceNames } from "@checkstack/auth-frontend";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Badge,
  FormError,
} from "@checkstack/ui";
import { cycleSystemIds } from "./dependencyEditor.logic";

/**
 * Why a dependency was not saved. A circle is shown as the chain of systems
 * that would close it; anything else as one line.
 */
export function DependencySaveError({ error }: { error: Error }) {
  const chainIds = cycleSystemIds({ error });
  const { names: systemNameMap } = useResourceNames({
    resourceType: catalogResourceTypes.system,
    ids: chainIds,
  });
  if (chainIds.length === 0) {
    return (
      <FormError>
        {userFacingErrorText({
          error,
          fallback: "Could not save the dependency.",
        })}
      </FormError>
    );
  }

  const chainNames = chainIds.map(
    (id) => systemNameMap.get(id) ?? "Unknown system",
  );

  return (
    <Alert tone="danger">
      <AlertIcon>
        <AlertTriangle className="h-4 w-4" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>These systems would depend on each other in a circle</AlertTitle>
        <AlertDescription>
          Remove one of the dependencies in the chain, or choose another system.
        </AlertDescription>
      <div className="flex items-center gap-1.5 flex-wrap py-1">
        {chainNames.map((name, i) => {
          const isFirst = i === 0;
          const isLast = i === chainNames.length - 1;
          // First and last are the same node (the cycle)
          const isCycleNode = isFirst || isLast;

          return (
            <React.Fragment key={`${name}-${String(i)}`}>
              <Badge
                variant={isCycleNode ? "destructive" : "outline"}
              >
                {isCycleNode && <RotateCcw className="h-3 w-3 mr-1 shrink-0" />}
                {name}
              </Badge>
              {!isLast && (
                <span className="text-muted-foreground text-xs">→</span>
              )}
            </React.Fragment>
          );
        })}
      </div>
      </AlertContent>
    </Alert>
  );
}

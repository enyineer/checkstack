import type React from "react";
import { Link } from "react-router";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { CatalogApi, catalogCreateSystemHref } from "@checkstack/catalog-common";
import { Button, SectionCard } from "@checkstack/ui";

/**
 * Home before the first system exists (fills triage's `TriageNoSystemsSlot`):
 * what to do first and one button for it, or whom to ask for somebody who may
 * not add systems. It stands where the health verdict will be.
 */
export const HomeWelcomeCard: React.FC = () => {
  const { allowed, loading } = useApi(accessApiRef).useProcedureAccess(
    CatalogApi.contract.createSystem,
  );
  if (loading) return null;
  return (
    <SectionCard title="Welcome to Checkstack">
      <div className="flex flex-col items-start gap-3 p-4">
        <p className="max-w-prose text-base">
          {allowed
            ? "Add the first system you want to watch, then a check for it. It takes about five minutes."
            : "There are no systems you can see yet. Ask an admin to add one or to give you access."}
        </p>
        {allowed && (
          <Button asChild>
            <Link to={catalogCreateSystemHref()}>Add a system</Link>
          </Button>
        )}
      </div>
    </SectionCard>
  );
};

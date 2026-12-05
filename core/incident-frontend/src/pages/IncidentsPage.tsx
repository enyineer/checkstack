import React from "react";
import { accessApiRef, useApi, wrapInSuspense } from "@checkstack/frontend-api";
import {
  incidentAccess,
  incidentResourceTypes,
} from "@checkstack/incident-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { PageLayout } from "@checkstack/ui";
import { AlertTriangle } from "lucide-react";
import { IncidentConfigPage } from "./IncidentConfigPage";
import { IncidentOverviewPage } from "./IncidentOverviewPage";

/**
 * The single "Incidents" sidebar destination. Users who can manage incidents
 * (globally, or via a team grant on an incident or a system) get the full
 * management table; everyone else - including anonymous visitors - gets the
 * read-only overview. This replaces the former separate "Incidents" and
 * "Manage Incidents" entries. The gate is the same surface check the
 * management page and its route guard use, so the two can never disagree.
 */
const IncidentsPageContent: React.FC = () => {
  const accessApi = useApi(accessApiRef);
  const { allowed: canManage, loading } = accessApi.useCanAccessType({
    accessRule: incidentAccess.incident.manage,
    objectType: incidentResourceTypes.incident,
    parentType: catalogResourceTypes.system,
  });

  if (loading) {
    return (
      <PageLayout title="Incidents" icon={AlertTriangle} loading allowed>
        {null}
      </PageLayout>
    );
  }

  return canManage ? <IncidentConfigPage /> : <IncidentOverviewPage />;
};

export const IncidentsPage = wrapInSuspense(IncidentsPageContent);

import React from "react";
import { accessApiRef, useApi, wrapInSuspense } from "@checkstack/frontend-api";
import {
  maintenanceAccess,
  maintenanceResourceTypes,
} from "@checkstack/maintenance-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { PageLayout } from "@checkstack/ui";
import { Wrench } from "lucide-react";
import { MaintenanceConfigPage } from "./MaintenanceConfigPage";
import { MaintenanceOverviewPage } from "./MaintenanceOverviewPage";

/**
 * The single "Maintenances" sidebar destination. Users who can manage
 * maintenances (globally, or via a team grant on a maintenance or a system) get
 * the full management table; everyone else - including anonymous visitors -
 * gets the read-only overview. This replaces the former separate
 * "Maintenances" and "Manage Maintenances" entries. The gate is the same
 * surface check the management page and its route guard use.
 */
const MaintenancesPageContent: React.FC = () => {
  const accessApi = useApi(accessApiRef);
  const { allowed: canManage, loading } = accessApi.useCanAccessType({
    accessRule: maintenanceAccess.maintenance.manage,
    objectType: maintenanceResourceTypes.maintenance,
    parentType: catalogResourceTypes.system,
  });

  if (loading) {
    return (
      <PageLayout title="Maintenances" icon={Wrench} loading allowed>
        {null}
      </PageLayout>
    );
  }

  return canManage ? <MaintenanceConfigPage /> : <MaintenanceOverviewPage />;
};

export const MaintenancesPage = wrapInSuspense(MaintenancesPageContent);

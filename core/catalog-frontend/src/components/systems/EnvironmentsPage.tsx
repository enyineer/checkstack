import React from "react";
import { wrapInSuspense } from "@checkstack/frontend-api";
import { PageLayout } from "@checkstack/ui";
import { CatalogManagement } from "../manage/CatalogManagement";
import { OrganizationDefaultEnvironmentCard } from "../OrganizationDefaultEnvironmentCard";

/**
 * Environments (`/systems/environments`): where systems run (production,
 * staging, regions). Every reader sees the list; create, edit, clone,
 * delete and system membership are gated per environment.
 */
const EnvironmentsPageContent: React.FC = () => (
  <PageLayout
    title="Environments"
    subtitle="Where your systems run, such as production and staging."
  >
    <OrganizationDefaultEnvironmentCard />
    <CatalogManagement section="environments" />
  </PageLayout>
);

export const EnvironmentsPage = wrapInSuspense(EnvironmentsPageContent);

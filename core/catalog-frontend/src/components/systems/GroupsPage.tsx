import React from "react";
import { wrapInSuspense } from "@checkstack/frontend-api";
import { PageLayout } from "@checkstack/ui";
import { CatalogManagement } from "../manage/CatalogManagement";

/**
 * Groups (`/systems/groups`): the system groups with their members. Every
 * reader sees the list; create, rename, reorder, delete and membership are
 * gated per group (global rule or a team grant).
 */
const GroupsPageContent: React.FC = () => (
  <PageLayout title="Groups" subtitle="Keep the systems of one team or product together.">
    <CatalogManagement section="groups" />
  </PageLayout>
);

export const GroupsPage = wrapInSuspense(GroupsPageContent);
